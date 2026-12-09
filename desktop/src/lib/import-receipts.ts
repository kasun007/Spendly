import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import type { ReceiptSummary } from "@shared/src/mobile-api";
import { isTauri } from "./mobile";

/** Receipt files this app can read. */
export const ACCEPTED_RECEIPT = /\.(jpe?g|png|webp|pdf)$/i;
const MAX_BYTES = 15 * 1024 * 1024;

/**
 * Send receipt files to the desktop pipeline (enhance → text recognition → extraction); they
 * show up in the Receipt Scanner queue when read. Desktop app only.
 */
export async function importReceiptPaths(paths: string[]): Promise<void> {
  const ok = paths.filter((p) => ACCEPTED_RECEIPT.test(p));
  report(paths.length - ok.length, ok.length ? await invoke<({ Ok: ReceiptSummary } | { Err: string } | ReceiptSummary)[]>("import_receipt_paths", { paths: ok }) : []);
}

export async function importReceiptFiles(files: File[]): Promise<void> {
  if (!isTauri()) {
    toast("Receipt import works in the Spendly desktop app.", { description: "This browser preview only has the sample receipts." });
    return;
  }
  const ok = files.filter((f) => ACCEPTED_RECEIPT.test(f.name) || /^image\/(jpeg|png|webp)$|^application\/pdf$/.test(f.type));
  const tooBig = ok.filter((f) => f.size > MAX_BYTES);
  const results: unknown[] = [];
  for (const f of ok.filter((x) => x.size <= MAX_BYTES)) {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      let s = "";
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      results.push(await invoke<ReceiptSummary>("import_receipt_bytes", { name: f.name || "pasted-image.png", base64: btoa(s) }));
    } catch (e) {
      results.push({ Err: String(e) });
    }
  }
  if (tooBig.length) toast.warning(`${tooBig.length} file${tooBig.length === 1 ? " is" : "s are"} over 15 MB and ${tooBig.length === 1 ? "was" : "were"} skipped.`);
  report(files.length - ok.length, results);
}

function report(skipped: number, results: unknown[]) {
  const errors = results.filter((r): r is { Err: string } => typeof r === "object" && r !== null && "Err" in r);
  const done = results.length - errors.length;
  if (done) toast(`Reading ${done} receipt${done === 1 ? "" : "s"}…`, { description: "They appear in the review queue in a few seconds." });
  for (const e of errors.slice(0, 3)) toast.error("A receipt couldn't be imported.", { description: e.Err });
  if (skipped) toast.warning(`${skipped} file${skipped === 1 ? "" : "s"} skipped. Use JPG, PNG, WEBP or PDF.`);
}
