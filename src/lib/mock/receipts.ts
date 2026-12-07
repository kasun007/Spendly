import { addDays } from "date-fns";
import { formatDate, toISO } from "../dates";
import { formatAmount } from "../money";
import type { BBox, ReceiptItem, ReceiptReview } from "../types";

/**
 * Sample receipts rendered as SVG. Text uses a monospace font with a known
 * advance width (0.6em), so the "OCR" bounding boxes line up with the drawn text
 * the same way Tesseract word boxes will in M3.
 */

const W = 420;
const PAD = 24;
const CHAR = 0.6; // em advance for Courier New

type Line =
  | { kind: "center"; text: string; size?: number; bold?: boolean; key?: string }
  | { kind: "left"; text: string; size?: number; key?: string }
  | { kind: "split"; left: string; right: string; size?: number; bold?: boolean; keyLeft?: string; keyRight?: string }
  | { kind: "item"; id: string; name: string; qty: string; total: string }
  | { kind: "rule" }
  | { kind: "gap" };

interface Rendered {
  width: number;
  height: number;
  original: string;
  enhanced: string;
  boxes: Record<string, BBox>;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const textW = (s: string, size: number) => s.length * size * CHAR;

function render(lines: Line[]): Rendered {
  const boxes: Record<string, BBox> = {};
  const out: string[] = [];
  let y = 40;
  const box = (key: string | undefined, x: number, w: number, size: number, baseline: number) => {
    if (key) boxes[key] = { x: x - 3, y: baseline - size - 1, w: w + 6, h: size + 7 };
  };
  const txt = (s: string, x: number, baseline: number, size: number, anchor: "start" | "middle" | "end" = "start", bold = false) =>
    out.push(`<text x="${x}" y="${baseline}" font-size="${size}" text-anchor="${anchor}"${bold ? ' font-weight="700"' : ""}>${esc(s)}</text>`);

  for (const line of lines) {
    switch (line.kind) {
      case "gap":
        y += 10;
        break;
      case "rule":
        out.push(`<line x1="${PAD}" x2="${W - PAD}" y1="${y - 4}" y2="${y - 4}" stroke-dasharray="4 4" stroke="currentColor" stroke-width="1"/>`);
        y += 14;
        break;
      case "center": {
        const size = line.size ?? 13;
        y += size + 8;
        txt(line.text, W / 2, y, size, "middle", line.bold);
        const w = textW(line.text, size);
        box(line.key, W / 2 - w / 2, w, size, y);
        break;
      }
      case "left": {
        const size = line.size ?? 13;
        y += size + 8;
        txt(line.text, PAD, y, size);
        box(line.key, PAD, textW(line.text, size), size, y);
        break;
      }
      case "split": {
        const size = line.size ?? 13;
        y += size + 8;
        txt(line.left, PAD, y, size, "start", line.bold);
        txt(line.right, W - PAD, y, size, "end", line.bold);
        box(line.keyLeft, PAD, textW(line.left, size), size, y);
        const rw = textW(line.right, size);
        box(line.keyRight, W - PAD - rw, rw, size, y);
        break;
      }
      case "item": {
        const size = 13;
        y += size + 8;
        txt(line.name, PAD, y, size);
        txt(line.qty, 290, y, size, "end");
        txt(line.total, W - PAD, y, size, "end");
        boxes[line.id] = { x: PAD - 3, y: y - size - 1, w: W - 2 * PAD + 6, h: size + 7 };
        break;
      }
    }
  }
  const height = y + 40;
  const body = out.join("");
  const svg = (bg: string, fg: string, extra: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${height}" viewBox="0 0 ${W} ${height}">` +
    `<defs><filter id="soft"><feGaussianBlur stdDeviation="0.35"/></filter></defs>` +
    `<rect width="100%" height="100%" fill="${bg}"/>` +
    `<g font-family="'Courier New', Courier, monospace" fill="${fg}" color="${fg}" ${extra}>${body}</g></svg>`;
  const toUrl = (s: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
  return {
    width: W,
    height,
    original: toUrl(svg("#ECE5D6", "#4A4740", 'filter="url(#soft)" opacity="0.88"')),
    enhanced: toUrl(svg("#FFFFFF", "#111111", "")),
    boxes,
  };
}

interface ItemSpec {
  name: string;
  qtyMilli: number;
  unitMinor: number;
  ocrFlag?: string;
  unitLabel?: string;
}

function items(prefix: string, specs: ItemSpec[]): { lines: Line[]; items: ReceiptItem[] } {
  const list: ReceiptItem[] = specs.map((s, i) => ({
    id: `${prefix}-item-${i}`,
    name: s.name,
    qtyMilli: s.qtyMilli,
    unitMinor: s.unitMinor,
    totalMinor: Math.floor((s.qtyMilli * s.unitMinor + 500) / 1000),
    ocrFlag: s.ocrFlag,
  }));
  const qtyText = (s: ItemSpec) =>
    `${s.qtyMilli % 1000 === 0 ? s.qtyMilli / 1000 : (s.qtyMilli / 1000).toFixed(3)}${s.unitLabel ?? ""} x ${formatAmount(s.unitMinor)}`;
  const lines: Line[] = specs.map((s, i) => ({
    kind: "item",
    id: list[i].id,
    name: s.ocrFlag ? s.ocrFlag.match(/"(.+)"/)?.[1] ?? s.name : s.name.toUpperCase(),
    qty: qtyText(s),
    total: formatAmount(list[i].totalMinor),
  }));
  return { lines, items: list };
}

export function buildReceipts(now = new Date()): ReceiptReview[] {
  /* ---------- 1. Grocery receipt: duplicate, low-confidence payment, VAT missing ---------- */
  const d1 = addDays(now, -2);
  const g = items("r1", [
    { name: "Basmati Rice 5kg", qtyMilli: 1000, unitMinor: 245000 },
    { name: "Coconut", qtyMilli: 4000, unitMinor: 12000, ocrFlag: 'OCR read "COCON.T"' },
    { name: "Fresh Milk 1L", qtyMilli: 2000, unitMinor: 52000 },
    { name: "Red Dhal 1kg", qtyMilli: 1000, unitMinor: 39500 },
    { name: "Eggs (10)", qtyMilli: 1000, unitMinor: 65000 },
    { name: "Chicken 1kg", qtyMilli: 1000, unitMinor: 138000 },
  ]);
  const r1 = render([
    { kind: "center", text: "COLOMBO FRESH GROCERS", size: 17, bold: true, key: "vendor" },
    { kind: "center", text: "No. 214, Galle Road, Colombo 03", size: 11 },
    { kind: "center", text: "Tel: 011 255 4821", size: 11 },
    { kind: "gap" },
    { kind: "rule" },
    { kind: "left", text: "Receipt No: 0045821", key: "receiptNumber" },
    { kind: "split", left: `Date: ${formatDate(d1)}`, right: "Time: 18:42", keyLeft: "date", keyRight: "time" },
    { kind: "left", text: "Cashier: Nimal" },
    { kind: "gap" },
    { kind: "rule" },
    ...g.lines,
    { kind: "gap" },
    { kind: "rule" },
    { kind: "split", left: "SUB TOTAL", right: "6,395.00", keyRight: "subtotal" },
    { kind: "split", left: "DISCOUNT", right: "-200.00", keyRight: "discount" },
    { kind: "split", left: "TOTAL", right: "6,195.00", size: 16, bold: true, keyRight: "total" },
    { kind: "split", left: "VISA ****4821", right: "6,195.00", keyLeft: "paymentMethod" },
    { kind: "gap" },
    { kind: "rule" },
    { kind: "center", text: "Thank you! Come again", size: 12 },
    { kind: "center", text: "ස්තූතියි", size: 12 },
  ]);
  g.items.forEach((it) => (it.bbox = r1.boxes[it.id]));

  /* ---------- 2. Fuel receipt: clean, high confidence ---------- */
  const d2 = addDays(now, -1);
  const f = items("r2", [{ name: "Petrol 92 Octane", qtyMilli: 22500, unitMinor: 31100, unitLabel: "L" }]);
  const r2 = render([
    { kind: "center", text: "LANKA FUEL MART", size: 17, bold: true, key: "vendor" },
    { kind: "center", text: "Baseline Road, Colombo 09", size: 11 },
    { kind: "gap" },
    { kind: "rule" },
    { kind: "left", text: "Bill: F-118204", key: "receiptNumber" },
    { kind: "split", left: `Date: ${formatDate(d2)}`, right: "07:58", keyLeft: "date", keyRight: "time" },
    { kind: "left", text: "Pump: 04   Attendant: Kamal" },
    { kind: "gap" },
    { kind: "rule" },
    ...f.lines,
    { kind: "gap" },
    { kind: "rule" },
    { kind: "split", left: "TOTAL", right: "6,997.50", size: 16, bold: true, keyRight: "total" },
    { kind: "split", left: "CASH", right: "7,000.00", keyLeft: "paymentMethod" },
    { kind: "split", left: "CHANGE", right: "2.50" },
    { kind: "gap" },
    { kind: "center", text: "Drive safe", size: 12 },
  ]);
  f.items.forEach((it) => (it.bbox = r2.boxes[it.id]));

  /* ---------- 3. Office supplies invoice: date not found, VAT present ---------- */
  const o = items("r3", [
    { name: "A4 Copy Paper 500s", qtyMilli: 2000, unitMinor: 165000 },
    { name: "Gel Pens (12)", qtyMilli: 1000, unitMinor: 85000 },
    { name: "Stapler Heavy Duty", qtyMilli: 1000, unitMinor: 120000 },
  ]);
  const r3 = render([
    { kind: "center", text: "OFFICE MART COLOMBO", size: 17, bold: true, key: "vendor" },
    { kind: "center", text: "VAT Reg: 114 2287 01-7000", size: 11 },
    { kind: "gap" },
    { kind: "rule" },
    { kind: "left", text: "Invoice: INV-22871", key: "receiptNumber" },
    { kind: "split", left: "Date: ##/##/20##", right: "11:20", keyRight: "time" },
    { kind: "gap" },
    { kind: "rule" },
    ...o.lines,
    { kind: "gap" },
    { kind: "rule" },
    { kind: "split", left: "SUB TOTAL", right: "5,350.00", keyRight: "subtotal" },
    { kind: "split", left: "VAT 18%", right: "963.00", keyRight: "vat" },
    { kind: "split", left: "TOTAL", right: "6,313.00", size: 16, bold: true, keyRight: "total" },
    { kind: "split", left: "CARD", right: "6,313.00", keyLeft: "paymentMethod" },
  ]);
  o.items.forEach((it) => (it.bbox = r3.boxes[it.id]));

  const steps = (ai: number | undefined): ReceiptReview["steps"] => [
    { step: "upload", ms: 100 },
    { step: "enhance", ms: 600 },
    { step: "ocr", ms: 1100 },
    { step: "ai", ms: ai },
    { step: "review" },
  ];
  const engine = "Tesseract 5 · English + Sinhala · AI assist on";
  const img = (r: Rendered) => ({ width: r.width, height: r.height, original: r.original, enhanced: r.enhanced, pages: 1 });

  return [
    {
      id: "rcpt-q1",
      fileName: "IMG_2231.jpg",
      image: img(r1),
      steps: steps(600),
      engine,
      overallScore: 0.86,
      queue: { index: 1, total: 3 },
      fields: {
        vendor: { value: "Colombo Fresh Grocers", score: 0.97, bbox: r1.boxes.vendor },
        receiptNumber: { value: "0045821", score: 0.93, bbox: r1.boxes.receiptNumber },
        date: { value: toISO(d1), score: 0.9, bbox: r1.boxes.date },
        time: { value: "18:42", score: 0.88, bbox: r1.boxes.time },
        category: { value: "cat-food", score: 0.78, aiSuggested: true },
        paymentMethod: { value: "Card", score: 0.52, bbox: r1.boxes.paymentMethod, hint: "Read as VISA ****4821. Confirm the method." },
        currency: { value: "LKR", score: 0.74, hint: "No currency printed; using your default." },
        vat: { value: null, score: 0 },
      },
      items: g.items,
      subtotal: { value: 639500, score: 0.95, bbox: r1.boxes.subtotal },
      discount: { value: 20000, score: 0.9, bbox: r1.boxes.discount },
      total: { value: 619500, score: 0.96, bbox: r1.boxes.total },
    },
    {
      id: "rcpt-q2",
      fileName: "fuel-receipt.png",
      image: img(r2),
      steps: steps(400),
      engine,
      overallScore: 0.93,
      queue: { index: 2, total: 3 },
      fields: {
        vendor: { value: "Lanka Fuel Mart", score: 0.95, bbox: r2.boxes.vendor },
        receiptNumber: { value: "F-118204", score: 0.9, bbox: r2.boxes.receiptNumber },
        date: { value: toISO(d2), score: 0.94, bbox: r2.boxes.date },
        time: { value: "07:58", score: 0.92, bbox: r2.boxes.time },
        category: { value: "cat-fuel", score: 0.93 },
        paymentMethod: { value: "Cash", score: 0.9, bbox: r2.boxes.paymentMethod },
        currency: { value: "LKR", score: 0.74 },
        vat: { value: null, score: 0 },
      },
      items: f.items,
      subtotal: { value: 699750, score: 0.85 },
      discount: { value: 0, score: 0.85 },
      total: { value: 699750, score: 0.97, bbox: r2.boxes.total },
    },
    {
      id: "rcpt-q3",
      fileName: "office-mart-invoice.pdf",
      image: img(r3),
      steps: steps(700),
      engine,
      overallScore: 0.74,
      queue: { index: 3, total: 3 },
      fields: {
        vendor: { value: "Office Mart Colombo", score: 0.91, bbox: r3.boxes.vendor },
        receiptNumber: { value: "INV-22871", score: 0.88, bbox: r3.boxes.receiptNumber },
        date: { value: null, score: 0, hint: "The date is smudged. Enter it from the receipt." },
        time: { value: "11:20", score: 0.55, bbox: r3.boxes.time },
        category: { value: "cat-office", score: 0.9 },
        paymentMethod: { value: "Card", score: 0.86, bbox: r3.boxes.paymentMethod },
        currency: { value: "LKR", score: 0.74 },
        vat: { value: 96300, score: 0.82, bbox: r3.boxes.vat },
      },
      items: o.items,
      subtotal: { value: 535000, score: 0.92, bbox: r3.boxes.subtotal },
      discount: { value: 0, score: 0.85 },
      total: { value: 631300, score: 0.94, bbox: r3.boxes.total },
    },
  ];
}
