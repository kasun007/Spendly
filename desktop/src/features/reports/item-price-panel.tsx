import { useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel } from "@/components/common";
import { seriesColor } from "@/features/expenses/items-panel";
import { formatDate } from "@/lib/dates";
import { formatCompact, formatMoney } from "@/lib/money";
import type { ItemPriceSeries } from "@/lib/types";
import { cn } from "@/lib/utils";

const MAX_SELECTED = 4;
const pct = (v: number | null) => (v === null ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(1)}%`);
const shortDate = (t: number) => new Date(t).toLocaleDateString(undefined, { month: "short", year: "2-digit" });
const time = (iso: string) => new Date(`${iso}T00:00:00`).getTime();

/** How the unit price of each item changed over time, from the line items on receipts. */
export function ItemPricePanel({ series }: { series: ItemPriceSeries[] }) {
  // Colour follows the item, not its slot, so toggling one item never recolours the others.
  const colorOf = useMemo(() => new Map(series.map((s, i) => [s.key, seriesColor(i)])), [series]);
  const [picked, setPicked] = useState<string[] | null>(null);
  const selected = (picked ?? series.slice(0, MAX_SELECTED).map((s) => s.key)).filter((k) => colorOf.has(k));
  const [view, setView] = useState<"change" | "price" | "table">("change");
  const [hover, setHover] = useState<string | null>(null);

  const toggle = (key: string) => {
    const cur = selected;
    if (cur.includes(key)) setPicked(cur.filter((k) => k !== key));
    else setPicked([...(cur.length >= MAX_SELECTED ? cur.slice(1) : cur), key]);
  };

  const lines = series
    .filter((s) => selected.includes(s.key))
    .map((s) => ({
      ...s,
      data: s.points.map((p) => ({ t: time(p.date), price: p.unitMinor, change: ((p.unitMinor - s.firstMinor) / s.firstMinor) * 100, point: p })),
    }));

  // One tick per month start (every other month over long ranges), so labels never repeat.
  const ticks = useMemo(() => {
    const all = lines.flatMap((l) => l.data.map((d) => d.t));
    if (!all.length) return [];
    const lo = new Date(Math.min(...all));
    const hi = Math.max(...all);
    const months: number[] = [];
    for (let d = new Date(lo.getFullYear(), lo.getMonth() + 1, 1); d.getTime() <= hi; d.setMonth(d.getMonth() + 1)) months.push(d.getTime());
    const step = Math.ceil(months.length / 7) || 1;
    return months.filter((_, i) => i % step === 0);
  }, [lines]);

  return (
    <Panel
      title="Item prices over time"
      action={
        <div role="tablist" aria-label="Show as" className="flex rounded-[9px] bg-muted p-[3px] text-xs">
          {([["change", "% change"], ["price", "Price"], ["table", "Table"]] as const).map(([v, label]) => (
            <button
              key={v}
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={cn("h-6 rounded-[7px] px-2.5 text-muted-foreground", view === v && "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(0,0,0,.08)]")}
            >
              {label}
            </button>
          ))}
        </div>
      }
    >
      {view !== "table" && (
        <>
          <p className="mb-3 text-xs text-muted-foreground">
            Pick up to {MAX_SELECTED} items. {view === "change" ? "Each line starts at 0% on its first purchase, so items at any price compare fairly." : "Unit price paid each time."}
          </p>
          <div className="mb-3 flex flex-wrap gap-1.5" aria-label="Items to show">
            {series.map((s) => {
              const on = selected.includes(s.key);
              return (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(s.key)}
                  onMouseEnter={() => on && setHover(s.key)}
                  onMouseLeave={() => setHover(null)}
                  className={cn(
                    "flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs transition-colors",
                    on ? "bg-card font-medium text-foreground" : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  <span aria-hidden className="size-2 rounded-full" style={{ background: on ? colorOf.get(s.key) : "var(--border)" }} />
                  {s.name}
                  <span className={cn("num", on ? "text-muted-foreground" : "")}>{pct(s.changePct)}</span>
                </button>
              );
            })}
          </div>
          {lines.length ? (
            <div
              className="h-[280px]"
              role="img"
              aria-label={`Unit price over time. ${lines.map((l) => `${l.name}: ${formatMoney(l.firstMinor)} to ${formatMoney(l.lastMinor)}, ${pct(l.changePct)}`).join("; ")}`}
            >
              <ResponsiveContainer width="100%" height="100%">
                <LineChart margin={{ top: 8, right: 12, left: 4, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" strokeWidth={1} />
                  <XAxis
                    dataKey="t"
                    type="number"
                    scale="time"
                    domain={["dataMin", "dataMax"]}
                    ticks={ticks}
                    tickFormatter={shortDate}
                    tickLine={false}
                    axisLine={{ stroke: "var(--border)" }}
                    tick={{ fontSize: 12, fill: "var(--muted-foreground)" }}
                    allowDuplicatedCategory={false}
                  />
                  <YAxis
                    dataKey={view}
                    tickFormatter={(v: number) => (view === "change" ? `${v > 0 ? "+" : ""}${Math.round(v)}%` : formatCompact(v))}
                    tickLine={false}
                    axisLine={false}
                    width={48}
                    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                    domain={["auto", "auto"]}
                  />
                  <Tooltip
                    cursor={{ stroke: "var(--border)" }}
                    shared={false}
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const d = payload[0].payload as (typeof lines)[number]["data"][number];
                      const s = lines.find((l) => l.data.includes(d));
                      if (!s) return null;
                      return (
                        <div className="rounded-md border bg-popover px-3 py-2 text-xs shadow-sm">
                          <div className="mb-1 flex items-center gap-1.5 font-medium">
                            <span aria-hidden className="size-2 rounded-full" style={{ background: colorOf.get(s.key) }} />
                            {s.name}
                          </div>
                          <div className="flex justify-between gap-6">
                            <span className="text-muted-foreground">{formatDate(d.point.date)}</span>
                            <span className="font-medium num">{formatMoney(d.price)}</span>
                          </div>
                          <div className="flex justify-between gap-6 text-muted-foreground">
                            <span>Since first</span>
                            <span className="num">{pct(d.change)}</span>
                          </div>
                          <div className="mt-1 border-t pt-1 text-muted-foreground">
                            {d.point.vendorName} · {d.point.expenseNumber}
                          </div>
                        </div>
                      );
                    }}
                  />
                  {lines.map((l) => (
                    <Line
                      key={l.key}
                      data={l.data}
                      dataKey={view}
                      name={l.name}
                      type="linear"
                      stroke={colorOf.get(l.key)}
                      strokeWidth={hover && hover !== l.key ? 1.5 : 2}
                      strokeOpacity={hover && hover !== l.key ? 0.3 : 1}
                      dot={{ r: 2.5, strokeWidth: 0, fill: colorOf.get(l.key) }}
                      activeDot={{ r: 4.5, strokeWidth: 2, stroke: "var(--card)" }}
                      isAnimationActive={false}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="py-10 text-center text-sm text-muted-foreground">Pick an item above to see its price.</p>
          )}
        </>
      )}
      {view === "table" && (
        <table className="w-full text-[13px]">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="py-2 font-medium">Item</th>
              <th scope="col" className="py-2 text-right font-medium">Bought</th>
              <th scope="col" className="py-2 text-right font-medium">First</th>
              <th scope="col" className="py-2 text-right font-medium">Latest</th>
              <th scope="col" className="py-2 text-right font-medium">Low – high</th>
              <th scope="col" className="py-2 text-right font-medium">Change</th>
            </tr>
          </thead>
          <tbody>
            {series.map((s) => (
              <tr key={s.key} className="border-b last:border-b-0">
                <th scope="row" className="py-2 font-normal">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="size-2 rounded-full" style={{ background: colorOf.get(s.key) }} />
                    {s.name}
                  </span>
                </th>
                <td className="py-2 text-right num">{s.points.length}×</td>
                <td className="py-2 text-right num">{formatMoney(s.firstMinor)}</td>
                <td className="py-2 text-right num">{formatMoney(s.lastMinor)}</td>
                <td className="py-2 text-right text-muted-foreground num">
                  {formatMoney(s.minMinor)} – {formatMoney(s.maxMinor)}
                </td>
                <td className={cn("py-2 text-right font-medium num", (s.changePct ?? 0) > 0 && "text-destructive")}>{pct(s.changePct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  );
}
