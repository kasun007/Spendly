import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "./api";
import type { Category, DateRange, ExpenseQuery, IncomeQuery } from "./types";

/** TanStack Query hooks over the Api. Keys are centralised so mutations can invalidate them. */
export const qk = {
  settings: ["settings"] as const,
  categories: ["categories"] as const,
  vendors: ["vendors"] as const,
  dashboard: (r: DateRange) => ["dashboard", r.from, r.to, r.preset] as const,
  expenses: (q: ExpenseQuery) => ["expenses", q] as const,
  receiptQueue: ["receipts", "queue"] as const,
  receipt: (id: string) => ["receipts", id] as const,
  categoryStats: ["categories", "stats"] as const,
  vendorStats: (from?: string, to?: string) => ["vendors", "stats", from, to] as const,
  income: (q: IncomeQuery) => ["income", q] as const,
  budgetMonth: (month: string) => ["budgets", month] as const,
  report: (r: DateRange) => ["reports", r.from, r.to, r.preset] as const,
};

export const useSettings = () => useQuery({ queryKey: qk.settings, queryFn: api.getSettings, staleTime: Infinity });

export const useCategories = () => useQuery({ queryKey: qk.categories, queryFn: api.listCategories, staleTime: Infinity });

export function useCategoryMap(): Map<string, Category> {
  const { data } = useCategories();
  return useMemo(() => new Map((data ?? []).map((c) => [c.id, c])), [data]);
}

export const useVendors = () => useQuery({ queryKey: qk.vendors, queryFn: api.listVendors });

export const useDashboard = (range: DateRange) =>
  useQuery({ queryKey: qk.dashboard(range), queryFn: () => api.dashboardSummary(range), placeholderData: keepPreviousData });

export const useExpenses = (q: ExpenseQuery) =>
  useQuery({ queryKey: qk.expenses(q), queryFn: () => api.listExpenses(q), placeholderData: keepPreviousData });

export const useReceiptQueue = () => useQuery({ queryKey: qk.receiptQueue, queryFn: api.receiptQueue });

export const useReceiptReview = (id: string) =>
  useQuery({ queryKey: qk.receipt(id), queryFn: () => api.getReceiptReview(id), retry: false });

export const useCategoryStats = () => useQuery({ queryKey: qk.categoryStats, queryFn: api.categoryStats });

export const useVendorStats = (from?: string, to?: string) =>
  useQuery({ queryKey: qk.vendorStats(from, to), queryFn: () => api.vendorStats({ from, to }), placeholderData: keepPreviousData });

export const useIncome = (q: IncomeQuery) =>
  useQuery({ queryKey: qk.income(q), queryFn: () => api.listIncome(q), placeholderData: keepPreviousData });

export const useBudgetMonth = (month: string) =>
  useQuery({ queryKey: qk.budgetMonth(month), queryFn: () => api.budgetMonth(month), placeholderData: keepPreviousData });

export const useReport = (range: DateRange) =>
  useQuery({ queryKey: qk.report(range), queryFn: () => api.report(range), placeholderData: keepPreviousData });
