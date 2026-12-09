import { ChevronLeft, ChevronRight, Download, HandCoins, Plus, Search, SearchX, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import { useOverlayOpen } from "@/app/ui-state";
import { CategoryDot, CategoryLabel, EmptyState, ErrorState, PageTitle, ShortcutHint } from "@/components/common";
import { DateRangeControl } from "@/components/common/date-range-control";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useHotkey } from "@/hooks/use-hotkeys";
import { useRangeParam } from "@/hooks/use-range-param";
import { incomeToCsv } from "@/lib/csv";
import { formatDate, previousRange } from "@/lib/dates";
import { changePct, formatMoney, sumMinor } from "@/lib/money";
import { useDeleteIncome } from "@/lib/mutations";
import { useCategories, useCategoryMap, useIncome } from "@/lib/queries";
import { saveFile } from "@/lib/save-file";
import type { Income } from "@/lib/types";
import { cn } from "@/lib/utils";
import { IncomeSheet } from "./income-sheet";
import { PhoneIncome } from "./phone-income";

const PAGE_SIZE = 20;
const ALL = "__all";

export function IncomePage() {
  const [params, setParams] = useSearchParams();
  const [range, setRange] = useRangeParam("year");
  const categoryId = params.get("cat") ?? ALL;
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const query = useMemo(
    () => ({ from: range.from, to: range.to, preset: range.preset, search: debounced || undefined, categoryIds: categoryId === ALL ? undefined : [categoryId] }),
    [range, debounced, categoryId],
  );
  const { data, error, isPending, isFetching, refetch } = useIncome(query);
  const { data: categories = [] } = useCategories();
  const categoryMap = useCategoryMap();
  const del = useDeleteIncome();
  const overlay = useOverlayOpen();
  const [editing, setEditing] = useState<Income | null | undefined>(undefined);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<Income[] | null>(null);
  const [page, setPage] = useState(0);
  const [active, setActive] = useState(0);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 200);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [query]);
  // ?new=1 (from the command palette) opens the New income sheet once.
  useEffect(() => {
    if (params.get("new") !== "1") return;
    setEditing(null);
    setParams(
      (p) => {
        const next = new URLSearchParams(p);
        next.delete("new");
        return next;
      },
      { replace: true },
    );
  }, [params, setParams]);

  useEffect(() => {
    document.title = "Income · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);

  const rows = data?.rows ?? [];
  const pageRows = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const sources = useMemo(() => [...new Set(rows.map((r) => r.source))].sort(), [rows]);
  const selectedRows = rows.filter((r) => selected.has(r.id));
  const activeRow = pageRows[active];
  const sheetOpen = editing !== undefined;
  const keysOn = !overlay && !sheetOpen && !confirm;

  useHotkey("n", () => setEditing(null), { enabled: keysOn, priority: 1 });
  useHotkey("j", () => setActive((i) => Math.min(pageRows.length - 1, i + 1)), { enabled: keysOn });
  useHotkey("k", () => setActive((i) => Math.max(0, i - 1)), { enabled: keysOn });
  useHotkey("enter", () => activeRow && setEditing(activeRow), { enabled: keysOn });
  useHotkey("e", () => activeRow && setEditing(activeRow), { enabled: keysOn });
  useHotkey("delete", () => {
    const list = selectedRows.length ? selectedRows : activeRow ? [activeRow] : [];
    if (list.length) setConfirm(list);
  }, { enabled: keysOn });

  const prev = previousRange(range);
  const pct = data?.previousMinor != null ? changePct(data.sumMinor, data.previousMinor) : null;
  const incomeCategories = categories.filter((c) => c.kind === "income");

  const exportCsv = () => {
    if (!rows.length) return;
    void saveFile(`spendly-income-${range.from}-to-${range.to}.csv`, incomeToCsv(rows, categoryMap), "text/csv;charset=utf-8", `${rows.length} entries · ${formatMoney(data!.sumMinor)}`);
  };

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Income"
        summary={
          data ? (
            <>
              {rows.length} {rows.length === 1 ? "entry" : "entries"} · <span className="font-medium text-success">{formatMoney(data.sumMinor)}</span>
              {pct !== null && (
                <span className={cn("ml-2", pct >= 0 ? "text-success" : "text-muted-foreground")}>
                  {pct > 0 ? "▲" : pct < 0 ? "▼" : ""} {Math.abs(pct).toFixed(1)}% {prev.label}
                </span>
              )}
            </>
          ) : (
            " "
          )
        }
        actions={
          <>
            <Button variant="outline" onClick={exportCsv} disabled={!rows.length}>
              <Download className="size-4" aria-hidden />
              Export
            </Button>
            <Button onClick={() => setEditing(null)}>
              <Plus className="size-4" aria-hidden />
              Add income
              <ShortcutHint keys="n" />
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="relative w-[260px]">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search source or note" aria-label="Search income" className="h-[34px] pl-8" />
          </div>
          <Select
            value={categoryId}
            onValueChange={(v) =>
              setParams(
                (p) => {
                  const next = new URLSearchParams(p);
                  if (v === ALL) next.delete("cat");
                  else next.set("cat", v);
                  return next;
                },
                { replace: true },
              )
            }
          >
            <SelectTrigger className="h-[34px] w-[190px]" aria-label="Category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All categories</SelectItem>
              {incomeCategories.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  <CategoryDot color={c.color} />
                  {c.name}
                  {c.archived && <span className="text-muted-foreground"> (archived)</span>}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DateRangeControl value={range} onChange={setRange} />
      </div>

      <PhoneIncome />

      {selectedRows.length > 0 && (
        <div role="toolbar" aria-label="Selected income" className="flex items-center gap-3 rounded-lg bg-foreground px-3 py-1.5 text-[13px] text-background">
          <span className="num">
            {selectedRows.length} selected · {formatMoney(sumMinor(selectedRows.map((r) => r.amountMinor)))}
          </span>
          <button className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[#FF8A8F] hover:bg-background/15 dark:text-[#B4232C]" onClick={() => setConfirm(selectedRows)}>
            <Trash2 className="size-4" aria-hidden />
            Delete
          </button>
          <button className="ml-auto grid size-7 place-items-center rounded-md hover:bg-background/15" aria-label="Clear selection" onClick={() => setSelected(new Set())}>
            <X className="size-4" />
          </button>
        </div>
      )}

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isPending ? (
        <TableSkeleton />
      ) : !rows.length ? (
        debounced || categoryId !== ALL ? (
          <EmptyState
            icon={SearchX}
            title="No matching income"
            body="Nothing matches these filters in this period."
            actions={
              <Button
                variant="outline"
                onClick={() => {
                  setSearch("");
                  setParams((p) => {
                    const next = new URLSearchParams(p);
                    next.delete("cat");
                    return next;
                  });
                }}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={HandCoins}
            title="No income in this period"
            body="Record client payments, salary and other money coming in to see your net balance."
            actions={<Button onClick={() => setEditing(null)}>Add income</Button>}
            hint="Tip: press N to add income from anywhere on this page."
          />
        )
      ) : (
        <div className={cn("overflow-hidden rounded-xl border bg-card transition-opacity", isFetching && "opacity-70")}>
          <table className="w-full text-[13px]">
            <thead className="border-b bg-sidebar text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-10 px-3 py-2.5">
                  <Checkbox
                    aria-label="Select all on this page"
                    checked={pageRows.every((r) => selected.has(r.id)) ? true : pageRows.some((r) => selected.has(r.id)) ? "indeterminate" : false}
                    onCheckedChange={(v) =>
                      setSelected((s) => {
                        const next = new Set(s);
                        pageRows.forEach((r) => (v ? next.add(r.id) : next.delete(r.id)));
                        return next;
                      })
                    }
                  />
                </th>
                <th scope="col" className="w-[110px] px-3 py-2.5 font-medium">Date</th>
                <th scope="col" className="px-3 py-2.5 font-medium">From</th>
                <th scope="col" className="w-[190px] px-3 py-2.5 font-medium">Category</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Note</th>
                <th scope="col" className="w-[160px] px-3 py-2.5 text-right font-medium">Amount</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r, i) => (
                <tr
                  key={r.id}
                  data-row-index={i}
                  onClick={() => {
                    setActive(i);
                    setEditing(r);
                  }}
                  className={cn(
                    "cursor-pointer border-b last:border-b-0 hover:bg-muted/50",
                    selected.has(r.id) && "bg-brand-soft",
                    i === active && "shadow-[inset_2px_0_0_var(--brand)]",
                  )}
                >
                  <td className="px-3 py-2.5">
                    <Checkbox
                      aria-label={`Select ${r.source} on ${formatDate(r.date)}`}
                      checked={selected.has(r.id)}
                      onClick={(e) => e.stopPropagation()}
                      onCheckedChange={(on) =>
                        setSelected((s) => {
                          const next = new Set(s);
                          if (on) next.add(r.id);
                          else next.delete(r.id);
                          return next;
                        })
                      }
                    />
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground num">{formatDate(r.date)}</td>
                  <td className="max-w-[320px] px-3 py-2.5">
                    <button className="truncate text-left font-medium hover:underline" onClick={() => setEditing(r)}>
                      {r.source}
                    </button>
                  </td>
                  <td className="px-3 py-2.5">
                    <CategoryLabel id={r.categoryId} />
                  </td>
                  <td className="max-w-[320px] truncate px-3 py-2.5 text-muted-foreground">{r.note || "—"}</td>
                  <td className="px-3 py-2.5 text-right font-medium text-success num">{formatMoney(r.amountMinor, r.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {rows.length > 0 && (
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="num">
            Showing {page * PAGE_SIZE + 1} to {Math.min(rows.length, (page + 1) * PAGE_SIZE)} of {rows.length} · click or Enter to open · J and K to move · N to add
          </span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="h-7" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>
              <ChevronLeft className="size-4" aria-hidden /> Previous
            </Button>
            <Button variant="outline" size="sm" className="h-7" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}>
              Next <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      )}

      <IncomeSheet editing={editing} sources={sources} onClose={() => setEditing(undefined)} />

      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-sm font-semibold">
              Delete {confirm?.length === 1 ? `income from ${confirm[0].source}` : `${confirm?.length} income entries`}?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-[13px]">
              This removes <span className="font-medium text-foreground num">{formatMoney(sumMinor((confirm ?? []).map((r) => r.amountMinor)))}</span>. You can undo
              for 10 seconds afterwards.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (!confirm) return;
                del.mutate(confirm.map((r) => r.id));
                setSelected(new Set());
                setConfirm(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function TableSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading income" className="overflow-hidden rounded-xl border bg-card">
      <div className="h-[38px] border-b bg-sidebar" />
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex h-11 items-center gap-6 border-b px-4 last:border-b-0">
          <div className="skeleton size-4" />
          <div className="skeleton h-3 w-20" />
          <div className="skeleton h-3 w-48" />
          <div className="skeleton h-3 w-28" />
          <div className="skeleton h-3 flex-1" />
          <div className="skeleton h-3 w-24" />
        </div>
      ))}
    </div>
  );
}
