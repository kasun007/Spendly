import { RANGE_LABELS, rangeFor } from "./dates";
import { formatAmount, parseMoney } from "./money";
import type { Category, ExpenseFilters, ExpenseStatus, ExpenseView, RangePreset } from "./types";

/**
 * Plain-language filter parsing for the command palette (design-spec §6):
 *   "fuel last month"  → category Fuel + last month's dates
 *   "> 10,000"         → amount over 10,000.00
 *   "unpaid utilities" → status unpaid + category Utilities
 * Returns null when nothing in the text looks like a filter.
 */

export interface ParsedQuery {
  filters: ExpenseFilters;
  chips: string[];
  rest: string;
}

const DATE_PHRASES: [RegExp, Exclude<RangePreset, "custom">][] = [
  [/\blast month\b/, "lastMonth"],
  [/\bthis month\b/, "month"],
  [/\bthis week\b/, "week"],
  [/\bthis year\b/, "year"],
  [/\btoday\b/, "today"],
];

const STATUS_WORDS: [RegExp, ExpenseStatus][] = [
  [/\bunpaid\b/, "unpaid"],
  [/\bpaid\b/, "paid"],
  [/\bdrafts?\b/, "draft"],
];

export function parseFilterQuery(input: string, categories: Category[], now = new Date()): ParsedQuery | null {
  let text = ` ${input.toLowerCase().trim()} `;
  const filters: ExpenseFilters = {};
  const chips: string[] = [];

  for (const [re, preset] of DATE_PHRASES) {
    if (re.test(text)) {
      const r = rangeFor(preset, now);
      filters.from = r.from;
      filters.to = r.to;
      chips.push(RANGE_LABELS[preset]);
      text = text.replace(re, " ");
      break;
    }
  }

  for (const [re, status] of STATUS_WORDS) {
    if (re.test(text)) {
      filters.statuses = [status];
      chips.push(status[0].toUpperCase() + status.slice(1));
      text = text.replace(re, " ");
      break;
    }
  }

  const amount = /(>=|<=|>|<|\bover\b|\bunder\b|\babove\b|\bbelow\b)\s*(?:lkr\s*)?([\d,]+(?:\.\d{1,2})?)/.exec(text);
  if (amount) {
    const value = parseMoney(amount[2]);
    if (value !== null) {
      const op = amount[1];
      if (op.startsWith(">") || op === "over" || op === "above") {
        filters.minMinor = op === ">" || op === "over" || op === "above" ? value + 1 : value;
        chips.push(`> ${formatAmount(value)}`);
      } else {
        filters.maxMinor = op === "<" || op === "under" || op === "below" ? value - 1 : value;
        chips.push(`< ${formatAmount(value)}`);
      }
      text = text.replace(amount[0], " ");
    }
  }

  const expenseCats = categories.filter((c) => c.kind === "expense");
  const matched = expenseCats.filter((c) => {
    const name = c.name.toLowerCase();
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    if (re.test(text)) {
      text = text.replace(re, " ");
      return true;
    }
    // Also allow the first word ("office" → Office Supplies) when it's 4+ letters.
    const first = name.split(" ")[0];
    const reFirst = new RegExp(`\\b${first}\\b`);
    if (first.length >= 4 && reFirst.test(text)) {
      text = text.replace(reFirst, " ");
      return true;
    }
    return false;
  });
  if (matched.length) {
    filters.categoryIds = matched.map((c) => c.id);
    chips.push(...matched.map((c) => c.name));
  }

  if (!chips.length) return null;
  return { filters, chips, rest: text.replace(/\s+/g, " ").trim() };
}

/* ---------- URL <-> filters, so palette results and saved views are linkable ---------- */

export function filtersToSearch(view: ExpenseView, f: ExpenseFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (view !== "all") p.set("view", view);
  if (f.search) p.set("q", f.search);
  if (f.from) p.set("from", f.from);
  if (f.to) p.set("to", f.to);
  f.categoryIds?.forEach((c) => p.append("cat", c));
  f.paymentMethods?.forEach((m) => p.append("pay", m));
  f.vendorIds?.forEach((v) => p.append("vendor", v));
  f.statuses?.forEach((s) => p.append("status", s));
  if (f.minMinor !== undefined) p.set("min", String(f.minMinor));
  if (f.maxMinor !== undefined) p.set("max", String(f.maxMinor));
  return p;
}

const VIEWS: ExpenseView[] = ["all", "unpaid", "recurring", "drafts", "review"];

export function searchToFilters(p: URLSearchParams): { view: ExpenseView; filters: ExpenseFilters } {
  const view = (VIEWS as string[]).includes(p.get("view") ?? "") ? (p.get("view") as ExpenseView) : "all";
  const list = (k: string) => (p.getAll(k).length ? p.getAll(k) : undefined);
  const num = (k: string) => (p.has(k) && Number.isSafeInteger(Number(p.get(k))) ? Number(p.get(k)) : undefined);
  return {
    view,
    filters: {
      search: p.get("q") ?? undefined,
      from: p.get("from") ?? undefined,
      to: p.get("to") ?? undefined,
      categoryIds: list("cat"),
      paymentMethods: list("pay") as ExpenseFilters["paymentMethods"],
      vendorIds: list("vendor"),
      statuses: list("status") as ExpenseFilters["statuses"],
      minMinor: num("min"),
      maxMinor: num("max"),
    },
  };
}
