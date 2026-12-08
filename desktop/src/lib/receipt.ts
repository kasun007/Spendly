import { sumMinor } from "./money";
import type { Confidence, ExtractedField, Minor, ReceiptItem } from "./types";

/** Confidence buckets from design-spec §4.3. */
export function confidenceOf(field: Pick<ExtractedField<unknown>, "value" | "score">): Confidence {
  if (field.value === null || field.value === undefined || field.value === "") return "none";
  if (field.score >= 0.85) return "high";
  if (field.score >= 0.6) return "medium";
  return "low";
}

export const isUncertain = (c: Confidence) => c === "low" || c === "none";

export interface TotalsCheck {
  itemsMatchSubtotal: boolean;
  totalMatches: boolean;
  itemsDiff: Minor; // items − subtotal
  totalDiff: Minor; // (subtotal − discount + vat) − total
}

/** Integer-only check: items add up to subtotal, and subtotal − discount + VAT = total. */
export function checkTotals(items: ReceiptItem[], subtotal: Minor, discount: Minor, vat: Minor, total: Minor): TotalsCheck {
  const itemsSum = sumMinor(items.map((i) => i.totalMinor));
  const expected = subtotal - discount + vat;
  return {
    itemsMatchSubtotal: itemsSum === subtotal,
    totalMatches: expected === total,
    itemsDiff: itemsSum - subtotal,
    totalDiff: expected - total,
  };
}

/** VAT added on top of `baseMinor` at a rate in basis points (1800 = 18%), rounded to the cent. */
export function vatOn(baseMinor: Minor, rateBp: number): Minor {
  if (baseMinor <= 0 || rateBp <= 0) return 0;
  return Math.round((baseMinor * rateBp) / 10_000);
}

/** "18%" or "7.5%" from basis points. */
export const formatRate = (bp: number) => `${Number((bp / 100).toFixed(2))}%`;
