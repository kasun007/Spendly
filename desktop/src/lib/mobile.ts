import { invoke } from "@tauri-apps/api/core";
import type {
  MobileServerInfo,
  PairedDevice,
  PairingQr,
  Project,
  QuickExpense,
  QuickIncome,
  ReceiptSummary,
} from "@shared/src/mobile-api";

/**
 * Desktop-side access to the mobile companion server (Tauri commands in src-tauri/src/lib.rs).
 * Only available inside the desktop app; in a plain browser (`npm run dev`) these throw.
 */

export const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export type UploadHistoryItem = ReceiptSummary & { deviceName: string };
export type InboxReceipt = ReceiptSummary & { deviceName: string; ocrText: string | null };
export interface Inbox {
  receipts: InboxReceipt[];
  quickExpenses: QuickExpense[];
  incomeDrafts: QuickIncome[];
  /** Projects with expenses waiting for approval. */
  projects: Project[];
}

/** A phone project with every expense pushed into it (any status). */
export type ProjectDetail = Project & { deviceName: string; expenses: QuickExpense[] };

/** Projects are named by the phone, so key them by device too. */
export const projectKey = (deviceId: string, clientId: string) => `${deviceId}:${clientId}`;

export type MobileEvent =
  | { kind: "receipt"; receipt: ReceiptSummary }
  | { kind: "quick"; expense: QuickExpense }
  | { kind: "project"; project: Project }
  | { kind: "referenceChanged" }
  | { kind: "income"; income: QuickIncome }
  | { kind: "deviceRevoked"; deviceId: string }
  | { kind: "devicesChanged" }
  | { kind: "serverChanged" };

export const mobile = {
  info: () => invoke<MobileServerInfo>("mobile_info"),
  enable: () => invoke<MobileServerInfo>("mobile_enable"),
  disable: () => invoke<MobileServerInfo>("mobile_disable"),
  newPairing: () => invoke<PairingQr>("mobile_new_pairing"),
  devices: () => invoke<PairedDevice[]>("mobile_devices"),
  revoke: (deviceId: string) => invoke<boolean>("mobile_revoke", { deviceId }),
  uploads: (limit = 100) => invoke<UploadHistoryItem[]>("mobile_uploads", { limit }),
  inbox: () => invoke<Inbox>("mobile_inbox"),
  receiptsExtracted: (ids: string[]) => invoke<Record<string, NonNullable<InboxReceipt["extracted"]>>>("mobile_receipts_extracted", { ids }),
  receiptImages: (id: string) => invoke<{ original: string; enhanced: string | null }>("mobile_receipt_images", { id }),
  resolveReceipt: (id: string, approved: boolean, expenseNumber?: string) =>
    invoke<void>("mobile_resolve_receipt", { id, approved, expenseNumber }),
  reopenReceipt: (id: string) => invoke<void>("mobile_reopen_receipt", { id }),
  resolveQuick: (id: string, accepted: boolean, expenseNumber?: string) =>
    invoke<void>("mobile_resolve_quick", { id, accepted, expenseNumber }),
  projects: () => invoke<ProjectDetail[]>("mobile_projects"),
  resolveIncome: (id: string, accepted: boolean) => invoke<void>("mobile_resolve_income", { id, accepted }),
};

/** Inbox fetch that degrades to empty outside Tauri or on error, for merging into other lists. */
export async function inboxOrEmpty(): Promise<Inbox> {
  const empty: Inbox = { receipts: [], quickExpenses: [], incomeDrafts: [], projects: [] };
  if (!isTauri()) return empty;
  try {
    const inbox = await mobile.inbox();
    return { ...empty, ...inbox };
  } catch {
    return empty;
  }
}

export const MOBILE_RECEIPT_PREFIX = "mobile:";
export const MOBILE_QUICK_PREFIX = "mobile-quick:";
