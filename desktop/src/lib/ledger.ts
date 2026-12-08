import { invoke } from "@tauri-apps/api/core";
import type { Expense } from "./types";

/**
 * Durable storage for expenses created or approved on this desktop (Tauri commands in
 * src-tauri/src/ledger.rs). Interim until the M2 SQLite ledger; desktop app only.
 */
export const ledger = {
  list: () => invoke<Expense[]>("ledger_list"),
  put: (expense: Expense) => invoke<void>("ledger_put", { expense }),
  remove: (ids: string[]) => invoke<number>("ledger_delete", { ids }),
  /** Reserve the next expense number; numbers are never reused. */
  nextNumber: (floor: number) => invoke<number>("ledger_next_number", { floor }),
};

/** Saved expenses are numbered from here so they never clash with the regenerated demo data. */
export const LEDGER_FIRST_NUMBER = 5001;
