import { ChartColumn, ChevronDown, Download, FileText, Sheet } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CategoryDot, EmptyState, ErrorState, PageTitle, Panel } from "@/components/common";
import { DateRangeControl } from "@/components/common/date-range-control";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useRangeParam } from "@/hooks/use-range-param";
import { daysInRange } from "@/lib/analytics";
import { expensesToCsv, incomeToCsv, tableToCsv } from "@/lib/csv";
import { formatDate, formatMonth, formatMonthShort, RANGE_LABELS } from "@/lib/dates";
import { changePct, formatAmount, formatCompact, formatMoney, toInputString } from "@/lib/money";
import { useCategoryMap, useReport } from "@/lib/queries";
import { saveFile } from "@/lib/save-file";
import type { Category, ReportData } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ItemPricePanel } from "./item-price-panel";

export function ReportsPage() {
  const [range, setRange] = useRangeParam("year");
  const { data, error, isPending, isFetching, refetch } = useReport(range);
  const categories = useCategoryMap();

  useEffect(() => {
    document.title = "Reports · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);

  const label = range.preset === "custom" ? `${formatDate(range.from)} – ${formatDate(range.to)}` : RANGE_LABELS[range.preset];
  const empty = data && !data.totals.expenseCount && !data.income.length;

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Reports"
        summary={data ? `${label} · ${data.totals.expenseCount} expenses · ${data.income.length} income entries` : " "}
        actions={data && !empty ? <ExportMenu report={data} categories={categories} title={label} /> : undefined}
      />

      {/* One filter row scopes every chart and table below. */}
      <DateRangeControl value={range} onChange={setRange} />

      {error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isPending ? (
        <Skeleton />
      ) : empty ? (
        <EmptyState icon={ChartColumn} title="Nothing recorded in this period" body="Pick a different date range, or add expenses and income to see reports." />
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", isFetching && "opacity-70")}>
          <Totals report={data} />
          {data.monthly.length > 1 && <MonthlyPanel report={data} />}
          <div className="grid gap-5 lg:grid-cols-2">
            <RankedPanel
              title="Spending by category"
              total={data.totals.expenseMinor}
              rows={data.byCategory.map((c) => ({
                key: c.categoryId,
                label: <CategoryName category={categories.get(c.categoryId)} />,
                href: `/expenses?cat=${encodeURIComponent(c.categoryId)}&from=${range.from}&to=${range.to}`,
                value: c.totalMinor,
                detail: changeText(c.totalMinor, c.previousMinor),
                trend: data.monthly.length > 1 ? c.trend : undefined,
              }))}
              note={data.previousLabel}
            />
            <RankedPanel
              title="Top vendors"
              total={data.totals.expenseMinor}
              rows={data.byVendor.slice(0, 10).map((v) => ({
                key: v.vendorId,
                label: <span className="truncate">{v.name}</span>,
                href: `/expenses?vendor=${encodeURIComponent(v.vendorId)}&from=${range.from}&to=${range.to}`,
                value: v.totalMinor,
                detail: `${v.count} expense${v.count === 1 ? "" : "s"}`,
              }))}
              footer={
                data.byVendor.length > 10 ? (
                  <Link to={`/vendors?range=${range.preset}${range.preset === "custom" ? `&from=${range.from}&to=${range.to}` : ""}`} className="text-xs text-brand hover:underline">
                    All {data.byVendor.length} vendors
                  </Link>
                ) : undefined
              }
            />
            <RankedPanel
              title="Payment methods"
              total={data.totals.expenseMinor}
              rows={data.byPayment.map((p) => ({ key: p.method, label: p.method, value: p.totalMinor, detail: `${p.count} expense${p.count === 1 ? "" : "s"}` }))}
            />
            <RankedPanel
              title="Income by category"
              total={data.totals.incomeMinor}
              series="income"
              rows={data.incomeByCategory.map((c) => ({
                key: c.categoryId,
                label: <CategoryName category={categories.get(c.categoryId)} />,
                href: `/income?cat=${encodeURIComponent(c.categoryId)}&range=custom&from=${range.from}&to=${range.to}`,
                value: c.totalMinor,
                detail: `${c.count} entr${c.count === 1 ? "y" : "ies"}`,
              }))}
              emptyText="No income in this period."
            />
          </div>
          {data.itemPrices.length > 0 && <ItemPricePanel series={data.itemPrices} />}
          <VatPanel report={data} />
        </div>
      )}
    </div>
  );
}

/* ---------- Stat tiles ---------- */

function Totals({ report: r }: { report: ReportData }) {
  const net = r.totals.incomeMinor - r.totals.expenseMinor;
  const netPrev = r.totals.previousIncomeMinor - r.totals.previousExpenseMinor;
  const days = daysInRange(r.range.from, r.range.to);
  const months = r.monthly.length;
  const perMonth = months > 1 ? Math.round(r.totals.expenseMinor / months) : null;
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
      <Tile label="Expenses" value={r.totals.expenseMinor} detail={changeText(r.totals.expenseMinor, r.totals.previousExpenseMinor, r.previousLabel)} />
      <Tile label="Income" value={r.totals.incomeMinor} detail={changeText(r.totals.incomeMinor, r.totals.previousIncomeMinor, r.previousLabel)} />
      <Tile label="Net" value={net} detail={`${formatAmount(net - netPrev, { sign: "always" })} ${r.previousLabel}`} />
      <Tile
        label={perMonth !== null ? "Average spend per month" : "Average spend per day"}
        value={perMonth ?? Math.round(r.totals.expenseMinor / Math.max(1, days))}
        detail={perMonth !== null ? `over ${months} months` : `over ${days} day${days === 1 ? "" : "s"}`}
      />
    </div>
  );
}

function Tile({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      {/* Proportional figures on a standalone number (no tabular-nums). */}
      <div className="mt-1.5 text-[22px] leading-7 font-semibold">
        <span className="mr-1.5 text-[13px] font-normal text-muted-foreground">LKR</span>
        {formatAmount(value)}
      </div>
      <div className="mt-1 text-xs text-muted-foreground">{detail}</div>
    </div>
  );
}

function changeText(cur: number, prev: number, label?: string): string {
  const p = changePct(cur, prev);
  if (p === null) return cur ? `new${label ? ` ${label}` : ""}` : "—";
  const arrow = p > 0 ? "▲" : p < 0 ? "▼" : "";
  return `${arrow} ${Math.abs(p).toFixed(1)}%${label ? ` ${label}` : ""}`.trim();
}

/* ---------- Monthly chart (with table view) ---------- */

function MonthlyPanel({ report: r }: { report: ReportData }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const rows = r.monthly;
  return (
    <Panel
      title="Expenses and income by month"
      action={
        <div className="flex items-center gap-4">
          <Legend />
          <div role="tablist" aria-label="Show as" className="flex rounded-[9px] bg-muted p-[3px] text-xs">
            {(["chart", "table"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={view === v}
                onClick={() => setView(v)}
                className={cn("h-6 rounded-[7px] px-2.5 capitalize text-muted-foreground", view === v && "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(0,0,0,.08)]")}
              >
                {v}
              </button>
            ))}
          </div>
        </div>
      }
    >
      {view === "chart" ? (
        <div className="h-[280px]" role="img" aria-label={`Expenses and income for each month. ${rows.map((m) => `${formatMonth(m.month)}: expenses ${formatMoney(m.expenseMinor)}, income ${formatMoney(m.incomeMinor)}`).join("; ")}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap="28%">
              <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
              <XAxis dataKey="month" tickFormatter={formatMonthShort} tickLine={false} axisLine={{ stroke: "var(--border)" }} tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} interval="preserveStartEnd" />
              <YAxis tickFormatter={(v: number) => formatCompact(v)} tickLine={false} axisLine={false} width={48} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
              <Tooltip
                cursor={{ fill: "var(--muted)", radius: 4 }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const m = payload[0].payload as ReportData["monthly"][number];
                  return (
                    <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-sm">
                      <div className="mb-1 font-medium">{formatMonth(m.month)}</div>
                      <TooltipRow color="var(--viz-expense)" label="Expenses" value={m.expenseMinor} />
                      <TooltipRow color="var(--viz-income)" label="Income" value={m.incomeMinor} />
                      <div className="mt-1 flex justify-between gap-6 border-t pt-1 text-muted-foreground">
                        <span>Net</span>
                        <span className="num">{formatMoney(m.incomeMinor - m.expenseMinor)}</span>
                      </div>
                    </div>
                  );
                }}
              />
              <Bar dataKey="expenseMinor" name="Expenses" fill="var(--viz-expense)" radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
              <Bar dataKey="incomeMinor" name="Income" fill="var(--viz-income)" radius={[4, 4, 0, 0]} maxBarSize={20} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <table className="w-full text-[13px]">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-2 font-medium">Month</th>
              <th scope="col" className="py-2 text-right font-medium">Expenses</th>
              <th scope="col" className="py-2 text-right font-medium">Income</th>
              <th scope="col" className="py-2 text-right font-medium">Net</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.month} className="border-b last:border-b-0">
                <th scope="row" className="py-2 font-normal">{formatMonth(m.month)}</th>
                <td className="py-2 text-right num">{formatMoney(m.expenseMinor)}</td>
                <td className="py-2 text-right num">{formatMoney(m.incomeMinor)}</td>
                <td className={cn("py-2 text-right num", m.incomeMinor - m.expenseMinor < 0 && "text-destructive")}>{formatMoney(m.incomeMinor - m.expenseMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

function Legend() {
  return (
    <ul className="flex items-center gap-3 text-xs text-muted-foreground" aria-label="Legend">
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-[3px] bg-viz-expense" />
        Expenses
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className="size-2.5 rounded-[3px] bg-viz-income" />
        Income
      </li>
    </ul>
  );
}

function TooltipRow({ color, label, value }: { color: string; label: string; value: number }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <span className="flex items-center gap-1.5">
        <span aria-hidden className="size-2 rounded-[2px]" style={{ backgroundColor: color }} />
        {label}
      </span>
      <span className="num">{formatMoney(value)}</span>
    </div>
  );
}

/* ---------- Ranked lists (bar + numbers; the numbers are the table view) ---------- */

interface RankedRow {
  key: string;
  label: React.ReactNode;
  /** Spend per month, for a small trend line. */
  trend?: number[];
  href?: string;
  value: number;
  detail?: string;
}

function RankedPanel({
  title,
  rows,
  total,
  series = "expense",
  note,
  footer,
  emptyText = "Nothing in this period.",
}: {
  title: string;
  rows: RankedRow[];
  total: number;
  series?: "expense" | "income";
  note?: string;
  footer?: React.ReactNode;
  emptyText?: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <Panel title={title} action={note ? <span className="text-xs text-muted-foreground">Change {note}</span> : undefined}>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-[13px] text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => {
            const share = total > 0 ? (r.value / total) * 100 : 0;
            return (
              <li key={r.key} className="grid grid-cols-[minmax(0,1fr)_168px] items-center gap-x-4 gap-y-1">
                <div className="flex min-w-0 items-center gap-2 text-[13px]">
                  {r.href ? (
                    <Link to={r.href} className="flex min-w-0 items-center gap-2 hover:underline">
                      {r.label}
                    </Link>
                  ) : (
                    r.label
                  )}
                  {r.trend && <Sparkline values={r.trend} className="ml-auto" />}
                </div>
                <div className="text-right text-[13px] font-medium num">{formatMoney(r.value)}</div>
                {/* Square at the baseline, 4px rounded data end. */}
                <div className="h-2 rounded-r-[4px] bg-muted" aria-hidden>
                  <div className={cn("h-full rounded-r-[4px]", series === "income" ? "bg-viz-income" : "bg-viz-expense")} style={{ width: `${Math.max(1, (r.value / max) * 100)}%` }} />
                </div>
                <div className="text-right text-xs text-muted-foreground num">
                  {share.toFixed(1)}%{r.detail ? ` · ${r.detail}` : ""}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {footer && <div className="mt-4">{footer}</div>}
    </Panel>
  );
}

/** A tiny month-by-month line (2px, one colour); the numbers stay in the table and exports. */
function Sparkline({ values, className }: { values: number[]; className?: string }) {
  const w = 72;
  const h = 18;
  const max = Math.max(1, ...values);
  const step = values.length > 1 ? w / (values.length - 1) : w;
  const points = values.map((v, i) => `${(i * step).toFixed(1)},${(h - 2 - (v / max) * (h - 4)).toFixed(1)}`).join(" ");
  const first = values[0] ?? 0;
  const last = values[values.length - 1] ?? 0;
  return (
    <svg
      width={w}
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      className={cn("shrink-0 overflow-visible", className)}
      role="img"
      aria-label={`Monthly trend: ${formatMoney(first)} in the first month, ${formatMoney(last)} in the last`}
    >
      <polyline points={points} fill="none" stroke="var(--viz-expense)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function CategoryName({ category }: { category?: Category }) {
  return (
    <>
      <CategoryDot color={category?.color ?? "#71717A"} />
      <span className="truncate">{category?.name ?? "Unknown category"}</span>
      {category?.archived && <span className="text-xs text-muted-foreground">(archived)</span>}
    </>
  );
}

/* ---------- VAT ---------- */

function VatPanel({ report: r }: { report: ReportData }) {
  const any = r.totals.vatMinor > 0;
  return (
    <Panel title="VAT paid by quarter" action={any ? <span className="text-xs text-muted-foreground num">Total {formatMoney(r.totals.vatMinor)}</span> : undefined}>
      {!any ? (
        <p className="py-4 text-center text-[13px] text-muted-foreground">No VAT recorded in this period. Add the VAT amount when you review a receipt or save an expense.</p>
      ) : (
        <table className="w-full text-[13px]">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-2 font-medium">Quarter</th>
              <th scope="col" className="py-2 text-right font-medium">Expenses with VAT</th>
              <th scope="col" className="py-2 text-right font-medium">Amount incl. VAT</th>
              <th scope="col" className="py-2 text-right font-medium">Before VAT</th>
              <th scope="col" className="py-2 text-right font-medium">VAT</th>
            </tr>
          </thead>
          <tbody>
            {r.vatByQuarter.map((q) => (
              <tr key={q.quarter} className="border-b last:border-b-0">
                <th scope="row" className="py-2 font-normal">
                  {q.quarter.replace("-", " ")}
                </th>
                <td className="py-2 text-right num">{q.count}</td>
                <td className="py-2 text-right num">{formatMoney(q.grossMinor)}</td>
                <td className="py-2 text-right text-muted-foreground num">{formatMoney(q.grossMinor - q.vatMinor)}</td>
                <td className="py-2 text-right font-medium num">{formatMoney(q.vatMinor)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}

/* ---------- Export ---------- */

function ExportMenu({ report: r, categories, title }: { report: ReportData; categories: Map<string, Category>; title: string }) {
  const stamp = `${r.range.from}-to-${r.range.to}`;
  const csv = (name: string, text: string, summary: string) => void saveFile(`spendly-${name}-${stamp}.csv`, text, "text/csv;charset=utf-8", summary);
  const total = r.totals.expenseMinor || 1;

  const exports = useMemo(
    () => ({
      expenses: () => csv("expenses", expensesToCsv(r.expenses, categories), `${r.expenses.length} expenses`),
      income: () => csv("income", incomeToCsv(r.income, categories), `${r.income.length} income entries`),
      categories: () =>
        csv(
          "by-category",
          tableToCsv(
            ["Category", "Amount", "Share %", "Expenses", "Previous period", "Change %"],
            r.byCategory.map((c) => {
              const p = changePct(c.totalMinor, c.previousMinor);
              return [categories.get(c.categoryId)?.name ?? "Unknown", toInputString(c.totalMinor), ((c.totalMinor / total) * 100).toFixed(1), c.count, toInputString(c.previousMinor), p === null ? "" : p.toFixed(1)];
            }),
          ),
          `${r.byCategory.length} categories`,
        ),
      vendors: () =>
        csv(
          "by-vendor",
          tableToCsv(
            ["Vendor", "Amount", "Expenses", "Last purchase"],
            r.byVendor.map((v) => [v.name, toInputString(v.totalMinor), v.count, formatDate(v.lastDate)]),
          ),
          `${r.byVendor.length} vendors`,
        ),
      months: () =>
        csv(
          "by-month",
          tableToCsv(
            ["Month", "Expenses", "Income", "Net"],
            r.monthly.map((m) => [formatMonth(m.month), toInputString(m.expenseMinor), toInputString(m.incomeMinor), toInputString(m.incomeMinor - m.expenseMinor)]),
          ),
          `${r.monthly.length} months`,
        ),
      vat: () =>
        csv(
          "vat-by-quarter",
          tableToCsv(
            ["Quarter", "Expenses with VAT", "Amount incl. VAT", "Before VAT", "VAT"],
            r.vatByQuarter.map((q) => [q.quarter, q.count, toInputString(q.grossMinor), toInputString(q.grossMinor - q.vatMinor), toInputString(q.vatMinor)]),
          ),
          `VAT ${formatMoney(r.totals.vatMinor)}`,
        ),
      vatExpenses: () => {
        const rows = r.expenses.filter((e) => (e.vatMinor ?? 0) > 0);
        csv("expenses-with-vat", expensesToCsv(rows, categories), `${rows.length} expenses with VAT`);
      },
      pdf: async () => {
        const { reportToPdf } = await import("@/lib/report-pdf");
        await saveFile(`spendly-report-${stamp}.pdf`, reportToPdf(r, categories, title), "application/pdf", "PDF summary");
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [r, categories, title],
  );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <Download className="size-4" aria-hidden />
          Export
          <ChevronDown className="size-3.5 opacity-60" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onSelect={() => void exports.pdf()}>
          <FileText className="size-4" aria-hidden />
          PDF summary
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">CSV</DropdownMenuLabel>
        <DropdownMenuItem onSelect={exports.expenses}>
          <Sheet className="size-4" aria-hidden />
          All expenses in range
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={exports.income} disabled={!r.income.length}>
          <Sheet className="size-4" aria-hidden />
          All income in range
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={exports.categories}>
          <Sheet className="size-4" aria-hidden />
          Summary by category
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={exports.vendors}>
          <Sheet className="size-4" aria-hidden />
          Summary by vendor
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={exports.months} disabled={r.monthly.length < 2}>
          <Sheet className="size-4" aria-hidden />
          Summary by month
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">For your accountant</DropdownMenuLabel>
        <DropdownMenuItem onSelect={exports.vat} disabled={!r.totals.vatMinor}>
          <Sheet className="size-4" aria-hidden />
          VAT by quarter
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={exports.vatExpenses} disabled={!r.totals.vatMinor}>
          <Sheet className="size-4" aria-hidden />
          Expenses with VAT
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading report" className="flex flex-col gap-5">
      <div className="grid grid-cols-4 gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="h-[92px] rounded-xl border bg-card p-4">
            <div className="skeleton h-3 w-20" />
            <div className="skeleton mt-3 h-6 w-36" />
          </div>
        ))}
      </div>
      <div className="h-[340px] rounded-xl border bg-card" />
    </div>
  );
}
