import { invoke } from "@tauri-apps/api/core";

/**
 * Durable storage for what the user creates or changes on this desktop (Tauri commands in
 * src-tauri/src/ledger.rs). Interim until the M2 SQLite ledger; desktop app only.
 */
export type LedgerKind = "expense" | "income" | "category" | "vendor" | "budget" | "recurring" | "template";

export const ledger = {
  list: <T,>(kind: LedgerKind) => invoke<T[]>("ledger_list", { kind }),
  put: <T extends { id: string }>(kind: LedgerKind, records: T[]) => invoke<void>("ledger_put", { kind, records }),
  remove: (kind: LedgerKind, ids: string[]) => invoke<number>("ledger_delete", { kind, ids }),
  /** Reserve the next expense number; numbers are never reused. */
  nextNumber: (floor: number) => invoke<number>("ledger_next_number", { floor }),
};

/** Saved expenses are numbered from here so they never clash with the regenerated demo data. */
export const LEDGER_FIRST_NUMBER = 5001;

/** Marks a demo record the user deleted, so it stays deleted after the demo data is rebuilt. */
export interface Tombstone {
  id: string;
  deleted: true;
}

/** Overlay saved records (and deletions) on top of regenerated demo records, by id. */
export function mergeSaved<T extends { id: string }>(seed: T[], saved: (T | Tombstone)[]): T[] {
  const byId = new Map(saved.map((r) => [r.id, r]));
  const out: T[] = [];
  for (const s of seed) {
    const o = byId.get(s.id);
    if (!o) out.push(s);
    else if (!("deleted" in o)) out.push(o as T);
    byId.delete(s.id);
  }
  for (const r of byId.values()) if (!("deleted" in r)) out.push(r as T);
  return out;
}
