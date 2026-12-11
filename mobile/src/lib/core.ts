/**
 * Pure logic for the mobile companion (no React Native imports), unit-tested with Vitest.
 */
import type { PairingPayload } from "../../../shared/src/mobile-api";

/* ---------- Pairing QR ---------- */

/** RFC 1918 private IPv4 (or loopback for simulators). Public hosts are refused. */
export function isPrivateIpv4(host: string): boolean {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const [a, b, c, d] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a === 127;
}

export type ParsedPairing = { ok: true; payload: PairingPayload } | { ok: false; error: string };

export function parsePairingPayload(data: string, now = Date.now()): ParsedPairing {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return { ok: false, error: "This isn't a Spendly pairing code." };
  }
  const p = raw as Partial<PairingPayload>;
  if (!p || p.app !== "spendly" || p.v !== 1) return { ok: false, error: "This isn't a Spendly pairing code." };
  if (typeof p.code !== "string" || p.code.length < 20 || p.code.length > 128) return { ok: false, error: "The pairing code is damaged. Show a new one on the desktop." };
  if (typeof p.port !== "number" || !Number.isInteger(p.port) || p.port < 1 || p.port > 65535) return { ok: false, error: "The pairing code has an invalid port." };
  if (!Array.isArray(p.hosts) || p.hosts.length === 0) return { ok: false, error: "The pairing code has no desktop address." };
  const hosts = p.hosts.filter((h): h is string => typeof h === "string" && isPrivateIpv4(h));
  if (hosts.length === 0) {
    return { ok: false, error: "This code points outside your local network. Spendly only connects to desktops on the same Wi-Fi." };
  }
  if (typeof p.expiresAt === "string" && Date.parse(p.expiresAt) < now) {
    return { ok: false, error: "This pairing code has expired. Show a new one on the desktop." };
  }
  return {
    ok: true,
    payload: {
      v: 1,
      app: "spendly",
      desktopId: String(p.desktopId ?? ""),
      name: String(p.name ?? "Spendly Desktop").slice(0, 80),
      hosts,
      port: p.port,
      code: p.code,
      expiresAt: String(p.expiresAt ?? ""),
    },
  };
}

/* ---------- Money (integer minor units, same rules as the desktop) ---------- */

const MINUS = "−";

export function formatAmount(minor: number): string {
  const negative = minor < 0;
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const body = `${whole}.${(abs % 100).toString().padStart(2, "0")}`;
  return negative ? `${MINUS}${body}` : body;
}

export const formatMoney = (minor: number, currency = "LKR") => `${currency} ${formatAmount(minor)}`;

export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/[A-Za-z\s,]/g, "");
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(s);
  if (!m) return null;
  const value = Number.parseInt(m[1], 10) * 100 + Number.parseInt((m[2] ?? "").padEnd(2, "0") || "0", 10);
  return Number.isSafeInteger(value) ? value : null;
}

/* ---------- Dates ---------- */

export const todayIso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** "2026-12-07" → "07/12/2026" */
export const formatDate = (iso: string) => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

/** "07/12/2026" → "2026-12-07", or null when invalid. */
export function parseDate(ddmmyyyy: string): string | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(ddmmyyyy.trim());
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) return null;
  return todayIso(date);
}

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/* ---------- Offline queue ---------- */

/** Retry schedule from docs/mobile-companion.md §6: 5 s, 15 s, 1 min, then every 5 min. */
export function backoffMs(attempts: number): number {
  const steps = [5_000, 15_000, 60_000];
  return attempts <= 0 ? 0 : (steps[attempts - 1] ?? 300_000);
}

export type UploadOutcome = "ack" | "retry" | "unauthorized" | "fail";

/** How to treat an HTTP result for a queued item. Network errors are passed as status 0. */
export function classifyResult(status: number): UploadOutcome {
  if (status === 200 || status === 201) return "ack";
  if (status === 401) return "unauthorized";
  if (status === 0 || status === 408 || status === 429 || status >= 500) return "retry";
  return "fail";
}

export type QueueState = "pending_sync" | "uploading" | "acknowledged" | "failed";

export interface QueuedReceipt {
  kind: "receipt";
  uploadId: string;
  fileUri: string | null; // null once deleted after acknowledgement
  width: number;
  height: number;
  note: string | null;
  capturedAt: string;
  state: QueueState;
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
  receiptId: string | null;
  /** clientId of the expense this photo belongs to; null for a receipt to review. */
  attachTo?: string | null;
}

export interface QueuedQuick {
  kind: "quick";
  uploadId: string; // = clientId
  body: {
    clientId: string;
    amountMinor: number;
    currency: string;
    date: string;
    vendor: string;
    categoryId: string;
    paymentMethod: "Cash" | "Card" | "Bank transfer" | "Cheque";
    note?: string;
    /** clientId of the phone project this expense belongs to. */
    projectId?: string | null;
  };
  capturedAt: string;
  state: QueueState;
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
  serverId: string | null;
}

/** Create or update a project on the desktop (idempotent by clientId). */
export interface QueuedProject {
  kind: "project";
  uploadId: string;
  body: { clientId: string; name: string; budgetMinor: number | null; note: string | null };
  capturedAt: string;
  state: QueueState;
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
}

/** Income recorded on the phone; becomes a draft on the desktop. */
export interface QueuedIncome {
  kind: "income";
  uploadId: string; // = clientId
  body: { clientId: string; amountMinor: number; currency: string; date: string; source: string; categoryId: string; note?: string };
  capturedAt: string;
  state: QueueState;
  attempts: number;
  nextAttemptAt: number;
  lastError: string | null;
}

export type QueueItem = QueuedReceipt | QueuedQuick | QueuedProject | QueuedIncome;

/** Only items that haven't started uploading can still be changed or removed. */
export const isEditable = (i: Pick<QueueItem, "state">) => i.state === "pending_sync" || i.state === "failed";

/** Items the processor should attempt now, oldest first. */
export function dueItems(items: QueueItem[], now = Date.now()): QueueItem[] {
  return items
    .filter((i) => i.state === "pending_sync" && i.nextAttemptAt <= now)
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

/** After an app restart, anything left "uploading" was interrupted: put it back in the queue. */
export function recoverInterrupted(items: QueueItem[]): QueueItem[] {
  return items.map((i) => (i.state === "uploading" ? { ...i, state: "pending_sync", nextAttemptAt: 0 } : i));
}

export function applyFailure(item: QueueItem, outcome: Exclude<UploadOutcome, "ack">, message: string, now = Date.now()): QueueItem {
  if (outcome === "fail") return { ...item, state: "failed", lastError: message };
  const attempts = item.attempts + 1;
  return { ...item, state: "pending_sync", attempts, nextAttemptAt: now + backoffMs(attempts), lastError: message };
}

/* ---------- Projects ---------- */

export interface LocalProject {
  clientId: string;
  name: string;
  budgetMinor: number | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  /** Last time it was sent to the desktop; null = never. */
  pushedAt: string | null;
}

/** An expense recorded in a project. It stays on the phone until the project is pushed. */
export interface ProjectExpense {
  clientId: string;
  projectId: string;
  amountMinor: number;
  currency: string;
  date: string;
  vendor: string;
  categoryId: string;
  paymentMethod: "Cash" | "Card" | "Bank transfer" | "Cheque";
  note?: string;
  createdAt: string;
  /** Handed to the upload queue by a push. */
  pushed: boolean;
  /** A receipt photo kept in the app's storage until the project is pushed. */
  photoUri?: string | null;
}

/** Where a project expense is on its way to becoming a desktop expense. */
export type ProjectExpenseStatus = "local" | "sending" | "failed" | "waiting" | "approved" | "discarded";

export function projectExpenseStatus(
  e: ProjectExpense,
  queued: Pick<QueueItem, "uploadId" | "state">[],
  desktop: { clientId: string; status: string }[],
): ProjectExpenseStatus {
  if (!e.pushed) return "local";
  const d = desktop.find((x) => x.clientId === e.clientId);
  if (d) return d.status === "accepted" ? "approved" : d.status === "discarded" ? "discarded" : "waiting";
  const q = queued.find((x) => x.uploadId === e.clientId);
  if (q?.state === "failed") return "failed";
  if (q?.state === "acknowledged") return "waiting";
  return "sending";
}

export interface ProjectTotals {
  totalMinor: number;
  count: number;
  /** Not pushed yet. */
  localCount: number;
  approvedMinor: number;
  /** Discarded on the desktop: not counted in the total. */
  discardedCount: number;
  /** Share of the budget used, 0..∞ (null without a budget). */
  budgetUsed: number | null;
}

export function projectTotals(project: Pick<LocalProject, "budgetMinor">, expenses: ProjectExpense[], statusOf: (e: ProjectExpense) => ProjectExpenseStatus): ProjectTotals {
  let totalMinor = 0;
  let approvedMinor = 0;
  let localCount = 0;
  let discardedCount = 0;
  for (const e of expenses) {
    const s = statusOf(e);
    if (s === "discarded") {
      discardedCount += 1;
      continue;
    }
    totalMinor += e.amountMinor;
    if (s === "approved") approvedMinor += e.amountMinor;
    if (s === "local") localCount += 1;
  }
  return {
    totalMinor,
    count: expenses.length - discardedCount,
    localCount,
    approvedMinor,
    discardedCount,
    budgetUsed: project.budgetMinor ? totalMinor / project.budgetMinor : null,
  };
}

/** Whether a push has something to send: new expenses, or project details changed since the last push. */
export const needsPush = (p: LocalProject, expenses: ProjectExpense[]) =>
  p.pushedAt === null || p.updatedAt > p.pushedAt || expenses.some((e) => !e.pushed);

/* ---------- Spending summary ---------- */

/** Percent change, or null when there's nothing to compare with. */
export function changePct(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** Short bar label for a summary bucket starting on `iso` ("Mon 8", "1 Dec", "Dec"). */
export function bucketLabel(iso: string, kind: "day" | "week" | "month"): string {
  const [y, m, d] = iso.split("-").map(Number);
  if (kind === "month") return MONTHS[m - 1];
  if (kind === "week") return `${d} ${MONTHS[m - 1]}`;
  return `${WEEKDAYS[new Date(y, m - 1, d).getDay()]} ${d}`;
}

/** Compact money for chart labels: "1.2K", "85K", "1.1M". */
export function compactMoney(minor: number): string {
  const v = minor / 100;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1)}M`;
  if (v >= 1_000) return `${(v / 1_000).toFixed(v >= 10_000 ? 0 : 1)}K`;
  return String(Math.round(v));
}

/** What to call an expense: its vendor, or (for rent, fees…) its note or category. */
export function payeeLabel(vendor: string | undefined, note?: string | null, categoryName?: string): string {
  return vendor?.trim() || note?.trim() || categoryName || "Expense";
}
