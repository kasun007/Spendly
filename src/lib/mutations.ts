import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "./api";
import { formatMoney, sumMinor } from "./money";
import type { Expense, ExpenseInput } from "./types";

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
