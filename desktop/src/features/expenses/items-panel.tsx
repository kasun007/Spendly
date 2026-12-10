import { Pencil } from "lucide-react";
import { useState } from "react";
import { formatMoney } from "@/lib/money";
import type { CurrencyCode, Expense } from "@/lib/types";

/** Series colour for the n-th item (8 distinct colours, then "Other"). */
export const seriesColor = (i: number) => `var(--viz-cat-${(i % 8) + 1})`;

const qty = (milli: number) => (milli % 1000 === 0 ? String(milli / 1000) : (milli / 1000).toFixed(3).replace(/0+$/, ""));

/**
 * The items on a receipt, each with its own colour, and a bar showing what share of the total each
 * one took. Text stays in the normal text colours; the colour is carried by the swatch and the bar.
 */
export function ItemsPanel({
  items,
  totalMinor,
  currency,
  onRename,
}: {
  items: NonNullable<Expense["items"]>;
  totalMinor: number;
  currency: CurrencyCode;
  /** When set, item names can be edited; called with the item's index in `items`. */
  onRename?: (index: number, name: string) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const sorted = items.map((it, index) => ({ ...it, index })).sort((a, b) => b.totalMinor - a.totalMinor);
  const shown = sorted.slice(0, sorted.length > 8 ? 7 : 8);
  const rest = sorted.slice(shown.length);
  const rows = [
    ...shown.map((it, i) => ({ key: `item-${it.index}`, index: it.index as number | null, label: it.name, detail: `${qty(it.qtyMilli)} × ${formatMoney(it.unitMinor, currency)}`, totalMinor: it.totalMinor, color: seriesColor(i) })),
    ...(rest.length
      ? [{ key: "other", index: null as number | null, label: `${rest.length} other item${rest.length === 1 ? "" : "s"}`, detail: "", totalMinor: rest.reduce((s, it) => s + it.totalMinor, 0), color: "var(--muted-foreground)" }]
      : []),
  ];
  const itemised = rows.reduce((s, r) => s + r.totalMinor, 0);
  const unitemised = Math.max(0, totalMinor - itemised);
  const whole = Math.max(totalMinor, itemised) || 1;

  return (
    <section aria-label="Items on this receipt" className="rounded-[10px] border bg-background/40 p-3">
      <div className="mb-2 flex items-baseline justify-between">
        <h3 className="text-xs font-medium text-muted-foreground">
          {items.length} item{items.length === 1 ? "" : "s"}
        </h3>
        <span className="text-[11px] text-muted-foreground num">{formatMoney(itemised, currency)} itemised</span>
      </div>
      {/* Share of the total, one segment per item with a 2px gap between. */}
      <div className="mb-3 flex h-2 w-full gap-[2px] overflow-hidden rounded-full" aria-hidden>
        {rows.map((r) => (
          <div key={r.key} style={{ width: `${(r.totalMinor / whole) * 100}%`, background: r.color }} className="min-w-[2px]" />
        ))}
        {unitemised > 0 && <div style={{ width: `${(unitemised / whole) * 100}%` }} className="bg-muted" />}
      </div>
      <ul className="flex flex-col">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-2.5 border-t py-1.5 text-[13px] first:border-t-0">
            <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: r.color }} />
            {onRename && r.index !== null && editing === r.index ? (
              <input
                autoFocus
                defaultValue={r.label}
                maxLength={80}
                aria-label={`Rename ${r.label}`}
                className="h-7 min-w-0 flex-1 rounded-md border bg-card px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    e.currentTarget.blur();
                  }
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    e.currentTarget.value = r.label;
                    e.currentTarget.blur();
                  }
                }}
                onBlur={(e) => {
                  const v = e.currentTarget.value.trim();
                  if (v && v !== r.label) onRename(r.index!, v);
                  setEditing(null);
                }}
              />
            ) : onRename && r.index !== null ? (
              <button
                type="button"
                onClick={() => setEditing(r.index)}
                title="Rename"
                className="group flex min-w-0 flex-1 items-center gap-1.5 rounded text-left hover:text-foreground"
              >
                <span className="truncate">{r.label}</span>
                <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" aria-hidden />
              </button>
            ) : (
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
            )}
            {r.detail && <span className="text-[11px] text-muted-foreground num">{r.detail}</span>}
            <span className="w-[92px] text-right font-medium num">{formatMoney(r.totalMinor, currency)}</span>
          </li>
        ))}
        {unitemised > 0 && (
          <li className="flex items-center gap-2.5 border-t py-1.5 text-[13px] text-muted-foreground">
            <span aria-hidden className="size-2.5 shrink-0 rounded-[3px] bg-muted" />
            <span className="flex-1">Not itemised</span>
            <span className="w-[92px] text-right num">{formatMoney(unitemised, currency)}</span>
          </li>
        )}
      </ul>
      {onRename && <p className="mt-2 text-[11px] text-muted-foreground">Click a name to fix it. The new name is also used on other bills with the same item and on future receipts.</p>}
    </section>
  );
}
