import { ArrowRight } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Bar, BarChart, Cell, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { CategoryLabel, Money, Panel, StatusBadge } from "@/components/common";
import { budgetStatus } from "@/lib/analytics";
import { formatMonth, formatMonthShort, formatShortDate } from "@/lib/dates";
import { changePct, formatAmount, formatCompact, formatMoney, formatWhole, percentOf } from "@/lib/money";
import { useCategoryMap } from "@/lib/queries";
import type { BudgetUsage, CategoryTotal, DashboardSummary, Minor, MonthlyPoint, Transaction } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ---------- KPIs ---------- */

type Tone = "destructive" | "success" | "warning" | "muted";

function KpiCard({ label, value, delta, tone }: { label: string; value: Minor; delta: ReactNode; tone: Tone }) {
  const toneCls = { destructive: "text-destructive", success: "text-success", warning: "text-warning", muted: "text-muted-foreground" }[tone];
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1.5 text-[22px] leading-7 font-semibold num">
        <span className="mr-1.5 text-[13px] font-normal text-muted-foreground">LKR</span>
        {formatAmount(value)}
      </div>
      <div className={cn("mt-1 text-xs num", toneCls)}>{delta}</div>
    </div>
  );
}

function pctText(cur: Minor, prev: Minor, label: string) {
  const pct = changePct(cur, prev);
  if (pct === null) return `No data ${label.replace(/^vs /, "for ")}`;
  const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "";
  return `${arrow} ${Math.abs(pct).toFixed(1)}% ${label}`;
}

export function KpiGrid({ data }: { data: DashboardSummary }) {
  const { expenses, income, outstanding, previousLabel } = data;
  const net = income.valueMinor - expenses.valueMinor;
  const netPrev = income.previousMinor - expenses.previousMinor;
  const netDiff = net - netPrev;
  const outDiff = outstanding.valueMinor - outstanding.previousMinor;

  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
      <KpiCard
        label="Expenses"
        value={expenses.valueMinor}
        tone={expenses.valueMinor > expenses.previousMinor ? "destructive" : "success"}
        delta={pctText(expenses.valueMinor, expenses.previousMinor, previousLabel)}
      />
      <KpiCard
        label="Income"
        value={income.valueMinor}
        tone={income.valueMinor >= income.previousMinor ? "success" : "muted"}
        delta={pctText(income.valueMinor, income.previousMinor, previousLabel)}
      />
      <KpiCard
        label="Net balance"
        value={net}
        tone={netDiff >= 0 ? "success" : "destructive"}
        delta={`${formatAmount(netDiff, { sign: "always" })} ${previousLabel}`}
      />
      <KpiCard
        label="Outstanding payments"
        value={outstanding.valueMinor}
        tone={outstanding.valueMinor > 0 ? "warning" : "muted"}
        delta={outDiff === 0 ? `No change ${previousLabel}` : `${formatAmount(outDiff, { sign: "always" })} ${previousLabel}`}
      />
    </div>
  );
}

/* ---------- Monthly expenses chart ---------- */

export function MonthlyExpenses({ data, className }: { data: MonthlyPoint[]; className?: string }) {
  const navigate = useNavigate();
  const avg = useMemo(() => {
    const past = data.slice(0, -1).filter((d) => d.totalMinor > 0);
    return past.length ? past.reduce((s, d) => s + d.totalMinor, 0) / past.length : 0;
  }, [data]);
  const last = data.length - 1;

  return (
    <Panel
      title="Monthly expenses"
      action={<span className="text-xs text-muted-foreground num">Average {formatCompact(Math.round(avg))}</span>}
      className={cn("flex flex-col", className)}
      bodyClassName="flex min-h-[220px] flex-1 flex-col"
    >
      <div className="min-h-[200px] flex-1" role="img" aria-label={`Bar chart of monthly expenses for the last 12 months; click a month to see its expenses. ${data.map((d) => `${formatMonth(d.month)}: ${formatMoney(d.totalMinor)}`).join("; ")}`}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 20, right: 4, left: 4, bottom: 0 }}>
            <XAxis
              dataKey="month"
              tickFormatter={formatMonthShort}
              tickLine={false}
              axisLine={{ stroke: "var(--border)" }}
              tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
              interval={0}
            />
            <Tooltip
              cursor={{ fill: "var(--muted)", radius: 4 }}
              content={({ active, payload }) =>
                active && payload?.[0] ? (
                  <div className="rounded-md border bg-popover px-2.5 py-1.5 text-xs shadow-sm num">
                    <span className="font-medium">{formatMonth(String(payload[0].payload.month))}</span>: LKR{" "}
                    {formatWhole(Number(payload[0].value))}
                  </div>
                ) : null
              }
            />
            {avg > 0 && <ReferenceLine y={avg} stroke="var(--muted-foreground)" strokeDasharray="4 4" strokeOpacity={0.6} />}
            <Bar
              dataKey="totalMinor"
              radius={[4, 4, 0, 0]}
              maxBarSize={34}
              isAnimationActive={false}
              cursor="pointer"
              onClick={(d: { payload?: MonthlyPoint }) => {
                const m = d.payload?.month;
                if (!m) return;
                const last = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0).getDate();
                navigate(`/expenses?from=${m}-01&to=${m}-${String(last).padStart(2, "0")}`);
              }}
            >
              {data.map((d, i) => (
                <Cell key={d.month} fill={i === last ? "var(--chart-1)" : "var(--chart-2)"} />
              ))}
              <LabelList
                dataKey="totalMinor"
                position="top"
                formatter={(v: unknown) => (Number(v) > 0 ? formatCompact(Number(v)) : "")}
                style={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

/* ---------- Budget utilization ---------- */

export function BudgetUtilization({ rows }: { rows: BudgetUsage[] }) {
  return (
    <Panel
      title="Budget utilization"
      action={
        <Link to="/budgets" className="flex items-center gap-1 text-xs text-brand hover:underline">
          Budgets <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
    >
      {rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">No budgets yet. Set monthly limits in Budgets.</p>
      ) : (
        <ul className="flex flex-col gap-3.5">
          {rows.map((b) => {
            const pct = percentOf(b.spentMinor, b.limitMinor);
            const status = budgetStatus(b.spentMinor, b.limitMinor);
            const over = status === "over";
            const near = status === "near";
            const bar = over ? "bg-destructive" : near ? "bg-warning" : "bg-brand";
            return (
              <li key={b.budgetId}>
                <div className="flex items-baseline gap-2 text-[13px]">
                  <span className="font-medium">{b.name}</span>
                  {near && <span className="text-[11px] font-medium text-warning">Near limit</span>}
                  {over && (
                    <span className="text-[11px] font-medium text-destructive num">Over by {formatWhole(b.spentMinor - b.limitMinor)}</span>
                  )}
                  <span className="ml-auto text-xs text-muted-foreground num">
                    {formatWhole(b.spentMinor)} / {formatWhole(b.limitMinor)}
                  </span>
                </div>
                <div
                  className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
                  role="progressbar"
                  aria-label={`${b.name} budget`}
                  aria-valuenow={Math.round(pct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className={cn("h-full rounded-full", bar)} style={{ width: `${Math.min(100, pct)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

/* ---------- Top categories ---------- */

export function TopCategories({ rows }: { rows: CategoryTotal[] }) {
  const cats = useCategoryMap();
  const max = Math.max(1, ...rows.map((r) => r.totalMinor));
  const total = rows.reduce((s, r) => s + r.totalMinor, 0);
  return (
    <Panel
      title="Top categories"
      action={
        <Link to="/reports" className="flex items-center gap-1 text-xs text-brand hover:underline">
          Reports <ArrowRight className="size-3" aria-hidden />
        </Link>
      }
    >
      {rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">No spending in this period.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.categoryId} className="grid grid-cols-[130px_1fr_92px] items-center gap-3 text-[13px]">
              <CategoryLabel id={r.categoryId} />
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-brand opacity-85"
                  style={{ width: `${(r.totalMinor / max) * 100}%` }}
                  aria-hidden
                />
              </div>
              <span className="text-right text-xs num">
                {formatCompact(r.totalMinor)}
                <span className="text-muted-foreground"> · {total ? Math.round((r.totalMinor / total) * 100) : 0}%</span>
                <span className="sr-only"> of spending on {cats.get(r.categoryId)?.name}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/* ---------- Recent transactions ---------- */

export function RecentTransactions({ rows, className, action }: { rows: Transaction[]; className?: string; action?: ReactNode }) {
  return (
    <Panel title="Recent transactions" action={action} className={className} bodyClassName="px-0 pb-2">
      <table className="w-full text-[13px]">
        <caption className="sr-only">Most recent income and expenses</caption>
        <tbody>
          {rows.map((t) => (
            <tr key={`${t.kind}-${t.id}`} className="h-11 border-t first:border-t-0">
              <td className="w-20 pl-[18px] text-muted-foreground num">{formatShortDate(t.date)}</td>
              <td className="max-w-[220px] truncate font-medium">{t.kind === "expense" ? t.vendorName : t.source}</td>
              <td className="text-muted-foreground">
                <CategoryLabel id={t.categoryId} className="text-muted-foreground" />
              </td>
              <td className="w-24">{t.kind === "expense" ? <StatusBadge status={t.status} /> : <span className="text-[11px] text-muted-foreground">Income</span>}</td>
              <td className="pr-[18px] text-right">
                {t.kind === "income" ? (
                  <Money minor={t.amountMinor} sign="always" className="text-success" />
                ) : (
                  <Money minor={t.amountMinor} />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Panel>
  );
}
