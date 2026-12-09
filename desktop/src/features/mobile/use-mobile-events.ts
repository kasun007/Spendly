import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { toast } from "sonner";
import { invoke } from "@tauri-apps/api/core";
import { isTauri, type MobileEvent } from "@/lib/mobile";
import { useCategories, useVendors } from "@/lib/queries";
import { formatMoney } from "@/lib/money";

/**
 * Listen for events from the Rust mobile server and refresh whatever they affect:
 * the Mobile Devices page, the receipt review queue, Expenses › Drafts and the dashboard.
 */
export function useMobileEvents() {
  const qc = useQueryClient();
  const { data: categories } = useCategories();
  const { data: vendors } = useVendors();

  // Keep paired phones offering the same categories and vendors as this desktop.
  useEffect(() => {
    if (!isTauri() || !categories || !vendors) return;
    void invoke("mobile_set_reference", {
      categories: categories.map((c) => ({ id: c.id, name: c.name, color: c.color, kind: c.kind, archived: !!c.archived })),
      vendors: vendors.map((v) => ({ id: v.id, name: v.name, defaultCategoryId: v.defaultCategoryId })),
    }).catch(() => {});
  }, [categories, vendors]);

  useEffect(() => {
    if (!isTauri()) return;
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void import("@tauri-apps/api/event").then(({ listen }) =>
      listen<MobileEvent>("mobile://event", ({ payload }) => {
        void qc.invalidateQueries({ queryKey: ["mobile"] });
        switch (payload.kind) {
          case "receipt": {
            void qc.invalidateQueries({ queryKey: ["receipts"] });
            void qc.invalidateQueries({ queryKey: ["dashboard"] });
            const r = payload.receipt;
            if (r.stage === "ready_for_review") {
              toast(r.deviceId === "desktop" ? `Receipt read: ${r.extracted?.vendor ?? r.fileName}` : `New receipt from your phone`, {
                id: "mobile-receipt",
                description: `${r.fileName}${r.extracted?.totalMinor != null ? ` · ${formatMoney(r.extracted.totalMinor, "LKR")}` : ""}. It's in the Receipt Scanner queue.`,
              });
            }
            break;
          }
          case "quick":
            void qc.invalidateQueries({ queryKey: ["expenses"] });
            if (payload.expense.status === "draft") {
              toast("Quick expense from your phone", {
                id: "mobile-quick",
                description: `${payload.expense.vendor} · ${formatMoney(payload.expense.amountMinor, "LKR")}. Review it in Expenses › Drafts.`,
              });
            }
            break;
          case "income":
            void qc.invalidateQueries({ queryKey: ["income"] });
            if (payload.income.status === "draft") {
              toast("Income from your phone", {
                id: "mobile-income",
                description: `${payload.income.source} · ${formatMoney(payload.income.amountMinor, "LKR")}. Approve it in Income.`,
                action: { label: "Open", onClick: () => (window.location.hash = "#/income") },
              });
            }
            break;
          case "project":
            void qc.invalidateQueries({ queryKey: ["expenses"] });
            toast(`Project from your phone: ${payload.project.name}`, {
              id: `mobile-project-${payload.project.id}`,
              description: "Its expenses are waiting for approval in Projects.",
              action: { label: "Open", onClick: () => (window.location.hash = "#/projects") },
            });
            break;
          default:
            break;
        }
      }).then((u) => {
        if (cancelled) u();
        else unlisten = u;
      }),
    );
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [qc]);
}
