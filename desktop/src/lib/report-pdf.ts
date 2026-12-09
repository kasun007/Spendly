import { jsPDF } from "jspdf";
import { formatDate, formatMonth } from "./dates";
import { changePct, formatAmount } from "./money";
import type { Category, ReportData } from "./types";

/**
 * A printable one-to-few page PDF summary of a report (FR-52). Built with jsPDF's standard
 * Helvetica so it works offline; text outside Latin-1 (e.g. Sinhala names) is replaced with "?".
 */
export function reportToPdf(r: ReportData, categories: Map<string, Category>, title: string): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 48;
  let y = M;

  const safe = (s: string) => s.replace(/−/g, "-").replace(/[^\x20-\xFF–—•]/g, "?");
  const money = (minor: number) => `LKR ${safe(formatAmount(minor))}`;
  const ink = (gray: number) => doc.setTextColor(gray, gray, gray);

  const ensure = (needed: number) => {
    if (y + needed > H - M) {
      doc.addPage();
      y = M;
    }
  };

  const heading = (text: string) => {
    ensure(40);
    y += 14;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    ink(20);
    doc.text(safe(text), M, y);
    y += 8;
    doc.setDrawColor(225);
    doc.setLineWidth(0.5);
    doc.line(M, y, W - M, y);
    y += 14;
  };

  /** Columns: [label, width, align]. The first column takes the remaining width. */
  const table = (cols: { label: string; width: number; align?: "right" }[], rows: string[][]) => {
    const xs: number[] = [];
    let x = W - M;
    for (let i = cols.length - 1; i >= 1; i--) {
      xs[i] = x;
      x -= cols[i].width;
    }
    xs[0] = M;
    const head = () => {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.5);
      ink(110);
      cols.forEach((c, i) => doc.text(c.label, xs[i], y, { align: i === 0 ? "left" : "right" }));
      y += 13;
    };
    head();
    doc.setFontSize(9.5);
    for (const row of rows) {
      if (y + 14 > H - M) {
        doc.addPage();
        y = M;
        head();
        doc.setFontSize(9.5);
      }
      ink(30);
      row.forEach((cell, i) => {
        const text = i === 0 ? doc.splitTextToSize(safe(cell), xs[1] - M - 12)[0] : safe(cell);
        doc.text(text, xs[i], y, { align: i === 0 ? "left" : "right" });
      });
      y += 14;
    }
  };

  // Title block
  doc.setFont("helvetica", "bold");
  doc.setFontSize(18);
  ink(15);
  doc.text("Spendly report", M, y + 6);
  y += 26;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  ink(90);
  doc.text(safe(`${title} · ${formatDate(r.range.from)} – ${formatDate(r.range.to)} · generated ${formatDate(new Date())}`), M, y);
  y += 22;

  // Totals
  const net = r.totals.incomeMinor - r.totals.expenseMinor;
  const tiles: [string, string, string][] = [
    ["Expenses", money(r.totals.expenseMinor), pctText(r.totals.expenseMinor, r.totals.previousExpenseMinor, r.previousLabel)],
    ["Income", money(r.totals.incomeMinor), pctText(r.totals.incomeMinor, r.totals.previousIncomeMinor, r.previousLabel)],
    ["Net", money(net), `${r.totals.expenseCount} expenses`],
  ];
  const tileW = (W - 2 * M - 2 * 12) / 3;
  tiles.forEach(([label, value, sub], i) => {
    const x = M + i * (tileW + 12);
    doc.setDrawColor(225);
    doc.roundedRect(x, y, tileW, 58, 6, 6);
    doc.setFontSize(8.5);
    ink(110);
    doc.text(label, x + 10, y + 16);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    ink(15);
    doc.text(value, x + 10, y + 34);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    ink(110);
    doc.text(safe(sub), x + 10, y + 49);
  });
  y += 70;

  if (r.monthly.length > 1) {
    heading("By month");
    table(
      [
        { label: "Month", width: 0 },
        { label: "Expenses", width: 110 },
        { label: "Income", width: 110 },
        { label: "Net", width: 110 },
      ],
      r.monthly.map((m) => [formatMonth(m.month), money(m.expenseMinor), money(m.incomeMinor), money(m.incomeMinor - m.expenseMinor)]),
    );
  }

  if (r.byCategory.length) {
    heading("Spending by category");
    const total = r.totals.expenseMinor || 1;
    table(
      [
        { label: "Category", width: 0 },
        { label: "Share", width: 60 },
        { label: "Amount", width: 110 },
        { label: r.previousLabel.replace(/^vs /, "Change vs "), width: 120 },
      ],
      r.byCategory.map((c) => {
        const p = changePct(c.totalMinor, c.previousMinor);
        return [
          categories.get(c.categoryId)?.name ?? "Unknown",
          `${((c.totalMinor / total) * 100).toFixed(1)}%`,
          money(c.totalMinor),
          p === null ? "new" : `${p > 0 ? "+" : ""}${p.toFixed(1)}%`,
        ];
      }),
    );
  }

  if (r.byVendor.length) {
    heading(`Top vendors${r.byVendor.length > 15 ? " (15 of " + r.byVendor.length + ")" : ""}`);
    table(
      [
        { label: "Vendor", width: 0 },
        { label: "Expenses", width: 70 },
        { label: "Last", width: 80 },
        { label: "Amount", width: 110 },
      ],
      r.byVendor.slice(0, 15).map((v) => [v.name, String(v.count), formatDate(v.lastDate), money(v.totalMinor)]),
    );
  }

  if (r.byPayment.length) {
    heading("Payment methods");
    table(
      [
        { label: "Method", width: 0 },
        { label: "Expenses", width: 70 },
        { label: "Amount", width: 110 },
      ],
      r.byPayment.map((p) => [p.method, String(p.count), money(p.totalMinor)]),
    );
  }

  if (r.incomeByCategory.length) {
    heading("Income by category");
    table(
      [
        { label: "Category", width: 0 },
        { label: "Entries", width: 70 },
        { label: "Amount", width: 110 },
      ],
      r.incomeByCategory.map((c) => [categories.get(c.categoryId)?.name ?? "Unknown", String(c.count), money(c.totalMinor)]),
    );
  }

  if (r.totals.vatMinor > 0) {
    heading("VAT paid by quarter");
    table(
      [
        { label: "Quarter", width: 0 },
        { label: "Expenses", width: 60 },
        { label: "Incl. VAT", width: 110 },
        { label: "VAT", width: 100 },
      ],
      r.vatByQuarter.map((q) => [q.quarter.replace("-", " "), String(q.count), money(q.grossMinor), money(q.vatMinor)]),
    );
  }

  // Page numbers
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    ink(140);
    doc.text(`Spendly · page ${i} of ${pages}`, W - M, H - 24, { align: "right" });
  }

  return new Uint8Array(doc.output("arraybuffer"));
}

function pctText(cur: number, prev: number, label: string): string {
  const p = changePct(cur, prev);
  if (p === null) return `No data ${label.replace(/^vs /, "for ")}`;
  return `${p > 0 ? "+" : ""}${p.toFixed(1)}% ${label}`;
}
