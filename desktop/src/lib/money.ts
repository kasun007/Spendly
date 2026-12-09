import type { CurrencyCode, Minor } from "./types";

/**
 * Money helpers. Amounts are always integer minor units (cents).
 * Never do arithmetic on floats; parse strings straight into integers.
 */

const MINUS = "−"; // true minus sign

const groupFmt = new Intl.NumberFormat("en-LK", { maximumFractionDigits: 0, useGrouping: true });

/** 784250 → "7,842.50". Negative values use a true minus sign. */
export function formatAmount(minor: Minor, opts: { sign?: "auto" | "always" } = {}): string {
  const negative = minor < 0;
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100);
  const cents = abs % 100;
  const body = `${groupFmt.format(whole)}.${cents.toString().padStart(2, "0")}`;
  if (negative) return `${MINUS}${body}`;
  if (opts.sign === "always" && minor > 0) return `+${body}`;
  return body;
}

/** 784250 → "LKR 7,842.50" */
export function formatMoney(minor: Minor, currency: CurrencyCode = "LKR", opts: { sign?: "auto" | "always" } = {}): string {
  const amount = formatAmount(minor, opts);
  if (amount.startsWith(MINUS) || amount.startsWith("+")) {
    return `${amount[0]}${currency} ${amount.slice(1)}`;
  }
  return `${currency} ${amount}`;
}

/** Whole units with grouping, no cents: 24856000 → "248,560" */
export function formatWhole(minor: Minor): string {
  const v = Math.round(minor / 100);
  return v < 0 ? `${MINUS}${groupFmt.format(-v)}` : groupFmt.format(v);
}

/** Compact: 5520000 → "55.2k", 124050000 → "1.24M" */
export function formatCompact(minor: Minor): string {
  const units = Math.abs(minor) / 100;
  const sign = minor < 0 ? MINUS : "";
  if (units >= 1_000_000) return `${sign}${trimZeros((units / 1_000_000).toFixed(2))}M`;
  if (units >= 1_000) return `${sign}${trimZeros((units / 1_000).toFixed(1))}k`;
  return `${sign}${Math.round(units)}`;
}

function trimZeros(s: string): string {
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
}

/**
 * Parse user or OCR input into minor units without floats.
 * Accepts "1,234.5", "LKR 1234.50", "−232.50", "(232.50)", "1234". Returns null if invalid.
 */
export function parseMoney(input: string): Minor | null {
  let s = input.trim().replace(/[A-Za-z\s]/g, "").replace(/,/g, "");
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-") || s.startsWith(MINUS)) {
    negative = !negative;
    s = s.slice(1);
  }
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const whole = Number.parseInt(m[1], 10);
  const cents = Number.parseInt((m[2] ?? "").padEnd(2, "0") || "0", 10);
  if (!Number.isSafeInteger(whole * 100 + cents)) return null;
  const value = whole * 100 + cents;
  return negative ? -value : value;
}

/** Minor units → plain input string: 123450 → "1234.50" */
export function toInputString(minor: Minor): string {
  const negative = minor < 0;
  const abs = Math.abs(minor);
  return `${negative ? "-" : ""}${Math.floor(abs / 100)}.${(abs % 100).toString().padStart(2, "0")}`;
}

export function sumMinor(values: Iterable<Minor>): Minor {
  let total = 0;
  for (const v of values) total += v;
  return total;
}

/** qtyMilli × unitMinor, rounded half-up to whole minor units, integer maths only. */
export function lineTotal(qtyMilli: number, unitMinor: Minor): Minor {
  const product = qtyMilli * unitMinor;
  const sign = product < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(product) + 500) / 1000);
}

/** Percentage (0–∞) of used vs limit, as a number for display only. */
export function percentOf(used: Minor, limit: Minor): number {
  if (limit <= 0) return 0;
  return (used / limit) * 100;
}

/** Relative change in percent between current and previous, or null when previous is 0. */
export function changePct(current: Minor, previous: Minor): number | null {
  if (previous === 0) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** Parse a quantity with up to 3 decimals into thousandths: "22.5" → 22500. */
export function parseQty(input: string): number | null {
  const m = /^(\d+)(?:\.(\d{0,3}))?$/.exec(input.trim().replace(/,/g, ""));
  if (!m) return null;
  return Number.parseInt(m[1], 10) * 1000 + Number.parseInt((m[2] ?? "").padEnd(3, "0") || "0", 10);
}

/** 22500 → "22.5", 4000 → "4" */
export function formatQty(milli: number): string {
  const whole = Math.floor(milli / 1000);
  const frac = milli % 1000;
  return frac ? `${whole}.${frac.toString().padStart(3, "0").replace(/0+$/, "")}` : String(whole);
}

/**
 * Convert a foreign amount to the base currency at `rate` (base units per 1 foreign unit, e.g.
 * 302.75 LKR per USD). Rates are typed with up to 6 decimals, so the maths runs in integers.
 */
export function convertToBase(foreignMinor: Minor, rate: string): Minor | null {
  const m = /^(\d{1,7})(?:\.(\d{1,6}))?$/.exec(rate.trim());
  if (!m) return null;
  const micro = BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
  if (micro === 0n) return null;
  const product = BigInt(foreignMinor) * micro;
  return Number((product + 500_000n) / 1_000_000n); // round half up
}
