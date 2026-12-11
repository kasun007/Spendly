import { Download, ReceiptText, ScanLine, SearchX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useOverlayOpen, useUi } from "@/app/ui-state";
import { EmptyState, ErrorState, PageTitle, ShortcutHint } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useHotkey } from "@/hooks/use-hotkeys";
import { expensesToCsv } from "@/lib/csv";
import { saveFile } from "@/lib/save-file";
import { filtersToSearch, searchToFilters } from "@/lib/filter-query";
import { formatMoney } from "@/lib/money";
import { useCategoryMap, useExpenses } from "@/lib/queries";
import type { Expense, ExpenseFilters, ExpenseView } from "@/lib/types";
import { cn } from "@/lib/utils";
import { FilterBar, type GroupBy } from "./filter-bar";
import { ExpenseSummary } from "./expense-summary";
import { RecurringPanel } from "./recurring-panel";
import { ExpensesTable, TableSkeleton } from "./expenses-table";

const VIEWS: { id: ExpenseView; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unpaid", label: "Unpaid" },
  { id: "recurring", label: "Recurring" },
  { id: "drafts", label: "Drafts" },
  { id: "review", label: "Needs review" },
];

/** Count colours: the views that need action stand out. */
const VIEW_BADGE: Record<ExpenseView, string> = {
  all: "bg-brand-soft text-brand",
  unpaid: "bg-warning-soft text-warning",
  recurring: "bg-muted text-foreground",
  drafts: "bg-brand-soft text-brand",
  review: "bg-destructive/10 text-destructive",
};

export function ExpensesPage() {
  const [params, setParams] = useSearchParams();
  const { view, filters } = useMemo(() => searchToFilters(params), [params]);
  const [groupBy, setGroupBy] = useState<GroupBy>("none");
  const { data, error, isPending, isFetching, refetch } = useExpenses({ view, filters });
  const { openNewExpense } = useUi();
  const overlay = useOverlayOpen();
  const navigate = useNavigate();
  const categories = useCategoryMap();
  const searchRef = useRef<HTMLInputElement>(null);

  const update = useCallback(
    (nextView: ExpenseView, nextFilters: ExpenseFilters) => setParams(filtersToSearch(nextView, nextFilters), { replace: true }),
    [setParams],
  );

  useHotkey("/", () => searchRef.current?.focus(), { enabled: !overlay });

  const exportRows = (rows: Expense[], label: string) => {
    if (!rows.length) {
      toast("Nothing to export with the current filters.");
      return;
    }
    void saveFile(
      `spendly-expenses-${new Date().toISOString().slice(0, 10)}.csv`,
      expensesToCsv(rows, categories),
      "text/csv;charset=utf-8",
      `${rows.length} ${label} · ${formatMoney(rows.reduce((s, r) => s + r.amountMinor, 0))}`,
    );
  };

  const hasFilters = Object.values(filters).some((v) => (Array.isArray(v) ? v.length : v !== undefined && v !== ""));
  const totalEverything = data ? Object.values(data.viewCounts).reduce((a, b) => a + b, 0) : 0;

  // Keep the document title in sync, which also helps screen reader users after navigation.
  useEffect(() => {
    document.title = "Expenses · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-4 px-7 pt-6 pb-10">
      <PageTitle
        title="Expenses"
        summary="Everything you've spent. The cards follow the view and filters below."
        actions={
          <>
            <Button variant="outline" className="h-[34px]" onClick={() => data && exportRows(data.rows, "expenses")}>
              <Download className="size-3.5" strokeWidth={1.8} />
              Export
            </Button>
            <Button variant="outline" className="h-[34px]" onClick={() => navigate("/scanner")}>
              <ScanLine className="size-3.5" strokeWidth={1.8} />
              Scan receipt
            </Button>
            <Button className="h-[34px]" onClick={openNewExpense}>
              Add expense
              <ShortcutHint keys="n" />
            </Button>
          </>
        }
      />

      {data ? <ExpenseSummary data={data} categories={categories} /> : <div className="h-[106px]" />}

      <div role="tablist" aria-label="Saved views" className="flex flex-wrap items-center gap-1.5">
        {VIEWS.map((v) => {
          const active = v.id === view;
          const count = data?.viewCounts[v.id];
          return (
            <button
              key={v.id}
              role="tab"
              aria-selected={active}
              onClick={() => update(v.id, filters)}
              className={cn(
                "flex h-8 items-center gap-2 rounded-full border px-3.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
                active && "border-foreground bg-foreground font-medium text-background hover:bg-foreground hover:text-background",
              )}
            >
              {v.label}
              {count !== undefined && (
                <span
                  className={cn(
                    "min-w-5 rounded-full px-1.5 py-px text-center text-[11px] font-medium num",
                    active ? "bg-background/20 text-background" : count > 0 ? VIEW_BADGE[v.id] : "bg-muted text-muted-foreground",
                  )}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {view === "recurring" && <RecurringPanel />}

      <FilterBar ref={searchRef} filters={filters} onChange={(f) => update(view, f)} groupBy={groupBy} onGroupBy={setGroupBy} />

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <TableSkeleton />
      ) : data.rows.length === 0 ? (
        <div className="rounded-xl border bg-card">
          {totalEverything === 0 && !hasFilters ? (
            <EmptyState
              icon={ReceiptText}
              title="No expenses yet"
              body="Add one by hand, or drop a bill or receipt here and Spendly will read it for you."
              actions={
                <>
                  <Button onClick={openNewExpense}>Add expense</Button>
                  <Button variant="outline" onClick={() => navigate("/scanner")}>
                    Scan receipt
                  </Button>
                </>
              }
              hint="Press N or S"
            />
          ) : (
            <EmptyState
              icon={SearchX}
              title="No matching expenses"
              body="Nothing matches these filters in this view."
              actions={
                <Button variant="outline" onClick={() => update(view, {})}>
                  Clear filters
                </Button>
              }
            />
          )}
        </div>
      ) : (
        <ExpensesTable
          key={`${view}:${params.toString()}`}
          rows={data.rows}
          groupBy={groupBy}
          fetching={isFetching}
          onExport={(rows) => exportRows(rows, "selected expenses")}
        />
      )}
    </div>
  );
}
