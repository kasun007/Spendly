import { ArrowRight, ReceiptText, ScanLine } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useUi } from "@/app/ui-state";
import { EmptyState, ErrorState, PageTitle, ShortcutHint } from "@/components/common";
import { DateRangeControl } from "@/components/common/date-range-control";
import { Button } from "@/components/ui/button";
import { formatLongDay, greeting, rangeFor } from "@/lib/dates";
import { useDashboard, useSettings } from "@/lib/queries";
import type { DateRange } from "@/lib/types";
import { BudgetUtilization, KpiGrid, MonthlyExpenses, RecentTransactions, TopCategories } from "./widgets";
import { GetStarted, WaitingForYou } from "./get-started";
import { DashboardSkeleton } from "./skeleton";

export function DashboardPage() {
  const [range, setRange] = useState<DateRange>(() => rangeFor("month"));
  const { data, error, isPending, refetch } = useDashboard(range);
  const { data: settings } = useSettings();
  const { openNewExpense } = useUi();
  const navigate = useNavigate();
  const now = new Date();
  const waiting = data?.receiptsWaiting ?? 0;
  const hasAnyData = !!data && (data.monthly.some((m) => m.totalMinor > 0) || data.recent.length > 0);

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title={`${greeting(now)}, ${settings?.userName ?? "there"}`}
        summary={
          <>
            {formatLongDay(now)}
            {waiting > 0 && (
              <>
                {" · "}
                <Link to="/scanner" className="text-brand hover:underline">
                  {waiting} receipt{waiting === 1 ? "" : "s"} waiting for review
                </Link>
              </>
            )}
          </>
        }
        actions={
          <>
            <Button variant="outline" className="h-[34px]" onClick={() => navigate("/scanner")}>
              <ScanLine className="size-3.5" strokeWidth={1.8} />
              Scan receipt
              <ShortcutHint keys="s" />
            </Button>
            <Button className="h-[34px]" onClick={openNewExpense}>
              New expense
              <ShortcutHint keys="n" />
            </Button>
          </>
        }
      />

      <GetStarted data={data} />
      {data && <WaitingForYou receiptsWaiting={waiting} />}

      <DateRangeControl value={range} onChange={setRange} />

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isPending ? (
        <DashboardSkeleton />
      ) : !hasAnyData ? (
        <div className="rounded-xl border bg-card">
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
        </div>
      ) : (
        <>
          <KpiGrid data={data} />
          <div className="@container">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(360px,1fr))] gap-3">
              <MonthlyExpenses data={data.monthly} className="@min-[732px]:col-span-2" />
              <BudgetUtilization rows={data.budgets} />
              <TopCategories rows={data.topCategories} />
              <RecentTransactions
                rows={data.recent}
                className="@min-[732px]:col-span-2"
                action={
                  <Link to="/expenses" className="flex items-center gap-1 text-xs text-brand hover:underline">
                    View all expenses <ArrowRight className="size-3" />
                  </Link>
                }
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
