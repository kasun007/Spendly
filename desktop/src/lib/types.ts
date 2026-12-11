/**
 * Shared domain types. These mirror the Tauri command DTOs in docs/design.md §4.
 * All money values are integer minor units (cents). Dates are ISO `YYYY-MM-DD`.
 */

export type Minor = number;
export type ISODate = string;
export type CurrencyCode = "LKR" | "USD" | "EUR" | "GBP" | "INR";

export type CategoryKind = "expense" | "income";

export interface Category {
  id: string;
  name: string;
  color: string;
  kind: CategoryKind;
  archived?: boolean;
}

export interface Vendor {
  id: string;
  name: string;
  defaultCategoryId?: string;
}

export type PaymentMethod = "Cash" | "Card" | "Bank transfer" | "Cheque";
export const PAYMENT_METHODS: PaymentMethod[] = ["Cash", "Card", "Bank transfer", "Cheque"];

export type ExpenseStatus = "paid" | "unpaid" | "draft";

export interface Expense {
  id: string;
  number: string; // EXP-1203
  date: ISODate;
  vendorId: string;
  vendorName: string;
  description: string;
  categoryId: string;
  paymentMethod: PaymentMethod;
  status: ExpenseStatus;
  amountMinor: Minor;
  currency: CurrencyCode;
  vatMinor?: Minor;
  note?: string;
  receiptId?: string;
  recurring: boolean;
  needsReview: boolean;
  /** Paid in another currency: amountMinor is the converted amount in `currency`. */
  originalAmountMinor?: Minor;
  originalCurrency?: CurrencyCode;
  /** Base units per 1 original unit, as typed ("302.75"). */
  fxRate?: string;
  /** What a paired phone sent that became this record, so the phone can follow later edits. */
  origin?: RecordOrigin;
  /** Line items, e.g. from an approved receipt. */
  items?: ExpenseItem[];
  /** Set for expenses that came from a phone project (see lib/mobile.ts projectKey). */
  projectId?: string;
  projectName?: string;
}

export interface ExpenseItem {
  name: string;
  qtyMilli: number; // quantity × 1000
  unitMinor: Minor;
  totalMinor: Minor;
}

/** Links a desktop record back to the phone item it came from. */
export interface RecordOrigin {
  deviceId: string;
  kind: "quick" | "receipt" | "income";
  /** The phone item's server id (quick expense, receipt or income draft). */
  id: string;
}

export interface Income {
  id: string;
  origin?: RecordOrigin;
  date: ISODate;
  source: string;
  categoryId: string;
  amountMinor: Minor;
  currency: CurrencyCode;
  note?: string;
}

export interface Budget {
  id: string;
  categoryId: string | null; // null = overall
  limitMinor: Minor;
}

/* ---------- Date ranges ---------- */

export type RangePreset = "today" | "week" | "month" | "lastMonth" | "year" | "custom";

export interface DateRange {
  preset: RangePreset;
  from: ISODate;
  to: ISODate; // inclusive
}

/* ---------- Dashboard ---------- */

export interface Kpi {
  valueMinor: Minor;
  previousMinor: Minor;
}

export interface MonthlyPoint {
  month: string; // YYYY-MM
  totalMinor: Minor;
}

export interface BudgetUsage {
  budgetId: string;
  categoryId: string | null;
  name: string;
  limitMinor: Minor;
  spentMinor: Minor;
}

export interface CategoryTotal {
  categoryId: string;
  totalMinor: Minor;
}

export type Transaction =
  | ({ kind: "expense" } & Expense)
  | ({ kind: "income" } & Income);

export interface DashboardSummary {
  range: DateRange;
  previousLabel: string;
  expenses: Kpi;
  income: Kpi;
  outstanding: Kpi;
  monthly: MonthlyPoint[];
  budgets: BudgetUsage[];
  topCategories: CategoryTotal[];
  recent: Transaction[];
  receiptsWaiting: number;
}

/* ---------- Recurring expenses ---------- */

export type Frequency = "weekly" | "monthly";

/** Creates a draft expense each time it falls due (FR-07). */
export interface RecurringRule {
  id: string;
  vendorName: string;
  description: string;
  categoryId: string;
  paymentMethod: PaymentMethod;
  amountMinor: Minor;
  currency: CurrencyCode;
  frequency: Frequency;
  /** Next date a draft will be created. */
  nextDate: ISODate;
  active: boolean;
}

/** A saved expense (e.g. Rent) that can be added again in one click, on the desktop or the phone. */
export interface ExpenseTemplate {
  id: string;
  /** Shown on the button, e.g. "Rent". */
  name: string;
  /** Empty when there's no vendor. */
  vendorName: string;
  description: string;
  categoryId: string;
  paymentMethod: PaymentMethod;
  amountMinor: Minor;
  currency: CurrencyCode;
  note?: string;
}

/* ---------- Income ---------- */

export interface IncomeQuery {
  from?: ISODate;
  to?: ISODate;
  /** How the range was chosen; decides the comparison period (e.g. this year to date vs last year). */
  preset?: RangePreset;
  search?: string;
  categoryIds?: string[];
}

export interface IncomeListResult {
  rows: Income[];
  sumMinor: Minor;
  /** Same-length period just before `from`, for comparison (null without a date range). */
  previousMinor: Minor | null;
}

export type IncomeInput = Omit<Income, "id">;

/* ---------- Categories & vendors ---------- */

export interface CategoryInput {
  name: string;
  kind: CategoryKind;
  color: string;
}

export interface CategoryStat {
  categoryId: string;
  /** Expenses (or income entries) using it, all time. */
  count: number;
  thisMonthMinor: Minor;
  lastDate: ISODate | null;
}

export interface VendorStat extends Vendor {
  expenseCount: number;
  receiptCount: number;
  totalMinor: Minor;
  /** Spend within the requested range. */
  rangeMinor: Minor;
  unpaidMinor: Minor;
  lastDate: ISODate | null;
  /** Category used most often with this vendor. */
  topCategoryId: string | null;
}

/* ---------- Budgets ---------- */

/** ok below 90% of the limit, near from 90% to 100%, over above 100% (FR-40). */
export type BudgetStatus = "ok" | "near" | "over";

export interface BudgetRow extends BudgetUsage {
  status: BudgetStatus;
  remainingMinor: Minor;
  /** End-of-month estimate at the current pace (current month only). */
  projectedMinor: Minor | null;
  /** Average monthly spend over the 3 months before this one, to help set limits. */
  avg3Minor: Minor;
}

export interface BudgetMonth {
  month: string; // YYYY-MM
  isCurrent: boolean;
  daysElapsed: number;
  daysInMonth: number;
  overall: BudgetRow | null;
  categories: BudgetRow[];
  /** Expense categories with spending this month but no budget. */
  unbudgeted: { categoryId: string; spentMinor: Minor; avg3Minor: Minor }[];
}

/* ---------- Reports ---------- */

export interface ReportData {
  range: DateRange;
  previousLabel: string;
  totals: {
    expenseMinor: Minor;
    incomeMinor: Minor;
    expenseCount: number;
    previousExpenseMinor: Minor;
    previousIncomeMinor: Minor;
    vatMinor: Minor;
  };
  monthly: { month: string; expenseMinor: Minor; incomeMinor: Minor }[];
  /** `trend` is the category's spend per month, aligned with `monthly`. */
  byCategory: { categoryId: string; totalMinor: Minor; count: number; previousMinor: Minor; trend: Minor[] }[];
  incomeByCategory: { categoryId: string; totalMinor: Minor; count: number }[];
  byVendor: { vendorId: string; name: string; totalMinor: Minor; count: number; lastDate: ISODate }[];
  byPayment: { method: PaymentMethod; totalMinor: Minor; count: number }[];
  /** Items bought at least twice in the range, with their unit price each time. */
  itemPrices: ItemPriceSeries[];
  /** VAT paid per calendar quarter in the range ("2026-Q4"), for tax returns. */
  vatByQuarter: { quarter: string; vatMinor: Minor; grossMinor: Minor; count: number }[];
  /** The expenses and income in range, for CSV export. */
  expenses: Expense[];
  income: Income[];
}

/* ---------- Item prices ---------- */

/** One item's unit price each time it was bought, for the price-over-time chart. */
export interface ItemPriceSeries {
  key: string; // normalised name
  name: string;
  points: { date: ISODate; unitMinor: Minor; qtyMilli: number; vendorName: string; expenseNumber: string }[];
  firstMinor: Minor;
  lastMinor: Minor;
  minMinor: Minor;
  maxMinor: Minor;
  /** Percent change from the first to the latest price, or null with one purchase. */
  changePct: number | null;
}

/* ---------- Expenses list ---------- */

export type ExpenseView = "all" | "unpaid" | "recurring" | "drafts" | "review";

export interface ExpenseFilters {
  search?: string;
  from?: ISODate;
  to?: ISODate;
  categoryIds?: string[];
  paymentMethods?: PaymentMethod[];
  vendorIds?: string[];
  statuses?: ExpenseStatus[];
  minMinor?: Minor;
  maxMinor?: Minor;
}

export interface ExpenseQuery {
  view: ExpenseView;
  filters: ExpenseFilters;
}

export interface ExpenseListResult {
  rows: Expense[];
  total: number;
  sumMinor: Minor;
  unpaidMinor: Minor;
  viewCounts: Record<ExpenseView, number>;
}

export type ExpenseInput = Omit<Expense, "id" | "number" | "vendorName" | "needsReview" | "recurring"> & {
  vendorName: string;
  recurring?: boolean;
};

/* ---------- Receipt review ---------- */

export type Confidence = "high" | "medium" | "low" | "none";

/** Bounding box in receipt image pixel coordinates. */
export interface BBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExtractedField<T = string> {
  value: T | null;
  score: number; // 0..1, 0 when not found
  bbox?: BBox;
  hint?: string;
  aiSuggested?: boolean;
}

export interface ReceiptItem {
  id: string;
  name: string;
  qtyMilli: number; // quantity × 1000
  unitMinor: Minor;
  totalMinor: Minor;
  bbox?: BBox;
  ocrFlag?: string;
}

export type PipelineStep = "upload" | "enhance" | "ocr" | "ai" | "review";

export interface ReceiptReview {
  id: string;
  fileName: string;
  image: { width: number; height: number; original: string; enhanced: string; pages: number };
  steps: { step: PipelineStep; ms?: number }[];
  engine: string;
  overallScore: number;
  queue: { index: number; total: number; prevId?: string; nextId?: string };
  duplicateOf?: { expenseNumber: string; expenseId: string };
  fields: {
    vendor: ExtractedField;
    receiptNumber: ExtractedField;
    date: ExtractedField; // ISO
    time: ExtractedField;
    category: ExtractedField; // category id
    paymentMethod: ExtractedField<PaymentMethod>;
    currency: ExtractedField<CurrencyCode>;
    vat: ExtractedField<Minor>;
  };
  vendorMatch?: { vendorId: string; receiptCount: number };
  items: ReceiptItem[];
  subtotal: ExtractedField<Minor>;
  discount: ExtractedField<Minor>;
  total: ExtractedField<Minor>;
}

export interface ReceiptApproval {
  vendor: string;
  receiptNumber: string;
  date: ISODate;
  time: string;
  categoryId: string;
  paymentMethod: PaymentMethod;
  currency: CurrencyCode;
  vatMinor: Minor;
  discountMinor: Minor;
  totalMinor: Minor;
  items: ReceiptItem[];
}

/* ---------- Settings ---------- */

export type ThemePreference = "light" | "dark" | "system";

export interface AppSettings {
  theme: ThemePreference;
  currency: CurrencyCode;
  userName: string;
  vatRateBp: number | null; // basis points, e.g. 1800 = 18%
}

/* ---------- Errors ---------- */

export interface ApiError {
  code: "NOT_FOUND" | "VALIDATION" | "CONFLICT" | "OCR_FAILED" | "IO" | "AI_UNAVAILABLE" | "INTERNAL";
  message: string;
  hint?: string;
}
