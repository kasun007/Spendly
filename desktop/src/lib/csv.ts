import { formatDate } from "./dates";
import { toInputString } from "./money";
import type { Category, Expense, Income } from "./types";

/** Quote a CSV cell and neutralise spreadsheet formulas (= + - @ tab CR). */
export function csvCell(value: string | number | undefined | null): string {
  let s = value === undefined || value === null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r']/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function expensesToCsv(rows: Expense[], categories: Map<string, Category>): string {
  const header = ["Number", "Date", "Vendor", "Description", "Category", "Payment", "Status", "Amount", "Currency", "VAT", "Note", "Original amount", "Original currency", "Rate", "Project"];
  const lines = rows.map((e) =>
    [
      e.number,
      formatDate(e.date),
      e.vendorName,
      e.description,
      categories.get(e.categoryId)?.name ?? "",
      e.paymentMethod,
      e.status,
      toInputString(e.amountMinor),
      e.currency,
      e.vatMinor ? toInputString(e.vatMinor) : "",
      e.note ?? "",
      e.originalAmountMinor != null ? toInputString(e.originalAmountMinor) : "",
      e.originalCurrency ?? "",
      e.fxRate ?? "",
      e.projectName ?? "",
    ]
      .map(csvCell)
      .join(","),
  );
  return [header.join(","), ...lines].join("\r\n");
}

export function downloadText(filename: string, text: string, mime = "text/csv;charset=utf-8") {
  const blob = new Blob(["﻿", text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function incomeToCsv(rows: Income[], categories: Map<string, Category>): string {
  const header = ["Date", "From", "Category", "Amount", "Currency", "Note"];
  const lines = rows.map((i) =>
    [formatDate(i.date), i.source, categories.get(i.categoryId)?.name ?? "", toInputString(i.amountMinor), i.currency, i.note ?? ""].map(csvCell).join(","),
  );
  return [header.join(","), ...lines].join("\r\n");
}

/** A simple two-or-more column summary table ("Category,Amount,…"). */
export function tableToCsv(header: string[], rows: (string | number)[][]): string {
  return [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n");
}
