import type {
  AppSettings,
  Category,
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
  listVendors(): Promise<(Vendor & { receiptCount: number })[]>;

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
