import { AlertCircle, CalendarDays, PieChart, Wallet, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { formatMoney } from "@/lib/money";
import type { Category, ExpenseListResult } from "@/lib/types";

const thisMonth = () => new Date().toISOString().slice(0, 7);

/**
 * The numbers behind the current view and filters, as four coloured cards: total, this month,
 * unpaid, and a by-category share bar. Colour sits on the icon and accent bar; figures stay in
 * the text colour so they're easy to read.
 */
export function ExpenseSummary({ data, categories }: { data: ExpenseListResult; categories: Map<string, Category> }) {
  const month = thisMonth();
  const monthRows = data.rows.filter((r) => r.date.startsWith(month));
  const monthMinor = monthRows.reduce((s, r) => s + r.amountMinor, 0);
  const unpaidCount = data.rows.filter((r) => r.status === "unpaid").length;

  const byCat = new Map<string, number>();
  for (const r of data.rows) byCat.set(r.categoryId, (byCat.get(r.categoryId) ?? 0) + r.amountMinor);
  const cats = [...byCat.entries()].sort((a, b) => b[1] - a[1]);
  const top = cats.slice(0, 5);
  const restMinor = cats.slice(5).reduce((s, [, v]) => s + v, 0);
  const whole = data.sumMinor || 1;

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card icon={Wallet} accent="var(--brand)" label="Total" value={formatMoney(data.sumMinor)} detail={`${data.total} expense${data.total === 1 ? "" : "s"} in this view`} />
      <Card
        icon={CalendarDays}
        accent="var(--viz-cat-7)"
        label="This month"
        value={formatMoney(monthMinor)}
        detail={`${monthRows.length} expense${monthRows.length === 1 ? "" : "s"} · ${new Date().toLocaleDateString(undefined, { month: "long" })}`}
      />
      <Card
        icon={AlertCircle}
        accent="var(--warning)"
        label="Unpaid"
        value={formatMoney(data.unpaidMinor)}
        detail={unpaidCount ? `${unpaidCount} bill${unpaidCount === 1 ? "" : "s"} to pay` : "Nothing to pay"}
        muted={!data.unpaidMinor}
      />
      <Card icon={PieChart} accent="var(--viz-cat-3)" label="By category" value={top[0] ? categories.get(top[0][0])?.name ?? "Other" : "—"} detail={top[0] ? `${Math.round((top[0][1] / whole) * 100)}% of the total` : "No expenses"}>
        {top.length > 0 && (
          <div className="mt-2.5 flex flex-col gap-1.5">
            <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full" aria-hidden>
              {top.map(([id, v]) => (
                <div key={id} style={{ width: `${(v / whole) * 100}%`, background: categories.get(id)?.color ?? "var(--muted-foreground)" }} className="min-w-[3px]" />
              ))}
              {restMinor > 0 && <div style={{ width: `${(restMinor / whole) * 100}%` }} className="bg-muted" />}
            </div>
            <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground" aria-label="Share by category">
              {top.slice(0, 3).map(([id, v]) => (
                <li key={id} className="flex items-center gap-1">
                  <span aria-hidden className="size-2 rounded-[2px]" style={{ background: categories.get(id)?.color }} />
                  {categories.get(id)?.name ?? "Other"} <span className="num">{Math.round((v / whole) * 100)}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
}

function Card({
  icon: Icon,
  accent,
  label,
  value,
  detail,
  muted,
  children,
}: {
  icon: LucideIcon;
  accent: string;
  label: string;
  value: string;
  detail: string;
  muted?: boolean;
  children?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-xl border bg-card p-4 pl-5">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: accent }} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xs font-medium text-muted-foreground">{label}</h2>
          <p className={`mt-1 truncate text-[22px] leading-7 font-semibold tracking-tight num ${muted ? "text-muted-foreground" : ""}`}>{value}</p>
        </div>
        <span
          aria-hidden
          className="flex size-9 shrink-0 items-center justify-center rounded-lg"
          style={{ background: `color-mix(in srgb, ${accent} 14%, transparent)`, color: accent }}
        >
          <Icon className="size-[18px]" strokeWidth={2} />
        </span>
      </div>
      <p className="mt-1 truncate text-xs text-muted-foreground">{detail}</p>
      {children}
    </section>
  );
}
