import { ArrowDown, ArrowUp, Combine, MoreHorizontal, Pencil, ReceiptText, Search, Store, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { CategoryLabel, EmptyState, ErrorState, PageTitle } from "@/components/common";
import { DateRangeControl } from "@/components/common/date-range-control";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useRangeParam } from "@/hooks/use-range-param";
import { duplicateVendorGroups } from "@/lib/analytics";
import { formatDate, RANGE_LABELS } from "@/lib/dates";
import { formatMoney, sumMinor } from "@/lib/money";
import { useDeleteVendor } from "@/lib/mutations";
import { useVendorStats } from "@/lib/queries";
import type { VendorStat } from "@/lib/types";
import { cn } from "@/lib/utils";
import { MergeDialog, VendorDialog } from "./vendor-dialogs";

type SortKey = "name" | "rangeMinor" | "expenseCount" | "unpaidMinor" | "lastDate" | "totalMinor";

export function VendorsPage() {
  const [range, setRange] = useRangeParam("year");
  const { data, error, isPending, isFetching, refetch } = useVendorStats(range.from, range.to);
  const del = useDeleteVendor();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "rangeMinor", desc: true });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<VendorStat | null>(null);
  const [merging, setMerging] = useState<VendorStat[] | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());

  useEffect(() => {
    document.title = "Vendors · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data ?? []).filter((v) => !q || v.name.toLowerCase().includes(q));
    const dir = sort.desc ? -1 : 1;
    return [...list].sort((a, b) => {
      const x = a[sort.key] ?? "";
      const y = b[sort.key] ?? "";
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * dir || a.name.localeCompare(b.name);
    });
  }, [data, search, sort]);

  const groups = useMemo(
    () => duplicateVendorGroups(data ?? []).filter((g) => !dismissed.has(g.map((v) => v.id).sort().join("|"))),
    [data, dismissed],
  );
  const selectedRows = (data ?? []).filter((v) => selected.has(v.id));
  const rangeTotal = sumMinor((data ?? []).map((v) => v.rangeMinor));
  const active = (data ?? []).filter((v) => v.rangeMinor > 0).length;

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const header = (key: SortKey, label: string, align: "left" | "right" = "right") => (
    <th scope="col" aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"} className={cn("px-3 py-2.5 font-medium", align === "right" && "text-right")}>
      <button
        className={cn("inline-flex items-center gap-1 hover:text-foreground", sort.key === key && "text-foreground")}
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "name" }))}
      >
        {label}
        {sort.key === key && (sort.desc ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden />)}
      </button>
    </th>
  );

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Vendors"
        summary={
          data
            ? `${data.length} vendors · ${active} with spending ${range.preset === "custom" ? `${formatDate(range.from)}–${formatDate(range.to)}` : RANGE_LABELS[range.preset].toLowerCase()} · ${formatMoney(rangeTotal)}`
            : " "
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-[280px]">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search vendors" aria-label="Search vendors" className="h-[34px] pl-8" />
        </div>
        <DateRangeControl value={range} onChange={setRange} />
      </div>

      {groups.length > 0 && (
        <section aria-label="Possible duplicate vendors" className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3">
          <h2 className="text-[13px] font-medium">Possible duplicates</h2>
          <p className="text-xs text-muted-foreground">These look like the same business. Merge them so spending is counted together.</p>
          <ul className="mt-2.5 flex flex-col gap-2">
            {groups.map((g) => {
              const key = g.map((v) => v.id).sort().join("|");
              return (
                <li key={key} className="flex flex-wrap items-center gap-2 text-[13px]">
                  <span className="min-w-0 flex-1 truncate">{g.map((v) => `${v.name} (${v.expenseCount})`).join(" · ")}</span>
                  <Button size="sm" className="h-7" onClick={() => setMerging(g)}>
                    Review and merge
                  </Button>
                  <Button size="sm" variant="ghost" className="h-7" onClick={() => setDismissed((d) => new Set(d).add(key))}>
                    Not duplicates
                  </Button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {selected.size > 0 && (
        <div role="toolbar" aria-label="Selected vendors" className="flex items-center gap-3 rounded-lg bg-foreground px-3 py-1.5 text-[13px] text-background">
          <span className="num">{selected.size} selected</span>
          <button
            className="inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 hover:bg-background/15 disabled:opacity-50"
            disabled={selected.size < 2}
            title={selected.size < 2 ? "Select at least two vendors" : undefined}
            onClick={() => setMerging(selectedRows)}
          >
            <Combine className="size-4" aria-hidden />
            Merge…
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
      ) : !data.length ? (
        <EmptyState icon={Store} title="No vendors yet" body="Vendors are added automatically when you record an expense or approve a receipt." />
      ) : !rows.length ? (
        <EmptyState icon={Search} title="No matching vendors" body={`Nothing matches "${search}".`} actions={<Button variant="outline" onClick={() => setSearch("")}>Clear search</Button>} />
      ) : (
        <div className={cn("overflow-hidden rounded-xl border bg-card transition-opacity", isFetching && "opacity-70")}>
          <table className="w-full text-[13px]">
            <thead className="border-b bg-sidebar text-left text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="w-10 px-3 py-2.5">
                  <Checkbox
                    aria-label="Select all vendors shown"
                    checked={rows.every((r) => selected.has(r.id)) ? true : rows.some((r) => selected.has(r.id)) ? "indeterminate" : false}
                    onCheckedChange={(v) => setSelected(v ? new Set(rows.map((r) => r.id)) : new Set())}
                  />
                </th>
                {header("name", "Vendor", "left")}
                <th scope="col" className="px-3 py-2.5 font-medium">Usual category</th>
                {header("rangeMinor", range.preset === "custom" ? "Spend in range" : RANGE_LABELS[range.preset])}
                {header("expenseCount", "Expenses")}
                {header("unpaidMinor", "Unpaid")}
                {header("lastDate", "Last purchase")}
                {header("totalMinor", "All time")}
                <th scope="col" className="w-12 px-3 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((v) => (
                <tr key={v.id} className={cn("border-b last:border-b-0 hover:bg-muted/50", selected.has(v.id) && "bg-brand-soft")}>
                  <td className="px-3 py-2.5">
                    <Checkbox aria-label={`Select ${v.name}`} checked={selected.has(v.id)} onCheckedChange={(on) => toggle(v.id, !!on)} />
                  </td>
                  <td className="max-w-[280px] px-3 py-2.5">
                    <button className="truncate text-left font-medium hover:underline" onClick={() => setEditing(v)}>
                      {v.name}
                    </button>
                  </td>
                  <td className="px-3 py-2.5 text-muted-foreground">
                    {v.defaultCategoryId || v.topCategoryId ? <CategoryLabel id={(v.defaultCategoryId ?? v.topCategoryId)!} /> : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right font-medium num">{v.rangeMinor ? formatMoney(v.rangeMinor) : <span className="text-muted-foreground">—</span>}</td>
                  <td className="px-3 py-2.5 text-right num">
                    {v.expenseCount ? (
                      <Link to={`/expenses?vendor=${encodeURIComponent(v.id)}`} className="hover:underline" aria-label={`${v.expenseCount} expenses at ${v.name}`}>
                        {v.expenseCount}
                      </Link>
                    ) : (
                      "0"
                    )}
                    {v.receiptCount > 0 && (
                      <span className="ml-1.5 inline-flex items-center gap-0.5 text-muted-foreground" title={`${v.receiptCount} with receipts`}>
                        <ReceiptText className="size-3" aria-hidden />
                        <span className="sr-only">with receipts:</span>
                        {v.receiptCount}
                      </span>
                    )}
                  </td>
                  <td className={cn("px-3 py-2.5 text-right num", v.unpaidMinor > 0 ? "text-warning" : "text-muted-foreground")}>
                    {v.unpaidMinor ? formatMoney(v.unpaidMinor) : "—"}
                  </td>
                  <td className="px-3 py-2.5 text-right text-muted-foreground num">{v.lastDate ? formatDate(v.lastDate) : "—"}</td>
                  <td className="px-3 py-2.5 text-right text-muted-foreground num">{formatMoney(v.totalMinor)}</td>
                  <td className="px-2 py-1.5 text-right">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={`Actions for ${v.name}`}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onSelect={() => setEditing(v)}>
                          <Pencil className="size-4" aria-hidden />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem asChild>
                          <Link to={`/expenses?vendor=${encodeURIComponent(v.id)}`}>
                            <ReceiptText className="size-4" aria-hidden />
                            View expenses
                          </Link>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          disabled={v.expenseCount > 0}
                          className="text-destructive focus:text-destructive"
                          onSelect={() => del.mutate(v.id)}
                          title={v.expenseCount > 0 ? "Merge it into another vendor instead" : undefined}
                        >
                          <Trash2 className="size-4" aria-hidden />
                          {v.expenseCount > 0 ? "Delete (has expenses)" : "Delete"}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <VendorDialog vendor={editing} onOpenChange={(o) => !o && setEditing(null)} />
      <MergeDialog
        vendors={merging}
        onOpenChange={(o) => {
          if (!o) {
            setMerging(null);
            setSelected(new Set());
          }
        }}
      />
    </div>
  );
}

function TableSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading vendors" className="overflow-hidden rounded-xl border bg-card">
      <div className="h-[38px] border-b bg-sidebar" />
      {Array.from({ length: 10 }, (_, i) => (
        <div key={i} className="flex h-11 items-center gap-6 border-b px-4 last:border-b-0">
          <div className="skeleton size-4" />
          <div className="skeleton h-3 w-48" />
          <div className="skeleton h-3 w-28" />
          <div className="skeleton ml-auto h-3 w-24" />
          <div className="skeleton h-3 w-12" />
          <div className="skeleton h-3 w-24" />
        </div>
      ))}
    </div>
  );
}
