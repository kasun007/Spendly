import { invoke } from "@tauri-apps/api/core";
import type { LedgerKind } from "./ledger";
import type { AppSettings, CurrencyCode } from "./types";

/**
 * Backup files (FR-64): everything the user has entered or changed on this desktop, as JSON.
 * Demo data isn't included (it's rebuilt on launch); paired phones aren't either (pair again).
 */
export interface BackupFile {
  app: "spendly";
  format: "backup";
  version: 1;
  createdAt: string;
  settings: AppSettings;
  nextNumber: number;
  records: Record<LedgerKind, { id: string }[]>;
}

const KINDS: LedgerKind[] = ["expense", "income", "category", "vendor", "budget", "recurring", "template"];
const CURRENCIES: CurrencyCode[] = ["LKR", "USD", "EUR", "GBP", "INR"];

export async function createBackup(settings: AppSettings): Promise<BackupFile> {
  const snap = await invoke<{ records: Record<string, { id: string }[]>; nextNumber: number }>("ledger_snapshot");
  const records = Object.fromEntries(KINDS.map((k) => [k, snap.records[k] ?? []])) as BackupFile["records"];
  return { app: "spendly", format: "backup", version: 1, createdAt: new Date().toISOString(), settings, nextNumber: snap.nextNumber, records };
}

export async function restoreBackup(b: BackupFile): Promise<number> {
  return invoke<number>("ledger_restore", { snapshot: { records: b.records, nextNumber: b.nextNumber } });
}

/** Validate a file's text before anything is replaced. */
export function parseBackup(text: string): { ok: true; backup: BackupFile } | { ok: false; error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return { ok: false, error: "This file isn't a Spendly backup (it isn't valid JSON)." };
  }
  const b = raw as Partial<BackupFile>;
  if (!b || typeof b !== "object" || b.app !== "spendly" || b.format !== "backup") return { ok: false, error: "This file isn't a Spendly backup." };
  if (b.version !== 1) return { ok: false, error: `This backup was made by a newer version of Spendly (format ${String(b.version)}).` };
  if (!b.records || typeof b.records !== "object") return { ok: false, error: "The backup has no records." };
  for (const kind of Object.keys(b.records)) {
    if (!(KINDS as string[]).includes(kind)) return { ok: false, error: `The backup contains unknown data ("${kind}").` };
    const rows = (b.records as Record<string, unknown>)[kind];
    if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== "object" || typeof (r as { id?: unknown }).id !== "string" || !(r as { id: string }).id))
      return { ok: false, error: `Some ${kind} records in the backup are damaged.` };
  }
  const s = b.settings as Partial<AppSettings> | undefined;
  const settings: AppSettings = {
    theme: s?.theme === "light" || s?.theme === "dark" ? s.theme : "system",
    currency: CURRENCIES.includes(s?.currency as CurrencyCode) ? (s!.currency as CurrencyCode) : "LKR",
    userName: typeof s?.userName === "string" ? s.userName.slice(0, 60) : "",
    vatRateBp: typeof s?.vatRateBp === "number" && Number.isInteger(s.vatRateBp) && s.vatRateBp >= 0 && s.vatRateBp <= 10_000 ? s.vatRateBp : null,
  };
  const records = Object.fromEntries(KINDS.map((k) => [k, (b.records as Record<string, { id: string }[]>)[k] ?? []])) as BackupFile["records"];
  const nextNumber = typeof b.nextNumber === "number" && Number.isSafeInteger(b.nextNumber) ? b.nextNumber : 0;
  return { ok: true, backup: { app: "spendly", format: "backup", version: 1, createdAt: String(b.createdAt ?? ""), settings, nextNumber, records } };
}

/** "12 expenses, 3 income entries, 2 budgets" */
export function describeBackup(b: BackupFile): string {
  const labels: Record<LedgerKind, [string, string]> = {
    expense: ["expense", "expenses"],
    income: ["income entry", "income entries"],
    category: ["category change", "category changes"],
    vendor: ["vendor change", "vendor changes"],
    budget: ["budget", "budgets"],
    recurring: ["recurring expense", "recurring expenses"],
    template: ["saved expense", "saved expenses"],
  };
  const parts = KINDS.map((k) => {
    const n = b.records[k].filter((r) => !("deleted" in r)).length;
    return n ? `${n} ${labels[k][n === 1 ? 0 : 1]}` : null;
  }).filter(Boolean);
  return parts.length ? parts.join(", ") : "no saved records";
}

export interface AutoBackups {
  folder: string;
  latest: string | null;
  count: number;
}

export const autoBackups = () => invoke<AutoBackups>("auto_backups");

/** Once a day (at start-up): save a backup into the data folder; the last 7 are kept. */
export async function runDailyBackup(settings: AppSettings, today: string): Promise<void> {
  const info = await autoBackups();
  if (info.latest === today) return;
  const b = await createBackup(settings);
  await invoke("save_auto_backup", { today, json: JSON.stringify(b) });
}
