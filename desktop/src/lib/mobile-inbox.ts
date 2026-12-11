import type { QuickExpense } from "@shared/src/mobile-api";
import { mobile, MOBILE_QUICK_PREFIX, MOBILE_RECEIPT_PREFIX, projectKey, type InboxReceipt } from "./mobile";
import { PAYMENT_METHODS, type CurrencyCode, type Expense, type PaymentMethod, type PipelineStep, type ReceiptItem, type ReceiptReview } from "./types";

/**
 * Adapters that bring phone submissions into the desktop's existing review flows:
 * uploaded receipts → Receipt Scanner queue, quick expenses → Expenses › Drafts.
 */

export const isMobileReceiptId = (id: string) => id.startsWith(MOBILE_RECEIPT_PREFIX);
export const isMobileQuickId = (id: string) => id.startsWith(MOBILE_QUICK_PREFIX);
export const mobileReceiptKey = (id: string) => id.slice(MOBILE_RECEIPT_PREFIX.length);
export const mobileQuickKey = (id: string) => id.slice(MOBILE_QUICK_PREFIX.length);

const CURRENCIES: CurrencyCode[] = ["LKR", "USD", "EUR", "GBP", "INR"];
const asCurrency = (c: string): CurrencyCode => (CURRENCIES.includes(c as CurrencyCode) ? (c as CurrencyCode) : "LKR");

function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth || 420, height: img.naturalHeight || 600 });
    img.onerror = () => resolve({ width: 420, height: 600 });
    img.src = src;
  });
}

/** Display images at a comfortable width in the viewer; bounding boxes don't apply to phone uploads yet. */
const VIEW_WIDTH = 420;

export async function reviewFromInbox(r: InboxReceipt, queue: ReceiptReview["queue"]): Promise<ReceiptReview> {
  const images = await mobile.receiptImages(r.id);
  const isPdf = r.mime === "application/pdf";
  const natural = isPdf && !images.enhanced ? { width: VIEW_WIDTH, height: 560 } : await imageSize(images.enhanced ?? images.original);
  const scale = VIEW_WIDTH / natural.width;
  const e = r.extracted;
  const score = (present: boolean) => (present ? Math.max(0.5, Math.min(0.84, e?.confidence ?? 0.5)) : 0);
  const items: ReceiptItem[] = (e?.items ?? []).map((it, i) => ({
    id: `${r.id}-item-${i}`,
    name: it.name,
    qtyMilli: it.qtyMilli,
    unitMinor: it.unitMinor,
    totalMinor: it.totalMinor,
    ocrFlag: it.flag,
  }));
  const paymentMethod = PAYMENT_METHODS.find((m) => m === e?.paymentMethod) ?? null;
  // Prefer the printed subtotal; otherwise the total plus any discount.
  const subtotal = e?.subtotalMinor ?? (e?.totalMinor != null ? e.totalMinor + (e.discountMinor ?? 0) : null);
  const steps: { step: PipelineStep; ms?: number }[] = [
    { step: "upload" },
    { step: "enhance" },
    { step: "ocr" },
    { step: "ai" },
    { step: "review" },
  ];

  return {
    id: `${MOBILE_RECEIPT_PREFIX}${r.id}`,
    fileName: r.fileName,
    image: {
      width: VIEW_WIDTH,
      height: Math.round(natural.height * scale),
      // PDFs show their rendered first page when it could be made.
      original: isPdf ? (images.enhanced ?? pdfPlaceholder(r.fileName)) : images.original,
      enhanced: isPdf ? (images.enhanced ?? pdfPlaceholder(r.fileName)) : (images.enhanced ?? images.original),
      pages: 1,
    },
    steps,
    engine: `${r.deviceId === "desktop" ? "Added on this computer" : `From ${r.deviceName}`} · ${r.ocrAvailable ? "Tesseract OCR" : "Text recognition not available, enter details by hand"}`,
    overallScore: e?.confidence ?? 0,
    queue,
    fields: {
      vendor: { value: e?.vendor ?? null, score: score(!!e?.vendor), hint: r.note ? `Note from phone: “${r.note}”` : undefined },
      receiptNumber: { value: e?.receiptNumber ?? null, score: score(!!e?.receiptNumber) },
      date: { value: e?.date ?? r.capturedAt?.slice(0, 10) ?? null, score: score(!!e?.date), hint: e?.date ? undefined : "Using the date the photo was taken. Check the receipt." },
      time: { value: e?.time ?? null, score: score(!!e?.time) },
      category: { value: null, score: 0 },
      paymentMethod: { value: paymentMethod, score: score(!!paymentMethod) },
      currency: { value: asCurrency(e?.currency ?? "LKR"), score: 0.74, hint: "From your default currency." },
      vat: { value: e?.vatMinor ?? null, score: score(e?.vatMinor != null) },
    },
    items,
    subtotal: { value: subtotal, score: score(subtotal != null) },
    discount: { value: e?.discountMinor ?? 0, score: e?.discountMinor != null ? score(true) : 0.85 },
    total: { value: e?.totalMinor ?? null, score: score(e?.totalMinor != null) },
  };
}

function pdfPlaceholder(name: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="560"><rect width="100%" height="100%" fill="#fff"/><text x="210" y="270" font-family="sans-serif" font-size="16" text-anchor="middle" fill="#5e5e68">PDF: ${name.replace(/[<&>]/g, "")}</text><text x="210" y="296" font-family="sans-serif" font-size="12" text-anchor="middle" fill="#5e5e68">Preview arrives with PDF rendering (M3)</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function quickToExpense(q: QuickExpense, vendorId: string, projectName?: string): Expense {
  return {
    id: `${MOBILE_QUICK_PREFIX}${q.id}`,
    number: "Phone draft",
    date: q.date,
    vendorId,
    // No vendor (e.g. rent): shown by its note until approved, then by description or category.
    vendorName: q.vendor.trim() || q.note?.trim() || "No vendor",
    description: q.note ?? (q.vendor.trim() ? "Quick expense from phone" : ""),
    categoryId: q.categoryId,
    paymentMethod: q.paymentMethod as PaymentMethod,
    status: "draft",
    amountMinor: q.amountMinor,
    currency: asCurrency(q.currency),
    note: q.note ?? undefined,
    recurring: false,
    needsReview: true,
    ...(q.projectId ? { projectId: projectKey(q.deviceId, q.projectId), projectName: projectName ?? "Phone project" } : {}),
    ...(q.photoId ? { receiptId: `${MOBILE_RECEIPT_PREFIX}${q.photoId}` } : {}),
    origin: { deviceId: q.deviceId, kind: "quick", id: q.id },
  };
}
