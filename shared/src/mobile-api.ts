/**
 * Spendly mobile ↔ desktop API contract (v1). See docs/mobile-companion.md.
 *
 * Shared by the desktop UI (for its Mobile Devices page) and the Expo app.
 * The Rust server in desktop/src-tauri/src/mobile/ serialises the same shapes
 * (serde `rename_all = "camelCase"`); keep both sides in sync.
 *
 * Money is always integer minor units. Dates are ISO `YYYY-MM-DD`; timestamps are ISO-8601 UTC.
 */

export const API_PREFIX = "/api/v1";
export const DEFAULT_PORT = 47821;
export const UPLOAD_MAX_BYTES = 15 * 1024 * 1024;
export const PAIRING_TTL_SECONDS = 300;
export const ACCEPTED_UPLOAD_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type UploadMime = (typeof ACCEPTED_UPLOAD_TYPES)[number];

/* ---------- Pairing ---------- */

/** JSON encoded in the desktop's pairing QR code. */
export interface PairingPayload {
  v: 1;
  app: "spendly";
  desktopId: string;
  name: string;
  hosts: string[];
  port: number;
  code: string;
  expiresAt: string;
}

export type DevicePlatform = "ios" | "android" | "web" | "other";

export interface PairRequest {
  code: string;
  deviceId: string;
  deviceName: string;
  platform: DevicePlatform;
}

export interface PairResponse {
  token: string;
  deviceId: string;
  desktopId: string;
  desktopName: string;
}

/* ---------- Status ---------- */

export interface StatusResponse {
  desktopId: string;
  desktopName: string;
  appVersion: string;
  serverTime: string;
  ocrAvailable: boolean;
  device: { id: string; name: string };
  pendingReview: number;
}

/* ---------- Receipts ---------- */

export type ReceiptStage =
  | "received"
  | "enhancing"
  | "ocr"
  | "extracting"
  | "ready_for_review"
  | "approved"
  | "rejected"
  | "failed";

export const STAGE_ORDER: ReceiptStage[] = ["received", "enhancing", "ocr", "extracting", "ready_for_review"];

export interface ExtractedSummary {
  vendor: string | null;
  date: string | null;
  totalMinor: number | null;
  currency: string;
  confidence: number; // 0..1
  // Added in extractor v3; absent on receipts processed before that.
  receiptNumber?: string | null;
  /** "HH:mm" */
  time?: string | null;
  paymentMethod?: PaymentMethod | null;
  subtotalMinor?: number | null;
  discountMinor?: number | null;
  items?: ExtractedItem[];
  vatMinor?: number | null;
}

export interface ExtractedItem {
  name: string;
  /** Quantity × 1000, so weights like 0.372 kg stay integers. */
  qtyMilli: number;
  unitMinor: number;
  /** The line amount as printed. */
  totalMinor: number;
  /** Why this line needs a second look, when its numbers didn't add up. */
  flag?: string;
}

export interface ReceiptSummary {
  id: string;
  uploadId: string;
  deviceId: string;
  fileName: string;
  mime: UploadMime;
  sizeBytes: number;
  note: string | null;
  capturedAt: string | null;
  receivedAt: string;
  updatedAt: string;
  stage: ReceiptStage;
  stageDetail: string | null;
  ocrAvailable: boolean;
  extracted: ExtractedSummary | null;
  expenseNumber: string | null;
  /** clientId of the expense this photo is attached to (attached photos skip receipt review). */
  attachedTo?: string | null;
}

export interface UploadResponse {
  receipt: ReceiptSummary;
  /** True when this uploadId (or identical file) was already received; nothing was re-processed. */
  duplicate: boolean;
}

/* ---------- Quick expenses ---------- */

export type PaymentMethod = "Cash" | "Card" | "Bank transfer" | "Cheque";
export const PAYMENT_METHODS: PaymentMethod[] = ["Cash", "Card", "Bank transfer", "Cheque"];

export interface QuickExpenseRequest {
  clientId: string; // idempotency key, UUID created on the phone
  amountMinor: number;
  currency: string;
  date: string;
  vendor: string;
  categoryId: string;
  paymentMethod: PaymentMethod;
  note?: string;
  /** The phone's clientId of the project this expense belongs to. */
  projectId?: string | null;
}

export type QuickExpenseStatus = "draft" | "accepted" | "discarded";

export interface QuickExpense extends QuickExpenseRequest {
  id: string;
  deviceId: string;
  createdAt: string;
  status: QuickExpenseStatus;
  expenseNumber: string | null;
  /** Receipt id of an attached photo. */
  photoId?: string | null;
}

/* ---------- Income from the phone ---------- */

export interface QuickIncomeRequest {
  clientId: string;
  amountMinor: number;
  currency: string;
  date: string;
  source: string;
  categoryId: string;
  note?: string;
}

export interface QuickIncome extends QuickIncomeRequest {
  id: string;
  deviceId: string;
  createdAt: string;
  status: QuickExpenseStatus;
}

export interface QuickIncomeResponse {
  income: QuickIncome;
  duplicate: boolean;
}

/** GET /api/v1/budgets: this month's use of each budget set on the desktop. */
export interface BudgetUse {
  categoryId: string | null;
  name: string;
  limitMinor: number;
  spentMinor: number;
  status: "ok" | "near" | "over";
}

export interface QuickExpenseResponse {
  expense: QuickExpense;
  duplicate: boolean;
}

/* ---------- Projects ---------- */

/** POST /api/v1/projects: create or update (same clientId) a project. */
export interface ProjectRequest {
  clientId: string;
  name: string;
  budgetMinor?: number | null;
  note?: string | null;
}

export interface Project {
  id: string;
  deviceId: string;
  clientId: string;
  name: string;
  budgetMinor: number | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectResponse {
  project: Project;
  created: boolean;
}

/* ---------- Spending summary (GET /api/v1/summary) ---------- */

export interface CategoryTotal {
  categoryId: string;
  totalMinor: number;
}

export interface PeriodTotal {
  from: string;
  to: string;
  totalMinor: number;
  count: number;
  /** The same stretch of the previous period, for comparison. */
  previousMinor: number;
  /** Top 5. */
  categories: CategoryTotal[];
}

export interface SummaryPoint {
  /** First day of the bucket, YYYY-MM-DD. */
  start: string;
  totalMinor: number;
}

export interface SummaryResponse {
  asOf: string;
  currency: string;
  today: PeriodTotal;
  week: PeriodTotal;
  month: PeriodTotal;
  /** Oldest first: last 14 days, 8 weeks (from Monday) and 6 months. */
  days: SummaryPoint[];
  weeks: SummaryPoint[];
  months: SummaryPoint[];
  /** Saved expenses on the desktop the figures are based on. */
  expenseCount: number;
  /** Income and balance figures; missing from older desktop versions. */
  income?: IncomeSummary;
}

export interface IncomeSummary {
  monthMinor: number;
  previousMonthMinor: number;
  /** Same 6 months as `SummaryResponse.months`. */
  months: SummaryPoint[];
  /** All-time totals, for the overall balance. */
  totalMinor: number;
  expenseTotalMinor: number;
  categories: CategoryTotal[];
}

/* ---------- The desktop's data (GET /api/v1/desktop-data) ---------- */

export interface DesktopExpense {
  id: string;
  number: string | null;
  date: string;
  vendorName: string;
  amountMinor: number;
  currency: string;
  categoryId: string;
  status: string;
  projectName: string | null;
}

/** The desktop's current version of something this phone sent. */
export interface LinkedRecord {
  kind: "quick" | "receipt" | "income";
  sourceId: string;
  number: string | null;
  date: string;
  title: string;
  amountMinor: number;
  currency: string;
  categoryId: string;
  status: string;
}

export interface DesktopData {
  recent: DesktopExpense[];
  linked: LinkedRecord[];
  numbers: string[];
  /** Missing from older desktop versions. */
  recentIncome?: DesktopIncome[];
}

export interface DesktopIncome {
  id: string;
  date: string;
  source: string;
  amountMinor: number;
  currency: string;
  categoryId: string;
}

/* ---------- Reference data ---------- */

export interface Category {
  id: string;
  name: string;
  color: string;
  kind: "expense" | "income";
  /** Kept for old records; not offered for new ones. */
  archived?: boolean;
}

export interface Vendor {
  id: string;
  name: string;
  defaultCategoryId?: string;
}

/* ---------- WebSocket ---------- */

export type WsClientMessage = { type: "auth"; token: string } | { type: "ping" };

export type WsServerMessage =
  | { type: "hello"; desktopName: string; deviceId: string }
  | { type: "receipt.status"; receipt: ReceiptSummary }
  | { type: "quick.status"; expense: QuickExpense }
  | { type: "income.status"; income: QuickIncome }
  | { type: "device.revoked" }
  | { type: "reference.changed" }
  | { type: "data.changed" }
  | { type: "pong" };

/* ---------- Errors ---------- */

export type ApiErrorCode =
  | "unauthorized"
  | "invalid_pairing_code"
  | "rate_limited"
  | "bad_request"
  | "unsupported_media_type"
  | "payload_too_large"
  | "not_found"
  | "conflict"
  | "internal";

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string };
}

/* ---------- Desktop-side (Tauri commands for the Mobile Devices page) ---------- */

export interface MobileServerInfo {
  running: boolean;
  port: number | null;
  addresses: string[];
  mdns: boolean;
  ocrAvailable: boolean;
  desktopId: string;
  desktopName: string;
  error: string | null;
}

export interface PairingQr {
  payload: PairingPayload;
  svg: string;
}

export interface PairedDevice {
  id: string;
  name: string;
  platform: DevicePlatform;
  pairedAt: string;
  lastSeenAt: string | null;
  lastSyncAt: string | null;
  uploadCount: number;
  connected: boolean;
}

/** GET /api/v1/templates: saved expenses set up on the desktop (e.g. Rent) for one-tap entry. */
export interface ExpenseTemplate {
  id: string;
  name: string;
  /** Empty when there's no vendor. */
  vendorName: string;
  description: string;
  categoryId: string;
  paymentMethod: string;
  amountMinor: number;
  currency: string;
  note?: string;
}
