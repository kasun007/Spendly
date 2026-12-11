import { useCallback, useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { BudgetUse, ExpenseTemplate, SummaryResponse } from "../../../shared/src/mobile-api";
import { useConnection } from "./connection";
import { storage } from "./storage";

/**
 * The desktop's spending summary, refreshed whenever the desktop is reachable and kept on the
 * phone so it still shows (with its age) when offline.
 */
export function useSummary() {
  const conn = useConnection();
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void storage.loadSummary().then((s) => s && setSummary((cur) => cur ?? s));
  }, []);

  const refresh = useCallback(async () => {
    if (!conn.client || conn.phase !== "online") return;
    setLoading(true);
    const res = await conn.client.summary();
    setLoading(false);
    if (res.body) {
      setSummary(res.body);
      setError(null);
      void storage.saveSummary(res.body);
    } else {
      setError(res.error ?? "Couldn't load the summary.");
    }
  }, [conn.client, conn.phase]);

  // Refresh on connect, and whenever the desktop says its data changed.
  useEffect(() => {
    void refresh();
  }, [refresh, conn.dataVersion]);

  return { summary, loading, error, refresh };
}

/** This month's budgets from the desktop, cached for offline use. */
export function useBudgets() {
  const conn = useConnection();
  const [budgets, setBudgets] = useState<BudgetUse[]>([]);

  useEffect(() => {
    void storage.loadBudgets().then((b) => b && setBudgets((cur) => (cur.length ? cur : b)));
  }, []);

  useEffect(() => {
    if (!conn.client || conn.phase !== "online") return;
    void conn.client.budgets().then((res) => {
      if (res.body) {
        setBudgets(res.body);
        void storage.saveBudgets(res.body);
      }
    });
  }, [conn.client, conn.phase, conn.dataVersion]);

  return budgets;
}

const TEMPLATES_KEY = "spendly.templates.v1";

/** Saved expenses from the desktop (e.g. Rent), cached so they can be used offline too. */
export function useTemplates() {
  const conn = useConnection();
  const [templates, setTemplates] = useState<ExpenseTemplate[]>([]);

  useEffect(() => {
    void AsyncStorage.getItem(TEMPLATES_KEY).then((raw) => raw && setTemplates((cur) => (cur.length ? cur : (JSON.parse(raw) as ExpenseTemplate[]))));
  }, []);

  useEffect(() => {
    if (!conn.client || conn.phase !== "online") return;
    void conn.client.templates().then((res) => {
      if (res.body) {
        const sorted = [...res.body].sort((a, b) => a.name.localeCompare(b.name));
        setTemplates(sorted);
        void AsyncStorage.setItem(TEMPLATES_KEY, JSON.stringify(sorted));
      }
    });
  }, [conn.client, conn.phase, conn.dataVersion]);

  return templates;
}
