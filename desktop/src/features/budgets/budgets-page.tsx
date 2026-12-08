import { addMonths, endOfMonth, format, parseISO, subMonths } from "date-fns";
import { ChevronLeft, ChevronRight, MoreHorizontal, Pencil, PiggyBank, Plus, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { CategoryDot, EmptyState, ErrorState, PageTitle } from "@/components/common";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { suggestLimit } from "@/lib/analytics";
import { formatMoney, percentOf } from "@/lib/money";
import { useDeleteBudget } from "@/lib/mutations";
import { useBudgetMonth, useCategories, useCategoryMap } from "@/lib/queries";
import type { BudgetRow, BudgetStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { BudgetDialog, type BudgetDialogState } from "./budget-dialog";

const MONTH = /^\d{4}-\d{2}$/;

const STATUS: Record<BudgetStatus, { label: string; text: string; bar: string }> = {
  ok: { label: "On track", text: "text-muted-foreground", bar: "bg-brand" },
  near: { label: "Near limit", text: "text-warning", bar: "bg-warning" },
  over: { label: "Over budget", text: "text-destructive", bar: "bg-destructive" },
};

export function BudgetsPage() {
  const [params, setParams] = useSearchParams();
  const thisMonth = format(new Date(), "yyyy-MM");
  const month = MONTH.test(params.get("month") ?? "") ? params.get("month")! : thisMonth;
  const { data, error, isPending, isFetching, refetch } = useBudgetMonth(month);
  const { data: categories = [] } = useCategories();
  const categoryMap = useCategoryMap();
  const remove = useDeleteBudget();
  const [dialog, setDialog] = useState<BudgetDialogState | null>(null);

  useEffect(() => {
    document.title = "Budgets · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);

  const go = (m: string) => setParams(m === thisMonth ? {} : { month: m }, { replace: true });
  const monthDate = parseISO(`${month}-01`);
  const budgetedIds = useMemo(() => new Set(data?.categories.map((r) => r.categoryId)), [data]);
  const choices = categories.filter((c) => c.kind === "expense" && !c.archived && !budgetedIds.has(c.id));
  const avgFor = (categoryId: string | null) =>
    categoryId === null ? (data?.overall?.avg3Minor ?? 0) : (data?.unbudgeted.find((u) => u.categoryId === categoryId)?.avg3Minor ?? 0);
  const hasAny = !!data && (data.overall || data.categories.length > 0);

  const edit = (r: BudgetRow) => setDialog({ categoryId: r.categoryId, label: r.name, limitMinor: r.limitMinor, avg3Minor: r.avg3Minor });

  return (
    <div className="mx-auto flex max-w-[1100px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Budgets"
        summary={data ? summaryText(data.categories, data.overall) : " "}
        actions={
          <Button onClick={() => setDialog({})} disabled={!choices.length && !!data?.overall}>
            <Plus className="size-4" aria-hidden />
            Set a budget
          </Button>
        }
      />

      <div className="flex items-center gap-2">
        <Button variant="outline" size="icon" className="size-8" aria-label="Previous month" onClick={() => go(format(subMonths(monthDate, 1), "yyyy-MM"))}>
          <ChevronLeft className="size-4" />
        </Button>
        <h2 className="min-w-[140px] text-center text-[15px] font-semibold" aria-live="polite">
          {format(monthDate, "MMMM yyyy")}
        </h2>
        <Button
          variant="outline"
          size="icon"
          className="size-8"
          aria-label="Next month"
          disabled={month >= thisMonth}
          onClick={() => go(format(addMonths(monthDate, 1), "yyyy-MM"))}
        >
          <ChevronRight className="size-4" />
        </Button>
        {month !== thisMonth && (
          <Button variant="ghost" size="sm" className="h-8" onClick={() => go(thisMonth)}>
            This month
          </Button>
        )}
        {data?.isCurrent && data.month === month && (
          <span className="ml-auto text-xs text-muted-foreground num">
            Day {data.daysElapsed} of {data.daysInMonth}
          </span>
        )}
      </div>

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isPending ? (
        <Skeleton />
      ) : !hasAny ? (
        <EmptyState
          icon={PiggyBank}
          title="No budgets yet"
          body="Set a monthly limit overall or per category. Spendly warns you from 90% of it."
          actions={<Button onClick={() => setDialog({})}>Set a budget</Button>}
        />
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", isFetching && "opacity-70")}>
          {data.overall ? (
            <OverallCard row={data.overall} isCurrent={data.isCurrent} daysInMonth={data.daysInMonth} month={data.month} onEdit={() => edit(data.overall!)} />
          ) : (
            <div className="flex items-center justify-between rounded-xl border border-dashed px-4 py-3 text-[13px]">
              <span className="text-muted-foreground">No overall limit. Add one to cap total spending each month.</span>
              <Button size="sm" variant="outline" onClick={() => setDialog({ categoryId: null, label: "Overall" })}>
                Add overall budget
              </Button>
            </div>
          )}

          {data.categories.length > 0 && (
            <section aria-labelledby="by-category">
              <h2 id="by-category" className="mb-2.5 text-sm font-semibold">
                By category
              </h2>
              <ul className="overflow-hidden rounded-xl border bg-card">
                {data.categories.map((r) => (
                  <BudgetLine
                    key={r.budgetId}
                    row={r}
                    color={categoryMap.get(r.categoryId!)?.color ?? "#71717A"}
                    month={data.month}
                    isCurrent={data.isCurrent}
                    onEdit={() => edit(r)}
                    onRemove={() => remove.mutate({ id: r.budgetId, label: r.name })}
                  />
                ))}
              </ul>
            </section>
          )}

          {data.unbudgeted.length > 0 && (
            <section aria-labelledby="unbudgeted">
              <h2 id="unbudgeted" className="text-sm font-semibold">
                Spending without a budget
              </h2>
              <p className="mb-2.5 text-xs text-muted-foreground">Categories you spent on in {format(parseISO(`${data.month}-01`), "MMMM")} that have no limit.</p>
              <ul className="overflow-hidden rounded-xl border bg-card">
                {data.unbudgeted.map((u) => {
                  const c = categoryMap.get(u.categoryId);
                  return (
                    <li key={u.categoryId} className="flex items-center gap-3 border-b px-4 py-2.5 text-[13px] last:border-b-0">
                      <CategoryDot color={c?.color ?? "#71717A"} />
                      <span className="flex-1 font-medium">{c?.name ?? "Unknown"}</span>
                      <span className="font-medium num">{formatMoney(u.spentMinor)}</span>
                      <span className="hidden w-[180px] text-right text-xs text-muted-foreground num sm:inline">
                        {u.avg3Minor ? `avg ${formatMoney(u.avg3Minor)}/month` : "new this month"}
                      </span>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7"
                        disabled={!!c?.archived}
                        onClick={() =>
                          setDialog({
                            categoryId: u.categoryId,
                            label: c?.name ?? "Category",
                            avg3Minor: u.avg3Minor,
                          })
                        }
                      >
                        Set budget
                        {u.avg3Minor > 0 && <span className="ml-1 text-muted-foreground num">~{formatMoney(suggestLimit(u.avg3Minor))}</span>}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}

      <BudgetDialog state={dialog} onOpenChange={(o) => !o && setDialog(null)} choices={choices} allowOverall={!data?.overall} avgFor={avgFor} />
    </div>
  );
}

function summaryText(rows: BudgetRow[], overall: BudgetRow | null): string {
  const all = overall ? [overall, ...rows] : rows;
  const over = all.filter((r) => r.status === "over").length;
  const near = all.filter((r) => r.status === "near").length;
  const parts = [`${rows.length} category budget${rows.length === 1 ? "" : "s"}${overall ? " + overall" : ""}`];
  if (over) parts.push(`${over} over`);
  if (near) parts.push(`${near} near the limit`);
  if (!over && !near && all.length) parts.push("all on track");
  return parts.join(" · ");
}

function Bar({ row, label }: { row: BudgetRow; label: string }) {
  const pct = percentOf(row.spentMinor, row.limitMinor);
  return (
    <div
      className="relative h-2 overflow-hidden rounded-full bg-muted"
      role="progressbar"
      aria-label={`${label}: ${Math.round(pct)}% of the limit used`}
      aria-valuenow={Math.round(pct)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div className={cn("h-full rounded-full", STATUS[row.status].bar)} style={{ width: `${Math.min(100, pct)}%` }} />
      {/* 90% warning mark */}
      <span aria-hidden className="absolute top-0 h-full w-px bg-background/80" style={{ left: "90%" }} />
    </div>
  );
}

function statusText(row: BudgetRow): string {
  if (row.status === "over") return `Over by ${formatMoney(-row.remainingMinor)}`;
  return `${formatMoney(row.remainingMinor)} left`;
}

function projectionText(row: BudgetRow): string | null {
  if (row.projectedMinor === null || row.spentMinor === 0) return null;
  const diff = row.projectedMinor - row.limitMinor;
  if (diff > 0) return `Likely ${formatMoney(row.projectedMinor)} by month end, ${formatMoney(diff)} over`;
  return `Likely ${formatMoney(row.projectedMinor)} by month end`;
}

function OverallCard({ row, isCurrent, month, onEdit }: { row: BudgetRow; isCurrent: boolean; daysInMonth: number; month: string; onEdit: () => void }) {
  const s = STATUS[row.status];
  const projection = isCurrent ? projectionText(row) : null;
  const pct = percentOf(row.spentMinor, row.limitMinor);
  return (
    <section aria-label="Overall budget" className="rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs text-muted-foreground">Overall · {format(parseISO(`${month}-01`), "MMMM")}</div>
          <div className="mt-1 text-[26px] leading-8 font-semibold num">
            {formatMoney(row.spentMinor)}
            <span className="ml-2 text-[14px] font-normal text-muted-foreground">of {formatMoney(row.limitMinor)}</span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className={cn("text-[13px] font-medium", s.text)}>
            {s.label} · {Math.round(pct)}%
          </span>
          <Button size="sm" variant="outline" className="h-7" onClick={onEdit}>
            <Pencil className="size-3.5" aria-hidden />
            Change limit
          </Button>
        </div>
      </div>
      <div className="mt-4">
        <Bar row={row} label="Overall budget" />
      </div>
      <div className="mt-2.5 flex flex-wrap justify-between gap-x-6 gap-y-1 text-xs num">
        <span className={cn(row.status === "over" ? "text-destructive" : "text-foreground")}>{statusText(row)}</span>
        {projection && <span className={cn(row.projectedMinor! > row.limitMinor ? "text-warning" : "text-muted-foreground")}>{projection}</span>}
        <span className="text-muted-foreground">3-month average {formatMoney(row.avg3Minor)}</span>
      </div>
    </section>
  );
}

function BudgetLine({
  row,
  color,
  month,
  isCurrent,
  onEdit,
  onRemove,
}: {
  row: BudgetRow;
  color: string;
  month: string;
  isCurrent: boolean;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const s = STATUS[row.status];
  const projection = isCurrent ? projectionText(row) : null;
  const from = `${month}-01`;
  const to = format(endOfMonth(parseISO(from)), "yyyy-MM-dd");
  return (
    <li className="border-b px-4 py-3.5 last:border-b-0">
      <div className="flex items-center gap-3 text-[13px]">
        <CategoryDot color={color} />
        <Link
          to={`/expenses?cat=${encodeURIComponent(row.categoryId!)}&from=${from}&to=${to}`}
          className="font-medium hover:underline"
        >
          {row.name}
        </Link>
        <span className={cn("text-[11px] font-medium", s.text)}>{row.status === "ok" ? "" : s.label}</span>
        <span className="ml-auto text-muted-foreground num">
          <span className="font-medium text-foreground">{formatMoney(row.spentMinor)}</span> of {formatMoney(row.limitMinor)}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="size-7" aria-label={`Actions for the ${row.name} budget`}>
              <MoreHorizontal className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onEdit}>
              <Pencil className="size-4" aria-hidden />
              Change limit
            </DropdownMenuItem>
            <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={onRemove}>
              <Trash2 className="size-4" aria-hidden />
              Remove budget
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="mt-2 pr-10">
        <Bar row={row} label={`${row.name} budget`} />
      </div>
      <div className="mt-1.5 flex flex-wrap justify-between gap-x-6 pr-10 text-xs text-muted-foreground num">
        <span className={cn(row.status === "over" && "text-destructive")}>{statusText(row)}</span>
        {projection && <span className={cn(row.projectedMinor! > row.limitMinor && "text-warning")}>{projection}</span>}
      </div>
    </li>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading budgets" className="flex flex-col gap-5">
      <div className="h-[132px] rounded-xl border bg-card p-5">
        <div className="skeleton h-3 w-24" />
        <div className="skeleton mt-3 h-6 w-64" />
        <div className="skeleton mt-5 h-2 w-full" />
      </div>
      <div className="overflow-hidden rounded-xl border bg-card">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="border-b px-4 py-4 last:border-b-0">
            <div className="skeleton h-3 w-40" />
            <div className="skeleton mt-3 h-2 w-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
