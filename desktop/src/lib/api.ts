import type {
  AppSettings,
  Budget,
  BudgetMonth,
  Category,
  CategoryInput,
  ExpenseTemplate,
  CategoryStat,
  Income,
  IncomeInput,
  IncomeListResult,
  IncomeQuery,
  RecurringRule,
  ReportData,
  VendorStat,
  DashboardSummary,
  DateRange,
  Expense,
  ExpenseInput,
  ExpenseListResult,
  ExpenseQuery,
  ApiError,
  ReceiptApproval,
  ReceiptReview,
  Vendor,
} from "./types";
import { mockApi } from "./api.mock";

/**
 * The IPC contract between the UI and the Rust core (docs/design.md §4).
 * Components never call Tauri `invoke` directly; they go through `api`.
 * M1 uses the in-memory mock. M2 adds `api.tauri.ts` with the same shape.
 */
export interface Api {
  getSettings(): Promise<AppSettings>;
  setSettings(patch: Partial<AppSettings>): Promise<AppSettings>;

  listCategories(): Promise<Category[]>;
  /**
   * Rename items on every expense that has an item with the same (normalised) name, and remember
   * the new names for receipts approved later. Returns how many other expenses changed.
   */
  renameItems(renames: { from: string; to: string }[], exceptId?: string): Promise<number>;
  categoryStats(): Promise<CategoryStat[]>;
  createCategory(input: CategoryInput): Promise<Category>;
  /** Rename, recolour or archive. Archived categories stay on past records but can't be picked for new ones. */
  updateCategory(id: string, patch: Partial<Pick<Category, "name" | "color" | "archived">>): Promise<Category>;

  listVendors(): Promise<(Vendor & { receiptCount: number })[]>;
  vendorStats(range?: { from?: string; to?: string }): Promise<VendorStat[]>;
  /** Renaming also updates the name shown on that vendor's expenses. */
  updateVendor(id: string, patch: Partial<Pick<Vendor, "name" | "defaultCategoryId">>): Promise<Vendor>;
  /** Move every expense from `sourceIds` to `targetId`, then remove the sources. Returns how many expenses moved. */
  mergeVendors(targetId: string, sourceIds: string[]): Promise<{ moved: number }>;
  /** Only vendors with no expenses can be deleted. */
  deleteVendor(id: string): Promise<void>;

  listIncome(query: IncomeQuery): Promise<IncomeListResult>;
  createIncome(input: IncomeInput): Promise<Income>;
  updateIncome(id: string, patch: Partial<IncomeInput>): Promise<Income>;
  deleteIncome(ids: string[]): Promise<Income[]>;
  restoreIncome(ids: string[]): Promise<void>;

  budgetMonth(month: string): Promise<BudgetMonth>;
  /** Create or change the monthly limit for a category (or overall when categoryId is null). */
  setBudget(categoryId: string | null, limitMinor: number): Promise<Budget>;
  deleteBudget(id: string): Promise<void>;

  report(range: DateRange): Promise<ReportData>;

  listTemplates(): Promise<ExpenseTemplate[]>;
  saveTemplate(t: Omit<ExpenseTemplate, "id"> & { id?: string }): Promise<ExpenseTemplate>;
  deleteTemplate(id: string): Promise<void>;

  listRecurring(): Promise<RecurringRule[]>;
  saveRecurring(rule: Omit<RecurringRule, "id"> & { id?: string }): Promise<RecurringRule>;
  deleteRecurring(id: string): Promise<void>;
  /** Create drafts for anything due; returns how many were created. Runs at start-up too. */
  runRecurring(): Promise<number>;

  dashboardSummary(range: DateRange): Promise<DashboardSummary>;

  listExpenses(query: ExpenseQuery): Promise<ExpenseListResult>;
  createExpense(input: ExpenseInput): Promise<Expense>;
  updateExpense(id: string, patch: Partial<ExpenseInput>): Promise<Expense>;
  bulkUpdateExpenses(ids: string[], patch: Partial<Pick<Expense, "status" | "categoryId">>): Promise<Expense[]>;
  /** Soft delete; returns the removed rows so the caller can offer Undo. */
  deleteExpenses(ids: string[]): Promise<Expense[]>;
  restoreExpenses(ids: string[]): Promise<void>;

  receiptQueue(): Promise<{ id: string; fileName: string }[]>;
  getReceiptReview(id: string): Promise<ReceiptReview>;
  approveReceipt(id: string, data: ReceiptApproval): Promise<Expense>;
  saveReceiptDraft(id: string, data: ReceiptApproval): Promise<Expense>;
  /** Undo an approval or draft: removes the created expense and returns the receipt to the queue. */
  undoReceiptDecision(receiptId: string, expenseId: string): Promise<void>;
  rejectReceipt(id: string): Promise<void>;
  reprocessReceipt(id: string): Promise<ReceiptReview>;
}

export const api: Api = mockApi;

export function isApiError(e: unknown): e is ApiError {
  return typeof e === "object" && e !== null && "code" in e && "message" in e;
}
