import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, isApiError } from "./api";
import { isMobileQuickId } from "./mobile-inbox";
import { formatMoney, sumMinor } from "./money";
import type { AppSettings, Category, CategoryInput, Expense, ExpenseInput, Income, IncomeInput, Vendor } from "./types";

/** Invalidate everything derived from expenses. */
export function useInvalidateExpenses() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ["expenses"] }),
      qc.invalidateQueries({ queryKey: ["dashboard"] }),
      qc.invalidateQueries({ queryKey: ["vendors"] }),
      qc.invalidateQueries({ queryKey: ["palette-preview"] }),
    ]);
}

const UNDO_MS = 10_000;

export function useDeleteExpenses() {
  const invalidate = useInvalidateExpenses();
  return useMutation({
    mutationFn: (ids: string[]) => api.deleteExpenses(ids),
    onSuccess: async (removed) => {
      await invalidate();
      const total = sumMinor(removed.map((e) => e.amountMinor));
      if (removed.length && removed.every((e) => isMobileQuickId(e.id))) {
        // Discarded phone drafts can't be restored; the phone shows them as discarded.
        toast(`Discarded ${removed.length === 1 ? `${removed[0].vendorName} from your phone` : `${removed.length} phone expenses`}`, {
          description: formatMoney(total),
        });
        return;
      }
      toast(`${removed.length === 1 ? removed[0].number : `${removed.length} expenses`} deleted`, {
        description: formatMoney(total),
        duration: UNDO_MS,
        action: {
          label: "Undo",
          onClick: async () => {
            await api.restoreExpenses(removed.map((e) => e.id));
            await invalidate();
          },
        },
      });
    },
  });
}

export function useBulkUpdate() {
  const invalidate = useInvalidateExpenses();
  return useMutation({
    mutationFn: ({ ids, patch, before }: { ids: string[]; patch: Partial<Pick<Expense, "status" | "categoryId">>; before: Expense[] }) =>
      api.bulkUpdateExpenses(ids, patch).then((rows) => ({ rows, before })),
    onSuccess: async ({ rows, before }, { patch }) => {
      await invalidate();
      const what = patch.status === "paid" ? "marked as paid" : "updated";
      toast(`${rows.length} expense${rows.length === 1 ? "" : "s"} ${what}`, {
        duration: UNDO_MS,
        action: {
          label: "Undo",
          onClick: async () => {
            await Promise.all(before.map((e) => api.bulkUpdateExpenses([e.id], { status: e.status, categoryId: e.categoryId })));
            await invalidate();
          },
        },
      });
    },
  });
}

export function useSaveExpense() {
  const invalidate = useInvalidateExpenses();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: ExpenseInput }) =>
      id ? api.updateExpense(id, input) : api.createExpense(input),
    onSuccess: async (expense, { id }) => {
      await invalidate();
      if (id && isMobileQuickId(id)) {
        toast(`Approved · ${expense.number} added to Expenses`, {
          description: `${expense.vendorName} · ${formatMoney(expense.amountMinor, expense.currency)}`,
        });
        return;
      }
      if (id) {
        toast(`${expense.number} updated`);
        return;
      }
      toast(`Expense ${expense.number} added`, {
        description: `${expense.vendorName} · ${formatMoney(expense.amountMinor, expense.currency)}`,
        duration: UNDO_MS,
        action: {
          label: "Undo",
          onClick: async () => {
            await api.deleteExpenses([expense.id]);
            await invalidate();
          },
        },
      });
    },
  });
}

/** Approve an expense sent from a paired phone: it becomes a saved expense and the phone is told its number. */
export function useApprovePhoneDraft() {
  const invalidate = useInvalidateExpenses();
  return useMutation({
    mutationFn: (draft: Expense) => api.updateExpense(draft.id, { status: "paid" }),
    onSuccess: async (expense) => {
      await invalidate();
      toast(`Approved · ${expense.number} added to Expenses`, {
        description: `${expense.vendorName} · ${formatMoney(expense.amountMinor, expense.currency)}`,
      });
    },
    onError: (err) => toast.error(isApiError(err) ? err.message : "Couldn't approve this expense."),
  });
}


/* ---------- Income, categories, vendors, budgets ----------
 * These change totals all over the app (dashboard, reports, budgets), so refresh everything
 * except settings after a change. */

export function useInvalidateData() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "settings" });
}

const errorToast = (fallback: string) => (err: unknown) => toast.error(isApiError(err) ? err.message : fallback, { description: isApiError(err) ? err.hint : undefined });

export function useSaveIncome() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: IncomeInput }) => (id ? api.updateIncome(id, input) : api.createIncome(input)),
    onSuccess: async (entry, { id }) => {
      await invalidate();
      toast(id ? "Income updated" : "Income added", { description: `${entry.source} · ${formatMoney(entry.amountMinor, entry.currency)}` });
    },
    onError: errorToast("Couldn't save this income."),
  });
}

export function useDeleteIncome() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (ids: string[]) => api.deleteIncome(ids),
    onSuccess: async (removed: Income[]) => {
      await invalidate();
      toast(`${removed.length === 1 ? removed[0].source : `${removed.length} income entries`} deleted`, {
        description: formatMoney(sumMinor(removed.map((r) => r.amountMinor))),
        duration: UNDO_MS,
        action: {
          label: "Undo",
          onClick: async () => {
            await api.restoreIncome(removed.map((r) => r.id));
            await invalidate();
          },
        },
      });
    },
    onError: errorToast("Couldn't delete."),
  });
}

export function useSaveCategory() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ id, patch, input }: { id?: string; patch?: Partial<Pick<Category, "name" | "color" | "archived">>; input?: CategoryInput }) =>
      id ? api.updateCategory(id, patch ?? {}) : api.createCategory(input!),
    onSuccess: async (c, { id, patch }) => {
      await invalidate();
      if (patch?.archived !== undefined) toast(patch.archived ? `Archived ${c.name}` : `Restored ${c.name}`);
      else toast(id ? `Saved ${c.name}` : `Added ${c.name}`);
    },
    onError: errorToast("Couldn't save the category."),
  });
}

export function useSaveVendor() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<Vendor, "name" | "defaultCategoryId">> }) => api.updateVendor(id, patch),
    onSuccess: async (v) => {
      await invalidate();
      toast(`Saved ${v.name}`);
    },
    onError: errorToast("Couldn't save the vendor."),
  });
}

export function useMergeVendors() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ targetId, sourceIds }: { targetId: string; sourceIds: string[]; targetName: string }) => api.mergeVendors(targetId, sourceIds),
    onSuccess: async ({ moved }, { sourceIds, targetName }) => {
      await invalidate();
      toast(`Merged ${sourceIds.length} vendor${sourceIds.length === 1 ? "" : "s"} into ${targetName}`, {
        description: `${moved} expense${moved === 1 ? "" : "s"} moved.`,
      });
    },
    onError: errorToast("Couldn't merge the vendors."),
  });
}

export function useDeleteVendor() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: (id: string) => api.deleteVendor(id),
    onSuccess: async () => {
      await invalidate();
      toast("Vendor deleted");
    },
    onError: errorToast("Couldn't delete the vendor."),
  });
}

export function useSetBudget() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ categoryId, limitMinor }: { categoryId: string | null; limitMinor: number; label: string }) => api.setBudget(categoryId, limitMinor),
    onSuccess: async (b, { label }) => {
      await invalidate();
      toast(`${label} budget set to ${formatMoney(b.limitMinor)} a month`);
    },
    onError: errorToast("Couldn't save the budget."),
  });
}

export function useDeleteBudget() {
  const invalidate = useInvalidateData();
  return useMutation({
    mutationFn: ({ id }: { id: string; label: string }) => api.deleteBudget(id),
    onSuccess: async (_, { label }) => {
      await invalidate();
      toast(`Removed the ${label} budget`);
    },
    onError: errorToast("Couldn't remove the budget."),
  });
}

export function useSaveSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: Partial<AppSettings>) => api.setSettings(patch),
    onSuccess: (s) => qc.setQueryData(["settings"], s),
    onError: errorToast("Couldn't save the setting."),
  });
}
