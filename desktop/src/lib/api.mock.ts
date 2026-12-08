import { format, startOfMonth, subMonths } from "date-fns";
import type { Api } from "./api";
import { fromISO, inRange, previousRange, toISO } from "./dates";
import { sumMinor } from "./money";
import { LEDGER_FIRST_NUMBER, ledger } from "./ledger";
import { inboxOrEmpty, isTauri, mobile } from "./mobile";
import { isMobileQuickId, isMobileReceiptId, mobileQuickKey, mobileReceiptKey, quickToExpense, reviewFromInbox } from "./mobile-inbox";
import { buildReceipts } from "./mock/receipts";
import { buildSeed, CATEGORIES, VENDORS } from "./mock/seed";
import type {
  ApiError,
  AppSettings,
  Expense,
  ExpenseInput,
  ExpenseQuery,
  ExpenseView,
  ReceiptApproval,
  ReceiptReview,
  Transaction,
  Vendor,
} from "./types";

/**
 * In-memory implementation of the Tauri command API, used until the Rust core lands (M2).
 * Simulates latency so loading states are visible.
 *
 * Dev helpers (browser console):
 *   localStorage.setItem("spendly.mock.fail", "dashboard")   // or "expenses", "receipt"
 *   localStorage.setItem("spendly.mock.empty", "1")          // start with no data
 */

const LATENCY = 280;
const SETTINGS_KEY = "spendly.settings";

const flag = (k: string) => (typeof localStorage !== "undefined" ? localStorage.getItem(k) : null);
const delay = <T,>(value: T, ms = LATENCY) => new Promise<T>((r) => setTimeout(() => r(structuredClone(value)), ms));
const fail = (area: string): void => {
  if (flag("spendly.mock.fail") === area) {
    const err: ApiError = {
      code: "IO",
      message: "Couldn't read the local database.",
      hint: "The data file may be locked by another program. Close other copies of Spendly and try again.",
    };
    throw err;
  }
};

const now = new Date();
const empty = flag("spendly.mock.empty") === "1";
const seed = buildSeed(now);
let expenses: Expense[] = empty ? [] : seed.expenses;
const deleted = new Map<string, Expense>();
const restorable = new Set<string>();
const income = empty ? [] : seed.income;
const budgets = seed.budgets;
const vendors: Vendor[] = [...VENDORS];
let receipts: ReceiptReview[] = empty ? [] : buildReceipts(now);
const decided = new Map<string, ReceiptReview>();
let nextNumber = 1001 + seed.expenses.length;

/* ---------- Durable expenses (desktop app) ----------
 * Demo data is regenerated on every launch, but expenses the user adds or approves (including
 * phone submissions) are written through to the interim ledger and reloaded at start-up. */

/** Ids of expenses that live in the durable ledger. */
const saved = new Set<string>();

/** Load saved expenses. main.tsx awaits this before the first render (behind the splash). */
export async function initMockApi(): Promise<void> {
  if (!isTauri()) return;
  try {
    const rows = await ledger.list();
    rows.forEach((e) => saved.add(e.id));
    expenses = [...expenses.filter((e) => !saved.has(e.id)), ...rows];
  } catch (e) {
    console.error("Couldn't load saved expenses", e);
  }
}

/** Id and number for a new expense: durable and never reused in the desktop app. */
async function newIdentity(): Promise<{ id: string; number: string }> {
  if (!isTauri()) {
    const n = nextNumber++;
    return { id: `exp-${n}`, number: `EXP-${n}` };
  }
  const n = await ledger.nextNumber(LEDGER_FIRST_NUMBER);
  return { id: `exp-${crypto.randomUUID()}`, number: `EXP-${n}` };
}

async function persist(list: Expense[]): Promise<void> {
  if (!isTauri() || !list.length) return;
  try {
    await Promise.all(list.map((e) => ledger.put(e)));
    list.forEach((e) => saved.add(e.id));
  } catch (e) {
    throw { code: "IO", message: "Couldn't save the expense to disk.", hint: String(e) } satisfies ApiError;
  }
}

async function unpersist(ids: string[]): Promise<void> {
  const ours = ids.filter((id) => saved.has(id));
  if (!isTauri() || !ours.length) return;
  await ledger.remove(ours);
  ours.forEach((id) => saved.delete(id));
}

/** Persist only expenses that are already durable (edits to demo rows stay in memory). */
const persistSaved = (list: Expense[]) => persist(list.filter((e) => saved.has(e.id)));

const defaultSettings: AppSettings = { theme: "system", currency: "LKR", userName: "Kasun", vatRateBp: null };

function loadSettings(): AppSettings {
  try {
    const raw = flag(SETTINGS_KEY);
    return raw ? { ...defaultSettings, ...JSON.parse(raw) } : defaultSettings;
  } catch {
    return defaultSettings;
  }
}

function vendorFor(name: string): Vendor {
  const normalized = name.trim().toLowerCase();
  const found = vendors.find((v) => v.name.toLowerCase() === normalized);
  if (found) return found;
  const created: Vendor = { id: `ven-${crypto.randomUUID()}`, name: name.trim() };
  vendors.push(created);
  return created;
}

function matchesView(e: Expense, view: ExpenseView): boolean {
  switch (view) {
    case "all":
      return e.status !== "draft";
    case "unpaid":
      return e.status === "unpaid";
    case "recurring":
      return e.recurring && e.status !== "draft";
    case "drafts":
      return e.status === "draft";
    case "review":
      return e.needsReview;
  }
}

function relayout(list: ReceiptReview[]): ReceiptReview[] {
  return list.map((r, i) => ({
    ...r,
    queue: { index: i + 1, total: list.length, prevId: list[i - 1]?.id, nextId: list[i + 1]?.id },
  }));
}
receipts = relayout(receipts);

async function receiptToExpense(id: string, data: ReceiptApproval, status: Expense["status"]): Promise<Expense> {
  const expense = await expenseFromReceipt(id, data, status);
  const r = receipts.find((x) => x.id === id);
  if (r) decided.set(id, r);
  receipts = relayout(receipts.filter((x) => x.id !== id));
  return expense;
}

async function expenseFromReceipt(id: string, data: ReceiptApproval, status: Expense["status"]): Promise<Expense> {
  const vendor = vendorFor(data.vendor);
  const expense: Expense = {
    ...(await newIdentity()),
    date: data.date,
    vendorId: vendor.id,
    vendorName: vendor.name,
    description: data.items.length ? data.items.map((i) => i.name).slice(0, 3).join(", ") : "Scanned receipt",
    categoryId: data.categoryId,
    paymentMethod: data.paymentMethod,
    status,
    amountMinor: data.totalMinor,
    currency: data.currency,
    vatMinor: data.vatMinor || undefined,
    note: data.receiptNumber ? `Receipt ${data.receiptNumber}${data.time ? ` · ${data.time}` : ""}` : undefined,
    receiptId: id,
    recurring: false,
    needsReview: status === "draft",
  };
  await persist([expense]);
  expenses = [...expenses, expense];
  return expense;
}

/** Local sample receipts followed by receipts uploaded from paired phones (desktop app only). */
async function combinedQueue(): Promise<{ id: string; fileName: string }[]> {
  const inbox = await inboxOrEmpty();
  return [
    ...receipts.map((r) => ({ id: r.id, fileName: r.fileName })),
    ...inbox.receipts.map((r) => ({ id: `mobile:${r.id}`, fileName: `${r.fileName} · from ${r.deviceName}` })),
  ];
}

function queueInfo(list: { id: string }[], id: string): ReceiptReview["queue"] {
  const i = list.findIndex((x) => x.id === id);
  return { index: i + 1, total: list.length, prevId: list[i - 1]?.id, nextId: list[i + 1]?.id };
}

async function phoneDrafts(): Promise<Expense[]> {
  const inbox = await inboxOrEmpty();
  return inbox.quickExpenses.map((q) => quickToExpense(q, vendorFor(q.vendor).id));
}

function withMatches(r: ReceiptReview): ReceiptReview {
  const vendor = vendors.find((v) => v.name.toLowerCase() === (r.fields.vendor.value ?? "").toLowerCase());
  const vendorMatch = vendor
    ? { vendorId: vendor.id, receiptCount: expenses.filter((e) => e.vendorId === vendor.id && e.receiptId).length }
    : undefined;
  const dup = expenses.find(
    (e) => e.vendorId === vendor?.id && e.date === r.fields.date.value && e.amountMinor === r.total.value && e.status !== "draft",
  );
  return structuredClone({ ...r, vendorMatch, duplicateOf: dup ? { expenseNumber: dup.number, expenseId: dup.id } : undefined });
}

export const mockApi: Api = {
  async getSettings() {
    return delay(loadSettings(), 0);
  },

  async setSettings(patch) {
    const next = { ...loadSettings(), ...patch };
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    return delay(next, 0);
  },

  async listCategories() {
    return delay(CATEGORIES, 60);
  },

  async listVendors() {
    return delay(
      vendors.map((v) => ({ ...v, receiptCount: expenses.filter((e) => e.vendorId === v.id && e.receiptId).length })),
      60,
    );
  },

  async dashboardSummary(range) {
    await delay(null);
    fail("dashboard");
    const prev = previousRange(range, now);
    const live = expenses.filter((e) => e.status !== "draft");
    const inR = (d: string) => inRange(d, range.from, range.to);
    const inP = (d: string) => inRange(d, prev.from, prev.to);

    const exp = live.filter((e) => inR(e.date));
    const expPrev = live.filter((e) => inP(e.date));
    const inc = income.filter((i) => inR(i.date));
    const incPrev = income.filter((i) => inP(i.date));
    const outstanding = live.filter((e) => e.status === "unpaid");
    const outstandingPrev = live.filter((e) => e.status === "unpaid" && e.date <= prev.to);

    const monthly = Array.from({ length: 12 }, (_, i) => {
      const month = format(startOfMonth(subMonths(now, 11 - i)), "yyyy-MM");
      return { month, totalMinor: sumMinor(live.filter((e) => e.date.startsWith(month)).map((e) => e.amountMinor)) };
    });

    // Budgets are monthly, so measure them against the month the range ends in.
    const budgetMonth = format(fromISO(range.to > toISO(now) ? toISO(now) : range.to), "yyyy-MM");
    const monthExp = live.filter((e) => e.date.startsWith(budgetMonth));
    const budgetRows = budgets.map((b) => ({
      budgetId: b.id,
      categoryId: b.categoryId,
      name: b.categoryId ? CATEGORIES.find((c) => c.id === b.categoryId)!.name : "Overall",
      limitMinor: b.limitMinor,
      spentMinor: sumMinor(monthExp.filter((e) => !b.categoryId || e.categoryId === b.categoryId).map((e) => e.amountMinor)),
    }));

    const byCat = new Map<string, number>();
    for (const e of exp) byCat.set(e.categoryId, (byCat.get(e.categoryId) ?? 0) + e.amountMinor);
    const topCategories = [...byCat.entries()]
      .map(([categoryId, totalMinor]) => ({ categoryId, totalMinor }))
      .sort((a, b) => b.totalMinor - a.totalMinor)
      .slice(0, 6);

    const recent: Transaction[] = [
      ...live.map((e) => ({ kind: "expense" as const, ...e })),
      ...income.map((i) => ({ kind: "income" as const, ...i })),
    ]
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
      .slice(0, 6);

    return delay(
      {
        range,
        previousLabel: prev.label,
        expenses: { valueMinor: sumMinor(exp.map((e) => e.amountMinor)), previousMinor: sumMinor(expPrev.map((e) => e.amountMinor)) },
        income: { valueMinor: sumMinor(inc.map((i) => i.amountMinor)), previousMinor: sumMinor(incPrev.map((i) => i.amountMinor)) },
        outstanding: {
          valueMinor: sumMinor(outstanding.map((e) => e.amountMinor)),
          previousMinor: sumMinor(outstandingPrev.map((e) => e.amountMinor)),
        },
        monthly,
        budgets: budgetRows,
        topCategories,
        recent,
        receiptsWaiting: (await combinedQueue()).length,
      },
      0,
    );
  },

  async listExpenses(query: ExpenseQuery) {
    await delay(null);
    fail("expenses");
    const f = query.filters;
    const q = f.search?.trim().toLowerCase();
    const all = [...expenses, ...(await phoneDrafts())];
    const base = all.filter((e) => {
      if (!inRange(e.date, f.from, f.to)) return false;
      if (f.categoryIds?.length && !f.categoryIds.includes(e.categoryId)) return false;
      if (f.paymentMethods?.length && !f.paymentMethods.includes(e.paymentMethod)) return false;
      if (f.vendorIds?.length && !f.vendorIds.includes(e.vendorId)) return false;
      if (f.statuses?.length && !f.statuses.includes(e.status)) return false;
      if (f.minMinor !== undefined && e.amountMinor < f.minMinor) return false;
      if (f.maxMinor !== undefined && e.amountMinor > f.maxMinor) return false;
      if (q && !`${e.vendorName} ${e.description} ${e.note ?? ""} ${e.number}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const views: ExpenseView[] = ["all", "unpaid", "recurring", "drafts", "review"];
    const viewCounts = Object.fromEntries(views.map((v) => [v, base.filter((e) => matchesView(e, v)).length])) as Record<
      ExpenseView,
      number
    >;
    const rows = base
      .filter((e) => matchesView(e, query.view))
      .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    return delay(
      {
        rows,
        total: rows.length,
        sumMinor: sumMinor(rows.map((r) => r.amountMinor)),
        unpaidMinor: sumMinor(rows.filter((r) => r.status === "unpaid").map((r) => r.amountMinor)),
        viewCounts,
      },
      0,
    );
  },

  async createExpense(input: ExpenseInput) {
    const vendor = vendorFor(input.vendorName);
    const expense: Expense = {
      ...input,
      ...(await newIdentity()),
      vendorId: vendor.id,
      vendorName: vendor.name,
      recurring: input.recurring ?? false,
      needsReview: false,
    };
    await persist([expense]);
    expenses = [...expenses, expense];
    return delay(expense);
  },

  async updateExpense(id, patch) {
    if (isMobileQuickId(id)) {
      // Accepting a phone draft creates the desktop record, then tells the phone its number.
      const draft = (await phoneDrafts()).find((e) => e.id === id);
      if (!draft) throw { code: "NOT_FOUND", message: "This phone draft was already handled." } satisfies ApiError;
      const merged = { ...draft, ...patch };
      const created = await mockApi.createExpense({
        date: merged.date,
        vendorId: "",
        vendorName: merged.vendorName,
        description: merged.description,
        categoryId: merged.categoryId,
        paymentMethod: merged.paymentMethod,
        status: merged.status === "draft" ? "paid" : merged.status,
        amountMinor: merged.amountMinor,
        currency: merged.currency,
        note: merged.note,
      });
      await mobile.resolveQuick(mobileQuickKey(id), true, created.number);
      return created;
    }
    const idx = expenses.findIndex((e) => e.id === id);
    if (idx < 0) throw { code: "NOT_FOUND", message: "That expense no longer exists." } satisfies ApiError;
    const vendor = patch.vendorName ? vendorFor(patch.vendorName) : undefined;
    const updated: Expense = {
      ...expenses[idx],
      ...patch,
      ...(vendor ? { vendorId: vendor.id, vendorName: vendor.name } : {}),
    } as Expense;
    await persistSaved([updated]);
    expenses = expenses.map((e) => (e.id === id ? updated : e));
    return delay(updated);
  },

  async bulkUpdateExpenses(ids, patch) {
    const set = new Set(ids);
    expenses = expenses.map((e) => (set.has(e.id) ? { ...e, ...patch } : e));
    await persistSaved(expenses.filter((e) => set.has(e.id)));
    return delay(expenses.filter((e) => set.has(e.id)));
  },

  async deleteExpenses(ids) {
    const set = new Set(ids);
    const phone = (await phoneDrafts()).filter((e) => set.has(e.id));
    await Promise.all(phone.map((e) => mobile.resolveQuick(mobileQuickKey(e.id), false)));
    const removed = expenses.filter((e) => set.has(e.id));
    removed.forEach((e) => deleted.set(e.id, e));
    // Remember which were durable so Undo can write them back.
    const wasSaved = removed.filter((e) => saved.has(e.id)).map((e) => e.id);
    await unpersist(wasSaved);
    wasSaved.forEach((id) => restorable.add(id));
    expenses = expenses.filter((e) => !set.has(e.id));
    // Discarded phone drafts can't be restored by Undo; the phone shows them as discarded.
    return delay([...removed, ...phone]);
  },

  async restoreExpenses(ids) {
    const back = ids.map((id) => deleted.get(id)).filter((e): e is Expense => !!e);
    ids.forEach((id) => deleted.delete(id));
    await persist(back.filter((e) => restorable.has(e.id)));
    back.forEach((e) => restorable.delete(e.id));
    expenses = [...expenses, ...back];
    return delay(undefined);
  },

  async receiptQueue() {
    return delay(await combinedQueue(), 60);
  },

  async getReceiptReview(id) {
    await delay(null, 420);
    fail("receipt");
    const queue = await combinedQueue();
    if (isMobileReceiptId(id)) {
      const inbox = await inboxOrEmpty();
      const item = inbox.receipts.find((x) => x.id === mobileReceiptKey(id));
      if (!item) throw { code: "NOT_FOUND", message: "This receipt is no longer in the review queue.", hint: "It may have been approved or rejected already." } satisfies ApiError;
      const review = await reviewFromInbox(item, queueInfo(queue, id));
      return withMatches(review);
    }
    const local = receipts.find((x) => x.id === id);
    if (!local) throw { code: "NOT_FOUND", message: "This receipt is no longer in the review queue.", hint: "It may have been approved or rejected already." } satisfies ApiError;

    return withMatches({ ...local, queue: queueInfo(queue, id) });
  },

  async approveReceipt(id, data) {
    if (isMobileReceiptId(id)) {
      const expense = await expenseFromReceipt(id, data, "paid");
      await mobile.resolveReceipt(mobileReceiptKey(id), true, expense.number);
      return delay(expense, 0);
    }
    return delay(await receiptToExpense(id, data, "paid"));
  },

  async saveReceiptDraft(id, data) {
    if (isMobileReceiptId(id)) {
      const expense = await expenseFromReceipt(id, data, "draft");
      await mobile.resolveReceipt(mobileReceiptKey(id), true, expense.number);
      return delay(expense, 0);
    }
    return delay(await receiptToExpense(id, data, "draft"));
  },

  async undoReceiptDecision(receiptId, expenseId) {
    await unpersist([expenseId]);
    expenses = expenses.filter((e) => e.id !== expenseId);
    if (isMobileReceiptId(receiptId)) {
      await mobile.reopenReceipt(mobileReceiptKey(receiptId));
      return delay(undefined, 0);
    }
    const r = decided.get(receiptId);
    if (r) {
      decided.delete(receiptId);
      receipts = relayout([...receipts, r].sort((a, b) => a.id.localeCompare(b.id)));
    }
    return delay(undefined);
  },

  async rejectReceipt(id) {
    if (isMobileReceiptId(id)) {
      await mobile.resolveReceipt(mobileReceiptKey(id), false);
      return delay(undefined, 0);
    }
    const r = receipts.find((x) => x.id === id);
    if (r) decided.set(id, r);
    receipts = relayout(receipts.filter((r) => r.id !== id));
    return delay(undefined);
  },

  async reprocessReceipt(id) {
    if (isMobileReceiptId(id)) return mockApi.getReceiptReview(id);
    const r = receipts.find((x) => x.id === id);
    if (!r) throw { code: "NOT_FOUND", message: "Receipt not found." } satisfies ApiError;
    return delay(r, 1200);
  },
};
