import { useCallback, useEffect, useState } from "react";
import type { SummaryResponse } from "../../../shared/src/mobile-api";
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

  // Refresh on connect, and again when the desktop approves something from this phone.
  const approvedCount = Object.values(conn.quick).filter((q) => q.status === "accepted").length;
  useEffect(() => {
    void refresh();
  }, [refresh, approvedCount]);

  return { summary, loading, error, refresh };
}
