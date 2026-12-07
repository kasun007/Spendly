import { invoke } from "@tauri-apps/api/core";
import type {
  MobileServerInfo,
  PairedDevice,
  PairingQr,
  QuickExpense,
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
}

export type MobileEvent =
  | { kind: "receipt"; receipt: ReceiptSummary }
  | { kind: "quick"; expense: QuickExpense }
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
  receiptImages: (id: string) => invoke<{ original: string; enhanced: string | null }>("mobile_receipt_images", { id }),
  resolveReceipt: (id: string, approved: boolean, expenseNumber?: string) =>
    invoke<void>("mobile_resolve_receipt", { id, approved, expenseNumber }),
  reopenReceipt: (id: string) => invoke<void>("mobile_reopen_receipt", { id }),
  resolveQuick: (id: string, accepted: boolean, expenseNumber?: string) =>
    invoke<void>("mobile_resolve_quick", { id, accepted, expenseNumber }),
};

/** Inbox fetch that degrades to empty outside Tauri or on error, for merging into other lists. */
export async function inboxOrEmpty(): Promise<Inbox> {
  if (!isTauri()) return { receipts: [], quickExpenses: [] };
  try {
    return await mobile.inbox();
  } catch {
    return { receipts: [], quickExpenses: [] };
  }
}

export const MOBILE_RECEIPT_PREFIX = "mobile:";
export const MOBILE_QUICK_PREFIX = "mobile-quick:";
