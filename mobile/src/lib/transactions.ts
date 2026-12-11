import { useMemo } from "react";
import type { Category } from "../../../shared/src/mobile-api";
import { isEditable, payeeLabel } from "./core";
import { useConnection } from "./connection";
import { useQueue } from "./queue";

export type TxStatus = "saved" | "unpaid" | "approval" | "unsent" | "sending" | "failed" | "reading" | "review";

/** One line in the transactions list, whatever it came from. */
export interface Tx {
  key: string;
  kind: "expense" | "income";
  title: string;
  amountMinor: number | null;
  currency: string;
  /** The transaction date (YYYY-MM-DD). */
  date: string;
  categoryId: string | null;
  status: TxStatus;
  number: string | null;
  projectName: string | null;
  /** A photographed receipt (vs a typed expense). */
  receipt: boolean;
  /** Where to go to see or change it. */
  source:
    | { type: "desktop" }
    | { type: "queue"; uploadId: string; editable: boolean }
    | { type: "phone-draft"; id: string }
    | { type: "receipt"; receiptId?: string; uploadId?: string };
}

export const TX_STATUS: Record<TxStatus, { label: string; tone: "success" | "warning" | "danger" | "neutral" | "brand" }> = {
  saved: { label: "Saved", tone: "success" },
  unpaid: { label: "Unpaid", tone: "warning" },
  approval: { label: "Awaiting approval", tone: "warning" },
  unsent: { label: "Not sent yet", tone: "neutral" },
  sending: { label: "Sending…", tone: "brand" },
  failed: { label: "Not sent", tone: "danger" },
  reading: { label: "Reading receipt", tone: "brand" },
  review: { label: "Needs review", tone: "warning" },
};

/**
 * Everything to show as a transaction: expenses and income saved on the desktop, plus what this
 * phone has that isn't saved there yet (unsent, waiting for approval, receipts being read).
 * Something approved on the desktop appears once, as the desktop's saved record.
 */
export function useTransactions(): { list: Tx[]; categoryOf: (id: string | null) => Category | undefined; hasDesktopData: boolean } {
  const conn = useConnection();
  const { items } = useQueue();

  const list = useMemo(() => {
    const out: Tx[] = [];
    const cats = conn.allCategories;
    const catName = (id: string) => cats.find((c) => c.id === id)?.name;

    for (const e of conn.desktop?.recent ?? [])
      out.push({
        key: `d:${e.id}`,
        kind: "expense",
        title: e.vendorName || catName(e.categoryId) || "Expense",
        amountMinor: e.amountMinor,
        currency: e.currency,
        date: e.date,
        categoryId: e.categoryId,
        status: e.status === "unpaid" ? "unpaid" : "saved",
        number: e.number,
        projectName: e.projectName,
        receipt: false,
        source: { type: "desktop" },
      });
    for (const i of conn.desktop?.recentIncome ?? [])
      out.push({
        key: `di:${i.id}`,
        kind: "income",
        title: i.source || catName(i.categoryId) || "Income",
        amountMinor: i.amountMinor,
        currency: i.currency,
        date: i.date,
        categoryId: i.categoryId,
        status: "saved",
        number: null,
        projectName: null,
        receipt: false,
        source: { type: "desktop" },
      });

    // Sent and waiting for approval on the desktop.
    for (const q of Object.values(conn.quick))
      if (q.status === "draft")
        out.push({
          key: `q:${q.id}`,
          kind: "expense",
          title: payeeLabel(q.vendor, q.note, catName(q.categoryId)),
          amountMinor: q.amountMinor,
          currency: q.currency,
          date: q.date,
          categoryId: q.categoryId,
          status: "approval",
          number: null,
          projectName: null,
          receipt: false,
          source: { type: "phone-draft", id: q.id },
        });
    for (const i of Object.values(conn.income))
      if (i.status === "draft")
        out.push({
          key: `i:${i.id}`,
          kind: "income",
          title: i.source,
          amountMinor: i.amountMinor,
          currency: i.currency,
          date: i.date,
          categoryId: i.categoryId.startsWith("new:") ? null : i.categoryId,
          status: "approval",
          number: null,
          projectName: null,
          receipt: false,
          source: { type: "phone-draft", id: i.id },
        });
    // Receipts still being read or waiting for review.
    for (const r of Object.values(conn.receipts)) {
      if (r.attachedTo || r.stage === "approved" || r.stage === "rejected" || r.stage === "failed") continue;
      out.push({
        key: `r:${r.id}`,
        kind: "expense",
        title: r.extracted?.vendor ?? r.note ?? "Scanned receipt",
        amountMinor: r.extracted?.totalMinor ?? null,
        currency: r.extracted?.currency ?? "LKR",
        date: r.extracted?.date ?? r.receivedAt.slice(0, 10),
        categoryId: null,
        status: r.stage === "ready_for_review" ? "review" : "reading",
        number: null,
        projectName: null,
        receipt: true,
        source: { type: "receipt", receiptId: r.id },
      });
    }
    // Not on the desktop at all yet.
    for (const i of items) {
      if (i.state === "acknowledged") continue;
      const status: TxStatus = i.state === "uploading" ? "sending" : i.state === "failed" ? "failed" : "unsent";
      if (i.kind === "quick")
        out.push({
          key: `u:${i.uploadId}`,
          kind: "expense",
          title: payeeLabel(i.body.vendor, i.body.note, catName(i.body.categoryId)),
          amountMinor: i.body.amountMinor,
          currency: i.body.currency,
          date: i.body.date,
          categoryId: i.body.categoryId,
          status,
          number: null,
          projectName: null,
          receipt: false,
          source: { type: "queue", uploadId: i.uploadId, editable: isEditable(i) },
        });
      else if (i.kind === "income")
        out.push({
          key: `u:${i.uploadId}`,
          kind: "income",
          title: i.body.source,
          amountMinor: i.body.amountMinor,
          currency: i.body.currency,
          date: i.body.date,
          categoryId: i.body.categoryId.startsWith("new:") ? null : i.body.categoryId,
          status,
          number: null,
          projectName: null,
          receipt: false,
          source: { type: "queue", uploadId: i.uploadId, editable: isEditable(i) },
        });
      else if (i.kind === "receipt" && !i.attachTo)
        out.push({
          key: `u:${i.uploadId}`,
          kind: "expense",
          title: i.note ?? "Receipt photo",
          amountMinor: null,
          currency: "LKR",
          date: i.capturedAt.slice(0, 10),
          categoryId: null,
          status,
          number: null,
          projectName: null,
          receipt: true,
          source: { type: "receipt", uploadId: i.uploadId },
        });
    }
    return out.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
  }, [conn.desktop, conn.quick, conn.income, conn.receipts, conn.allCategories, items]);

  const categoryOf = (id: string | null) => (id ? conn.allCategories.find((c) => c.id === id) : undefined);
  return { list, categoryOf, hasDesktopData: !!conn.desktop };
}

/** "Today", "Yesterday", or "Mon 7 Dec" for section headers. */
export function dayHeading(iso: string, today = new Date()): string {
  const d = new Date(`${iso}T00:00:00`);
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const diff = Math.round((t.getTime() - d.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== t.getFullYear() ? { year: "numeric" } : {}) });
}
