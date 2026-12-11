import { addMonths, differenceInCalendarDays, format, getDaysInMonth, parseISO, startOfMonth, subMonths } from "date-fns";
import { inRange } from "./dates";
import { percentOf, sumMinor } from "./money";
import type {
  Budget,
  BudgetMonth,
  BudgetRow,
  BudgetStatus,
  Category,
  CategoryStat,
  Expense,
  Income,
  ISODate,
  ItemPriceSeries,
  Minor,
  PaymentMethod,
  ReportData,
  Vendor,
  VendorStat,
} from "./types";

/**
 * Pure calculations behind Budgets, Vendors, Categories and Reports. They take plain arrays so
 * the mock API and (later) the Rust core can share the same rules, and so they're easy to test.
 * Expenses passed in should already exclude drafts.
 */

/* ---------- Budgets ---------- */

export function budgetStatus(spentMinor: Minor, limitMinor: Minor): BudgetStatus {
  if (spentMinor > limitMinor) return "over";
  if (limitMinor <= 0) return "ok"; // a zero limit with nothing spent
  return spentMinor * 10 >= limitMinor * 9 ? "near" : "ok"; // integer form of ≥ 90%
}

const monthOf = (d: ISODate) => d.slice(0, 7);

function monthTotals(expenses: Expense[], categoryId: string | null): Map<string, Minor> {
  const m = new Map<string, Minor>();
  for (const e of expenses) {
    if (categoryId && e.categoryId !== categoryId) continue;
    m.set(monthOf(e.date), (m.get(monthOf(e.date)) ?? 0) + e.amountMinor);
  }
  return m;
}

function avgPrev3(totals: Map<string, Minor>, month: string): Minor {
  const start = parseISO(`${month}-01`);
  const months = [1, 2, 3].map((i) => format(subMonths(start, i), "yyyy-MM"));
  return Math.round(sumMinor(months.map((m) => totals.get(m) ?? 0)) / 3);
}

export function buildBudgetMonth(month: string, budgets: Budget[], expenses: Expense[], categories: Category[], now = new Date()): BudgetMonth {
  const start = parseISO(`${month}-01`);
  const daysInMonth = getDaysInMonth(start);
  const isCurrent = format(now, "yyyy-MM") === month;
  const isPast = month < format(now, "yyyy-MM");
  const daysElapsed = isCurrent ? now.getDate() : isPast ? daysInMonth : 0;
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const everyday = expenses.filter((e) => !e.recurring);

  const row = (b: Budget): BudgetRow => {
    const totals = monthTotals(expenses, b.categoryId);
    const spentMinor = totals.get(month) ?? 0;
    return {
      budgetId: b.id,
      categoryId: b.categoryId,
      name: b.categoryId ? (names.get(b.categoryId) ?? "Unknown category") : "Overall",
      limitMinor: b.limitMinor,
      spentMinor,
      status: budgetStatus(spentMinor, b.limitMinor),
      remainingMinor: b.limitMinor - spentMinor,
      // Recurring bills come once a month, so only everyday spending is extended to the days left.
      projectedMinor: isCurrent ? projectMonth(spentMinor, avgPrev3(monthTotals(everyday, b.categoryId), month), daysElapsed, daysInMonth) : null,
      avg3Minor: avgPrev3(totals, month),
    };
  };

  const overallBudget = budgets.find((b) => b.categoryId === null);
  const catRows = budgets
    .filter((b) => b.categoryId !== null)
    .map(row)
    .sort((a, b) => percentOf(b.spentMinor, b.limitMinor) - percentOf(a.spentMinor, a.limitMinor));
  const budgeted = new Set(budgets.map((b) => b.categoryId));
  const spentByCat = new Map<string, Minor>();
  for (const e of expenses) if (monthOf(e.date) === month) spentByCat.set(e.categoryId, (spentByCat.get(e.categoryId) ?? 0) + e.amountMinor);
  const unbudgeted = [...spentByCat.entries()]
    .filter(([id, v]) => !budgeted.has(id) && v > 0)
    .map(([categoryId, spentMinor]) => ({ categoryId, spentMinor, avg3Minor: avgPrev3(monthTotals(expenses, categoryId), month) }))
    .sort((a, b) => b.spentMinor - a.spentMinor);

  return { month, isCurrent, daysElapsed, daysInMonth, overall: overallBudget ? row(overallBudget) : null, categories: catRows, unbudgeted };
}

/**
 * Likely end-of-month spend: what's been spent so far plus a typical month's everyday
 * (non-recurring) spending for the days left, from the 3-month average. Unlike straight-line extrapolation, one-off purchases
 * early in the month (rent, a new chair) don't get multiplied. Null without any history.
 */
export function projectMonth(spentMinor: Minor, avg3Minor: Minor, daysElapsed: number, daysInMonth: number): Minor | null {
  if (avg3Minor <= 0) return null;
  const daysLeft = Math.max(0, daysInMonth - daysElapsed);
  return spentMinor + Math.round((avg3Minor * daysLeft) / daysInMonth);
}

/** A starting limit suggestion: the 3-month average rounded up to the next 1,000. */
export function suggestLimit(avg3Minor: Minor): Minor {
  const step = 100_000; // 1,000.00
  return Math.max(step, Math.ceil(avg3Minor / step) * step);
}

/* ---------- Categories ---------- */

export function categoryStats(expenses: Expense[], income: Income[], now = new Date()): CategoryStat[] {
  const month = format(now, "yyyy-MM");
  const stats = new Map<string, CategoryStat>();
  const add = (categoryId: string, date: ISODate, amount: Minor) => {
    const s = stats.get(categoryId) ?? { categoryId, count: 0, thisMonthMinor: 0, lastDate: null };
    s.count += 1;
    if (monthOf(date) === month) s.thisMonthMinor += amount;
    if (!s.lastDate || date > s.lastDate) s.lastDate = date;
    stats.set(categoryId, s);
  };
  expenses.forEach((e) => add(e.categoryId, e.date, e.amountMinor));
  income.forEach((i) => add(i.categoryId, i.date, i.amountMinor));
  return [...stats.values()];
}

/* ---------- Vendors ---------- */

export function vendorStats(vendors: Vendor[], expenses: Expense[], from?: ISODate, to?: ISODate): VendorStat[] {
  return vendors.map((v) => {
    const mine = expenses.filter((e) => e.vendorId === v.id);
    const cats = new Map<string, number>();
    mine.forEach((e) => cats.set(e.categoryId, (cats.get(e.categoryId) ?? 0) + 1));
    const top = [...cats.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      ...v,
      expenseCount: mine.length,
      receiptCount: mine.filter((e) => e.receiptId).length,
      totalMinor: sumMinor(mine.map((e) => e.amountMinor)),
      rangeMinor: sumMinor(mine.filter((e) => inRange(e.date, from, to)).map((e) => e.amountMinor)),
      unpaidMinor: sumMinor(mine.filter((e) => e.status === "unpaid").map((e) => e.amountMinor)),
      lastDate: mine.reduce<ISODate | null>((d, e) => (!d || e.date > d ? e.date : d), null),
      topCategoryId: top?.[0] ?? null,
    };
  });
}

const LEGAL_SUFFIXES = /\b(pvt|private|ltd|limited|plc|inc|llc|co|company|the)\b/g;

/** "Keells Super (Pvt) Ltd." → "keells super" */
export function normalizeVendorName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(LEGAL_SUFFIXES, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function editDistance(a: string, b: string): number {
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/** Whether two vendor names probably mean the same business. */
export function looksLikeSameVendor(a: string, b: string): boolean {
  const x = normalizeVendorName(a);
  const y = normalizeVendorName(b);
  if (!x || !y) return false;
  if (x === y || x.replace(/\s/g, "") === y.replace(/\s/g, "")) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  // "Keells" vs "Keells Super": a whole-word prefix of at least 5 letters.
  if (short.length >= 5 && (long.startsWith(`${short} `) || long.endsWith(` ${short}`))) return true;
  // Typos: one edit for names of 5+ letters, two for 10+.
  const allowed = short.length >= 10 ? 2 : short.length >= 5 ? 1 : 0;
  return allowed > 0 && editDistance(x, y) <= allowed;
}

/** Groups of vendors that look like duplicates of each other (each group has 2+ vendors). */
export function duplicateVendorGroups<T extends Vendor>(vendors: T[]): T[][] {
  const parent = vendors.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < vendors.length; i++)
    for (let j = i + 1; j < vendors.length; j++)
      if (looksLikeSameVendor(vendors[i].name, vendors[j].name)) parent[find(i)] = find(j);
  const groups = new Map<number, T[]>();
  vendors.forEach((v, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), v]));
  return [...groups.values()].filter((g) => g.length > 1);
}

/* ---------- Reports ---------- */

/** Every month touched by the range, oldest first ("2026-01", …). */
export function monthsBetween(from: ISODate, to: ISODate): string[] {
  const out: string[] = [];
  for (let d = startOfMonth(parseISO(from)); format(d, "yyyy-MM") <= monthOf(to); d = addMonths(d, 1)) out.push(format(d, "yyyy-MM"));
  return out;
}

export function buildReport(
  range: ReportData["range"],
  previous: { from: ISODate; to: ISODate; label: string },
  allExpenses: Expense[],
  allIncome: Income[],
): ReportData {
  const inR = (d: ISODate) => inRange(d, range.from, range.to);
  const inP = (d: ISODate) => inRange(d, previous.from, previous.to);
  const expenses = allExpenses.filter((e) => inR(e.date)).sort((a, b) => a.date.localeCompare(b.date));
  const income = allIncome.filter((i) => inR(i.date)).sort((a, b) => a.date.localeCompare(b.date));
  const prevExpenses = allExpenses.filter((e) => inP(e.date));

  const group = <T, K>(rows: T[], key: (r: T) => K, amount: (r: T) => Minor) => {
    const m = new Map<K, { totalMinor: Minor; count: number }>();
    for (const r of rows) {
      const g = m.get(key(r)) ?? { totalMinor: 0, count: 0 };
      g.totalMinor += amount(r);
      g.count += 1;
      m.set(key(r), g);
    }
    return m;
  };

  const prevByCat = group(prevExpenses, (e) => e.categoryId, (e) => e.amountMinor);
  const byCategory = [...group(expenses, (e) => e.categoryId, (e) => e.amountMinor).entries()]
    .map(([categoryId, g]) => ({
      categoryId,
      ...g,
      previousMinor: prevByCat.get(categoryId)?.totalMinor ?? 0,
      trend: monthsBetween(range.from, range.to).map((m) => sumMinor(expenses.filter((e) => e.categoryId === categoryId && monthOf(e.date) === m).map((e) => e.amountMinor))),
    }))
    .sort((a, b) => b.totalMinor - a.totalMinor);
  const incomeByCategory = [...group(income, (i) => i.categoryId, (i) => i.amountMinor).entries()]
    .map(([categoryId, g]) => ({ categoryId, ...g }))
    .sort((a, b) => b.totalMinor - a.totalMinor);

  const vendorNames = new Map<string, string>();
  const vendorLast = new Map<string, ISODate>();
  for (const e of expenses) {
    vendorNames.set(e.vendorId, e.vendorName);
    if ((vendorLast.get(e.vendorId) ?? "") < e.date) vendorLast.set(e.vendorId, e.date);
  }
  // Expenses without a vendor (rent, fees) aren't ranked as a vendor.
  const byVendor = [...group(expenses.filter((e) => e.vendorId), (e) => e.vendorId, (e) => e.amountMinor).entries()]
    .map(([vendorId, g]) => ({ vendorId, name: vendorNames.get(vendorId) ?? "Unknown", lastDate: vendorLast.get(vendorId)!, ...g }))
    .sort((a, b) => b.totalMinor - a.totalMinor);
  const byPayment = [...group(expenses, (e) => e.paymentMethod, (e) => e.amountMinor).entries()]
    .map(([method, g]) => ({ method: method as PaymentMethod, ...g }))
    .sort((a, b) => b.totalMinor - a.totalMinor);

  const quarterOf = (d: ISODate) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
  const quarters = [...new Set(monthsBetween(range.from, range.to).map((m) => quarterOf(`${m}-01`)))];
  const withVat = expenses.filter((e) => (e.vatMinor ?? 0) > 0);
  const vatByQuarter = quarters.map((quarter) => {
    const rows = withVat.filter((e) => quarterOf(e.date) === quarter);
    return { quarter, vatMinor: sumMinor(rows.map((e) => e.vatMinor ?? 0)), grossMinor: sumMinor(rows.map((e) => e.amountMinor)), count: rows.length };
  });

  const expByMonth = group(expenses, (e) => monthOf(e.date), (e) => e.amountMinor);
  const incByMonth = group(income, (i) => monthOf(i.date), (i) => i.amountMinor);
  const monthly = monthsBetween(range.from, range.to).map((month) => ({
    month,
    expenseMinor: expByMonth.get(month)?.totalMinor ?? 0,
    incomeMinor: incByMonth.get(month)?.totalMinor ?? 0,
  }));

  return {
    range,
    previousLabel: previous.label,
    totals: {
      expenseMinor: sumMinor(expenses.map((e) => e.amountMinor)),
      incomeMinor: sumMinor(income.map((i) => i.amountMinor)),
      expenseCount: expenses.length,
      previousExpenseMinor: sumMinor(prevExpenses.map((e) => e.amountMinor)),
      previousIncomeMinor: sumMinor(allIncome.filter((i) => inP(i.date)).map((i) => i.amountMinor)),
      vatMinor: sumMinor(withVat.map((e) => e.vatMinor ?? 0)),
    },
    monthly,
    byCategory,
    incomeByCategory,
    byVendor,
    byPayment,
    vatByQuarter,
    itemPrices: itemPriceHistory(expenses),
    expenses,
    income,
  };
}

/** Number of days in an inclusive ISO range. */
export const daysInRange = (from: ISODate, to: ISODate) => differenceInCalendarDays(parseISO(to), parseISO(from)) + 1;

/* ---------- Recurring ---------- */

/** The date one period after `iso`. Monthly keeps the day, clamped to short months (31 Jan → 28 Feb). */
export function nextOccurrence(iso: ISODate, frequency: "weekly" | "monthly", anchorDay?: number): ISODate {
  const d = parseISO(iso);
  if (frequency === "weekly") return format(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7), "yyyy-MM-dd");
  const day = anchorDay ?? d.getDate();
  const first = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  const last = getDaysInMonth(first);
  return format(new Date(first.getFullYear(), first.getMonth(), Math.min(day, last)), "yyyy-MM-dd");
}

/**
 * Dates due on or before `today`, starting at `nextDate`, and the following next date. Capped so a
 * rule left alone for years doesn't flood the drafts.
 */
export function dueOccurrences(nextDate: ISODate, frequency: "weekly" | "monthly", today: ISODate, max = 12): { due: ISODate[]; next: ISODate } {
  const anchor = Number(nextDate.slice(8, 10));
  const due: ISODate[] = [];
  let d = nextDate;
  while (d <= today) {
    due.push(d);
    d = nextOccurrence(d, frequency, anchor);
  }
  return { due: due.slice(-max), next: d };
}

/* ---------- Item prices ---------- */

/** "  Basmati  Rice 5KG " → "basmati rice 5kg" */
export const itemKey = (name: string) => name.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Unit price of every item each time it was bought (expenses with line items), for items bought
 * at least twice. Sorted by the size of the price change, biggest first.
 */
export function itemPriceHistory(expenses: Expense[]): ItemPriceSeries[] {
  type Group = { names: Map<string, number>; points: ItemPriceSeries["points"] };
  const groups = new Map<string, Group>();
  for (const e of expenses) {
    for (const it of e.items ?? []) {
      if (!it.name.trim() || it.unitMinor <= 0) continue;
      const key = itemKey(it.name);
      const g: Group = groups.get(key) ?? { names: new Map(), points: [] };
      g.names.set(it.name.trim(), (g.names.get(it.name.trim()) ?? 0) + 1);
      g.points.push({ date: e.date, unitMinor: it.unitMinor, qtyMilli: it.qtyMilli, vendorName: e.vendorName, expenseNumber: e.number });
      groups.set(key, g);
    }
  }
  const out: ItemPriceSeries[] = [];
  for (const [key, g] of groups) {
    if (g.points.length < 2) continue;
    const points = [...g.points].sort((a, b) => a.date.localeCompare(b.date) || a.expenseNumber.localeCompare(b.expenseNumber));
    const prices = points.map((p) => p.unitMinor);
    const firstMinor = prices[0];
    const lastMinor = prices[prices.length - 1];
    out.push({
      key,
      name: [...g.names.entries()].sort((a, b) => b[1] - a[1])[0][0],
      points,
      firstMinor,
      lastMinor,
      minMinor: Math.min(...prices),
      maxMinor: Math.max(...prices),
      changePct: firstMinor ? ((lastMinor - firstMinor) / firstMinor) * 100 : null,
    });
  }
  return out.sort((a, b) => Math.abs(b.changePct ?? 0) - Math.abs(a.changePct ?? 0) || a.name.localeCompare(b.name));
}

/** Apply remembered item renames (keyed by normalised original name) to a list of items. */
export function applyItemNames<T extends { name: string }>(items: T[], names: Record<string, string>): T[] {
  return items.map((it) => {
    const to = names[itemKey(it.name)];
    return to && to !== it.name ? { ...it, name: to } : it;
  });
}
