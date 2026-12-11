import { format, startOfMonth, subMonths } from "date-fns";
import type { Api } from "./api";
import { fromISO, inRange, previousRange, toISO } from "./dates";
import { sumMinor } from "./money";
import { applyItemNames, buildBudgetMonth, buildReport, categoryStats, dueOccurrences, itemKey, vendorStats } from "./analytics";
import { LEDGER_FIRST_NUMBER, ledger, mergeSaved, type LedgerKind, type Tombstone } from "./ledger";
import { inboxOrEmpty, isTauri, mobile, projectKey } from "./mobile";
import { sampleDataOn } from "./sample-data";
import { isMobileQuickId, isMobileReceiptId, mobileQuickKey, mobileReceiptKey, quickToExpense, reviewFromInbox } from "./mobile-inbox";
import { buildReceipts } from "./mock/receipts";
import { buildSeed, CATEGORIES, VENDORS } from "./mock/seed";
import type {
  ApiError,
  AppSettings,
  Budget,
  Category,
  RecurringRule,
  ExpenseTemplate,
  Income,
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
 *   Settings › Your data › Remove sample data                 // start with no demo data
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
const empty = !sampleDataOn();
const seed = buildSeed(now);
let expenses: Expense[] = empty ? [] : seed.expenses;
let templates: ExpenseTemplate[] = [];
const deleted = new Map<string, Expense>();
const restorable = new Set<string>();
let income: Income[] = empty ? [] : seed.income;
let budgets: Budget[] = empty ? [] : seed.budgets;
let vendors: Vendor[] = empty ? [] : [...VENDORS];
let categories: Category[] = [...CATEGORIES];
const deletedIncome = new Map<string, Income>();
let recurring: RecurringRule[] = [];
let receipts: ReceiptReview[] = empty ? [] : buildReceipts(now);
const decided = new Map<string, ReceiptReview>();
let nextNumber = 1001 + seed.expenses.length;

/* ---------- Durable expenses (desktop app) ----------
 * Demo data is regenerated on every launch, but expenses the user adds or approves (including
 * phone submissions) are written through to the interim ledger and reloaded at start-up. */

/** Ids of expenses that live in the durable ledger. */
const saved = new Set<string>();

/** Load saved data. main.tsx awaits this before the first render (behind the splash). */
export async function initMockApi(): Promise<void> {
  if (!isTauri()) return;
  try {
    const [savedExpenses, savedIncome, savedCategories, savedVendors, savedBudgets, savedRecurring] = await Promise.all([
      ledger.list<Expense>("expense"),
      ledger.list<Income | Tombstone>("income"),
      ledger.list<Category | Tombstone>("category"),
      ledger.list<Vendor | Tombstone>("vendor"),
      ledger.list<Budget | Tombstone>("budget"),
      ledger.list<RecurringRule | Tombstone>("recurring"),
    ]);
    recurring = mergeSaved([], savedRecurring);
    templates = mergeSaved([], await ledger.list<ExpenseTemplate | Tombstone>("template"));
    savedExpenses.forEach((e) => saved.add(e.id));
    expenses = [...expenses.filter((e) => !saved.has(e.id)), ...savedExpenses];
    income = mergeSaved(income, savedIncome);
    categories = mergeSaved(categories, savedCategories);
    vendors = mergeSaved(vendors, savedVendors);
    budgets = mergeSaved(budgets, savedBudgets);
    // Every expense's vendor must exist (e.g. one created by an approval in an earlier session).
    for (const e of expenses) if (e.vendorId && !vendors.some((v) => v.id === e.vendorId)) vendors.push({ id: e.vendorId, name: e.vendorName });
    await runRecurringNow();
    await backfillReceiptItems();
    // Daily automatic backup; never block start-up on it.
    void import("./backup").then(({ runDailyBackup }) => runDailyBackup(loadSettings(), toISO(now))).catch((e) => console.error("Automatic backup failed", e));
  } catch (e) {
    console.error("Couldn't load saved data", e);
  }
}

const ITEM_NAMES_KEY = "spendly.itemNames";
/** Item names the user corrected, keyed by the normalised name as read from receipts. */
function itemNames(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(ITEM_NAMES_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

/**
 * Expenses approved before line items were kept get them back from the receipt the desktop still
 * has on file. Runs once per expense; never blocks start-up.
 */
async function backfillReceiptItems(): Promise<void> {
  const missing = expenses.filter((e) => !e.items && e.receiptId && isMobileReceiptId(e.receiptId));
  if (!missing.length) return;
  try {
    const found = await mobile.receiptsExtracted(missing.map((e) => mobileReceiptKey(e.receiptId!)));
    const updated: Expense[] = [];
    for (const e of missing) {
      const items = (found[mobileReceiptKey(e.receiptId!)]?.items ?? [])
        .filter((i) => i.name.trim())
        .map((i) => ({ name: i.name.trim(), qtyMilli: i.qtyMilli, unitMinor: i.unitMinor, totalMinor: i.totalMinor }));
      if (items.length) updated.push({ ...e, items: applyItemNames(items, itemNames()) });
    }
    if (!updated.length) return;
    await persistSaved(updated);
    const byId = new Map(updated.map((e) => [e.id, e]));
    expenses = expenses.map((e) => byId.get(e.id) ?? e);
  } catch (e) {
    console.error("Couldn't recover receipt items", e);
  }
}

/** Create a draft for every due occurrence of every active rule and move each rule forward. */
async function runRecurringNow(): Promise<number> {
  const today = toISO(now);
  let created = 0;
  for (const rule of recurring.filter((r) => r.active)) {
    const { due, next } = dueOccurrences(rule.nextDate, rule.frequency, today);
    if (!due.length) continue;
    for (const date of due) {
      const payee = payeeFor(rule.vendorName, rule.description, rule.categoryId);
      const draft: Expense = {
        ...(await newIdentity()),
        date,
        vendorId: payee.vendorId,
        vendorName: payee.vendorName,
        description: rule.description || `${rule.frequency === "weekly" ? "Weekly" : "Monthly"} payment`,
        categoryId: rule.categoryId,
        paymentMethod: rule.paymentMethod,
        status: "draft",
        amountMinor: rule.amountMinor,
        currency: rule.currency,
        note: "Created by a recurring expense. Check the amount, then save.",
        recurring: true,
        needsReview: true,
      };
      await persist([draft]);
      expenses = [...expenses, draft];
      created += 1;
    }
    const updated = { ...rule, nextDate: next };
    await saveRecords("recurring", [updated]);
    recurring = recurring.map((r) => (r.id === rule.id ? updated : r));
  }
  return created;
}

/** Write records of any kind through to the durable ledger (desktop app only). */
async function saveRecords<T extends { id: string }>(kind: LedgerKind, records: (T | Tombstone)[]): Promise<void> {
  if (!isTauri() || !records.length) return;
  try {
    await ledger.put(kind, records);
  } catch (e) {
    throw { code: "IO", message: "Couldn't save your change to disk.", hint: String(e) } satisfies ApiError;
  }
}
const tombstones = (ids: string[]): Tombstone[] => ids.map((id) => ({ id, deleted: true }));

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
    await ledger.put("expense", list);
    list.forEach((e) => saved.add(e.id));
  } catch (e) {
    throw { code: "IO", message: "Couldn't save the expense to disk.", hint: String(e) } satisfies ApiError;
  }
}

async function unpersist(ids: string[]): Promise<void> {
  const ours = ids.filter((id) => saved.has(id));
  if (!isTauri() || !ours.length) return;
  await ledger.remove("expense", ours);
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

/** Expenses that count towards totals: everything except drafts. */
const liveExpenses = () => expenses.filter((e) => e.status !== "draft");

function vendorFor(name: string): Vendor {
  const normalized = name.trim().toLowerCase();
  const found = vendors.find((v) => v.name.toLowerCase() === normalized);
  if (found) return found;
  const created: Vendor = { id: `ven-${crypto.randomUUID()}`, name: name.trim() };
  vendors.push(created);
  void saveRecords("vendor", [created]).catch(() => {});
  return created;
}

/**
 * Who an expense was paid to. The vendor is optional (rent, fees, a gift): without one, the
 * expense is labelled by its description or category and isn't added to the vendor list.
 */
function payeeFor(name: string | undefined, description: string | undefined, categoryId: string): { vendor: Vendor | null; vendorId: string; vendorName: string } {
  if (name?.trim()) {
    const vendor = vendorFor(name);
    return { vendor, vendorId: vendor.id, vendorName: vendor.name };
  }
  const label = description?.trim() || categories.find((c) => c.id === categoryId)?.name || "Expense";
  return { vendor: null, vendorId: "", vendorName: label };
}

/** Remember the category last used with a vendor, so it's suggested next time (FR-29). */
function learnCategory(vendor: Vendor | null, categoryId: string, status: Expense["status"]) {
  if (!vendor || status === "draft" || !categoryId || vendor.defaultCategoryId === categoryId) return;
  const updated = { ...vendor, defaultCategoryId: categoryId };
  vendors = vendors.map((v) => (v.id === vendor.id ? updated : v));
  void saveRecords("vendor", [updated]).catch(() => {});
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

async function expenseFromReceipt(id: string, data: ReceiptApproval, status: Expense["status"], origin?: Expense["origin"]): Promise<Expense> {
  const vendor = vendorFor(data.vendor);
  learnCategory(vendor, data.categoryId, status);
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
    ...(origin ? { origin } : {}),
    ...(data.items.length
      ? {
          items: applyItemNames(
            data.items.filter((i) => i.name.trim()).map((i) => ({ name: i.name.trim(), qtyMilli: i.qtyMilli, unitMinor: i.unitMinor, totalMinor: i.totalMinor })),
            itemNames(),
          ),
        }
      : {}),
  };
  await persist([expense]);
  expenses = [...expenses, expense];
  return expense;
}

/** Which phone a receipt came from (none for receipts added on this computer). */
async function receiptOrigin(id: string): Promise<Expense["origin"]> {
  const key = mobileReceiptKey(id);
  const r = (await inboxOrEmpty()).receipts.find((x) => x.id === key);
  return r && r.deviceId !== "desktop" ? { deviceId: r.deviceId, kind: "receipt", id: key } : undefined;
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
  const names = new Map(inbox.projects.map((p) => [projectKey(p.deviceId, p.clientId), p.name]));
  return inbox.quickExpenses.map((q) =>
    quickToExpense(q, q.vendor.trim() ? vendorFor(q.vendor).id : "", q.projectId ? names.get(projectKey(q.deviceId, q.projectId)) : undefined),
  );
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
    return delay(categories, 60);
  },

  async listVendors() {
    return delay(
      vendors.map((v) => ({ ...v, receiptCount: expenses.filter((e) => e.vendorId === v.id && e.receiptId).length })),
      60,
    );
  },

  /* ---------- Categories ---------- */

  async categoryStats() {
    return delay(categoryStats(liveExpenses(), income, now), 80);
  },

  async renameItems(renames, exceptId) {
    const map: Record<string, string> = {};
    for (const r of renames) {
      const to = r.to.trim().replace(/\s+/g, " ");
      if (to && itemKey(r.from) !== itemKey(to)) map[itemKey(r.from)] = to;
    }
    if (!Object.keys(map).length) return 0;
    // Remember for later receipts; earlier corrections that pointed at an old name follow along.
    const names = itemNames();
    for (const [k, v] of Object.entries(names)) if (map[itemKey(v)]) names[k] = map[itemKey(v)];
    localStorage.setItem(ITEM_NAMES_KEY, JSON.stringify({ ...names, ...map }));
    const changed = expenses
      .filter((e) => e.id !== exceptId && e.items?.some((i) => map[itemKey(i.name)]))
      .map((e) => ({ ...e, items: applyItemNames(e.items!, map) }));
    if (changed.length) {
      await persistSaved(changed);
      const byId = new Map(changed.map((e) => [e.id, e]));
      expenses = expenses.map((e) => byId.get(e.id) ?? e);
    }
    return delay(changed.length, 0);
  },

  async createCategory(input) {
    const name = input.name.trim();
    if (!name) throw { code: "VALIDATION", message: "Enter a name." } satisfies ApiError;
    if (categories.some((c) => c.kind === input.kind && c.name.toLowerCase() === name.toLowerCase()))
      throw { code: "CONFLICT", message: `There's already a category called "${name}".` } satisfies ApiError;
    const created: Category = { id: `cat-${crypto.randomUUID()}`, name, color: input.color, kind: input.kind };
    await saveRecords("category", [created]);
    categories = [...categories, created];
    return delay(created, 0);
  },

  async updateCategory(id, patch) {
    const current = categories.find((c) => c.id === id);
    if (!current) throw { code: "NOT_FOUND", message: "That category no longer exists." } satisfies ApiError;
    const name = patch.name?.trim();
    if (patch.name !== undefined && !name) throw { code: "VALIDATION", message: "Enter a name." } satisfies ApiError;
    if (name && categories.some((c) => c.id !== id && c.kind === current.kind && c.name.toLowerCase() === name.toLowerCase()))
      throw { code: "CONFLICT", message: `There's already a category called "${name}".` } satisfies ApiError;
    const updated: Category = { ...current, ...patch, ...(name ? { name } : {}) };
    await saveRecords("category", [updated]);
    categories = categories.map((c) => (c.id === id ? updated : c));
    return delay(updated, 0);
  },

  /* ---------- Vendors ---------- */

  async vendorStats(range) {
    await delay(null, 120);
    return delay(vendorStats(vendors, liveExpenses(), range?.from, range?.to), 0);
  },

  async updateVendor(id, patch) {
    const current = vendors.find((v) => v.id === id);
    if (!current) throw { code: "NOT_FOUND", message: "That vendor no longer exists." } satisfies ApiError;
    const name = patch.name?.trim();
    if (patch.name !== undefined && !name) throw { code: "VALIDATION", message: "Enter a name." } satisfies ApiError;
    const clash = name ? vendors.find((v) => v.id !== id && v.name.toLowerCase() === name.toLowerCase()) : undefined;
    if (clash) throw { code: "CONFLICT", message: `"${clash.name}" already exists.`, hint: "Merge the two vendors instead." } satisfies ApiError;
    const updated: Vendor = { ...current, ...patch, ...(name ? { name } : {}) };
    await saveRecords("vendor", [updated]);
    vendors = vendors.map((v) => (v.id === id ? updated : v));
    if (name && name !== current.name) {
      expenses = expenses.map((e) => (e.vendorId === id ? { ...e, vendorName: name } : e));
      await persistSaved(expenses.filter((e) => e.vendorId === id));
    }
    return delay(updated, 0);
  },

  async mergeVendors(targetId, sourceIds) {
    const target = vendors.find((v) => v.id === targetId);
    const sources = sourceIds.filter((id) => id !== targetId);
    if (!target) throw { code: "NOT_FOUND", message: "The vendor to keep no longer exists." } satisfies ApiError;
    const moving = new Set(sources);
    const moved = expenses.filter((e) => moving.has(e.vendorId));
    expenses = expenses.map((e) => (moving.has(e.vendorId) ? { ...e, vendorId: target.id, vendorName: target.name } : e));
    await persistSaved(expenses.filter((e) => e.vendorId === target.id));
    await saveRecords("vendor", tombstones(sources));
    vendors = vendors.filter((v) => !moving.has(v.id));
    return delay({ moved: moved.length }, 200);
  },

  async deleteVendor(id) {
    if (expenses.some((e) => e.vendorId === id))
      throw { code: "CONFLICT", message: "This vendor has expenses.", hint: "Merge it into another vendor instead." } satisfies ApiError;
    await saveRecords("vendor", tombstones([id]));
    vendors = vendors.filter((v) => v.id !== id);
    return delay(undefined, 0);
  },

  /* ---------- Income ---------- */

  async listIncome(query) {
    await delay(null);
    fail("income");
    const q = query.search?.trim().toLowerCase();
    const match = (i: Income) =>
      (!query.categoryIds?.length || query.categoryIds.includes(i.categoryId)) &&
      (!q || `${i.source} ${i.note ?? ""}`.toLowerCase().includes(q));
    const rows = income
      .filter((i) => match(i) && inRange(i.date, query.from, query.to))
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
    let previousMinor: number | null = null;
    if (query.from && query.to) {
      const prev = previousRange({ preset: query.preset ?? "custom", from: query.from, to: query.to }, now);
      previousMinor = sumMinor(income.filter((i) => match(i) && inRange(i.date, prev.from, prev.to)).map((i) => i.amountMinor));
    }
    return delay({ rows, sumMinor: sumMinor(rows.map((r) => r.amountMinor)), previousMinor }, 0);
  },

  async createIncome(input) {
    const created: Income = { ...input, source: input.source.trim(), id: `inc-${crypto.randomUUID()}` };
    await saveRecords("income", [created]);
    income = [...income, created];
    return delay(created, 0);
  },

  async updateIncome(id, patch) {
    const current = income.find((i) => i.id === id);
    if (!current) throw { code: "NOT_FOUND", message: "That income entry no longer exists." } satisfies ApiError;
    const updated: Income = { ...current, ...patch };
    await saveRecords("income", [updated]);
    income = income.map((i) => (i.id === id ? updated : i));
    return delay(updated, 0);
  },

  async deleteIncome(ids) {
    const set = new Set(ids);
    const removed = income.filter((i) => set.has(i.id));
    await saveRecords("income", tombstones(removed.map((i) => i.id)));
    removed.forEach((i) => deletedIncome.set(i.id, i));
    income = income.filter((i) => !set.has(i.id));
    return delay(removed, 0);
  },

  async restoreIncome(ids) {
    const back = ids.map((id) => deletedIncome.get(id)).filter((i): i is Income => !!i);
    await saveRecords("income", back);
    ids.forEach((id) => deletedIncome.delete(id));
    income = [...income, ...back];
    return delay(undefined, 0);
  },

  /* ---------- Budgets ---------- */

  async budgetMonth(month) {
    await delay(null, 160);
    fail("budgets");
    return delay(buildBudgetMonth(month, budgets, liveExpenses(), categories, now), 0);
  },

  async setBudget(categoryId, limitMinor) {
    if (!Number.isInteger(limitMinor) || limitMinor <= 0) throw { code: "VALIDATION", message: "Enter a limit greater than 0." } satisfies ApiError;
    const existing = budgets.find((b) => b.categoryId === categoryId);
    const budget: Budget = existing ? { ...existing, limitMinor } : { id: `bud-${crypto.randomUUID()}`, categoryId, limitMinor };
    await saveRecords("budget", [budget]);
    budgets = existing ? budgets.map((b) => (b.id === budget.id ? budget : b)) : [...budgets, budget];
    return delay(budget, 0);
  },

  async deleteBudget(id) {
    await saveRecords("budget", tombstones([id]));
    budgets = budgets.filter((b) => b.id !== id);
    return delay(undefined, 0);
  },

  /* ---------- Recurring ---------- */

  async listTemplates() {
    return delay([...templates].sort((a, b) => a.name.localeCompare(b.name)), 0);
  },

  async saveTemplate(input) {
    const name = input.name.trim().replace(/\s+/g, " ");
    if (!name) throw { code: "VALIDATION", message: "Give it a name, e.g. Rent." } satisfies ApiError;
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) throw { code: "VALIDATION", message: "Enter an amount greater than 0." } satisfies ApiError;
    // Saving under an existing name updates that one instead of adding a near-duplicate.
    const same = templates.find((t) => t.id === input.id || t.name.toLowerCase() === name.toLowerCase());
    const t: ExpenseTemplate = { ...input, name, vendorName: input.vendorName.trim(), id: same?.id ?? `tpl-${crypto.randomUUID()}` };
    await saveRecords("template", [t]);
    templates = same ? templates.map((x) => (x.id === t.id ? t : x)) : [...templates, t];
    return delay(t, 0);
  },

  async deleteTemplate(id) {
    if (isTauri()) await ledger.remove("template", [id]);
    templates = templates.filter((t) => t.id !== id);
    return delay(undefined, 0);
  },

  async listRecurring() {
    return delay([...recurring].sort((a, b) => a.nextDate.localeCompare(b.nextDate)), 60);
  },

  async saveRecurring(input) {
    if (!Number.isInteger(input.amountMinor) || input.amountMinor <= 0) throw { code: "VALIDATION", message: "Enter an amount greater than 0." } satisfies ApiError;
    const rule: RecurringRule = { ...input, vendorName: input.vendorName.trim(), id: input.id ?? `rec-${crypto.randomUUID()}` };
    await saveRecords("recurring", [rule]);
    recurring = recurring.some((r) => r.id === rule.id) ? recurring.map((r) => (r.id === rule.id ? rule : r)) : [...recurring, rule];
    return delay(rule, 0);
  },

  async deleteRecurring(id) {
    await saveRecords("recurring", tombstones([id]));
    recurring = recurring.filter((r) => r.id !== id);
    return delay(undefined, 0);
  },

  async runRecurring() {
    return delay(await runRecurringNow(), 0);
  },

  /* ---------- Reports ---------- */

  async report(range) {
    await delay(null, 200);
    fail("reports");
    return delay(buildReport(range, previousRange(range, now), liveExpenses(), income), 0);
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
      name: b.categoryId ? (categories.find((c) => c.id === b.categoryId)?.name ?? "Unknown category") : "Overall",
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
    const payee = payeeFor(input.vendorName, input.description, input.categoryId);
    learnCategory(payee.vendor, input.categoryId, input.status);
    const expense: Expense = {
      ...input,
      ...(await newIdentity()),
      vendorId: payee.vendorId,
      vendorName: payee.vendorName,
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
        projectId: draft.projectId,
        projectName: draft.projectName,
        receiptId: draft.receiptId,
        origin: draft.origin,
      });
      await mobile.resolveQuick(mobileQuickKey(id), true, created.number);
      return created;
    }
    const idx = expenses.findIndex((e) => e.id === id);
    if (idx < 0) throw { code: "NOT_FOUND", message: "That expense no longer exists." } satisfies ApiError;
    const merged = { ...expenses[idx], ...patch };
    // A vendor given (or cleared) in the patch decides who it was paid to; otherwise keep it.
    const payee = patch.vendorName !== undefined ? payeeFor(patch.vendorName, merged.description, merged.categoryId) : undefined;
    const updated: Expense = {
      ...merged,
      ...(payee ? { vendorId: payee.vendorId, vendorName: payee.vendorName } : {}),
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
      const expense = await expenseFromReceipt(id, data, "paid", await receiptOrigin(id));
      await mobile.resolveReceipt(mobileReceiptKey(id), true, expense.number);
      return delay(expense, 0);
    }
    return delay(await receiptToExpense(id, data, "paid"));
  },

  async saveReceiptDraft(id, data) {
    if (isMobileReceiptId(id)) {
      const expense = await expenseFromReceipt(id, data, "draft", await receiptOrigin(id));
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
