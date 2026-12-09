import * as Device from "expo-device";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppState, Platform } from "react-native";
import type {
  Category,
  PairingPayload,
  QuickExpense,
  QuickIncome,
  DesktopData,
  ReceiptSummary,
  StatusResponse,
  Vendor,
  WsServerMessage,
} from "../../../shared/src/mobile-api";
import sharedCategories from "../../../shared/data/categories.json";
import { DesktopClient, pair, probeHosts } from "./client";
import { formatMoney } from "./core";
import { notifyDecision } from "./notifications";
import { storage, type SavedConnection } from "./storage";

/**
 * Owns the pairing, the authenticated WebSocket and the latest desktop-side status of
 * everything this phone has sent. The desktop is the source of truth; this is a cache.
 */

export type Phase = "loading" | "unpaired" | "connecting" | "online" | "offline" | "revoked";

interface ConnectionCtx {
  phase: Phase;
  connection: SavedConnection | null;
  status: StatusResponse | null;
  client: DesktopClient | null;
  lastError: string | null;
  receipts: Record<string, ReceiptSummary>;
  quick: Record<string, QuickExpense>;
  income: Record<string, QuickIncome>;
  /** Active expense categories, for pickers. */
  categories: Category[];
  /** The desktop's current data: recent expenses and its version of what this phone sent. */
  desktop: DesktopData | null;
  /** Goes up whenever the desktop says its data changed; hooks re-fetch on it. */
  dataVersion: number;
  /** Every category including archived and income ones, for showing names. */
  allCategories: Category[];
  vendors: Vendor[];
  pairWith: (p: PairingPayload) => Promise<{ ok: true } | { ok: false; error: string }>;
  disconnect: () => Promise<void>;
  reconnect: () => void;
  refresh: () => Promise<void>;
  /** Called by the queue when the desktop rejects our token. */
  markUnauthorized: () => void;
  onOnline: (fn: () => void) => () => void;
  rememberReceipt: (r: ReceiptSummary) => void;
  rememberQuick: (q: QuickExpense) => void;
  rememberIncome: (i: QuickIncome) => void;
}

const Ctx = createContext<ConnectionCtx | null>(null);

const FALLBACK_CATEGORIES = (sharedCategories as Category[]).filter((c) => c.kind === "expense");

export function ConnectionProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [connection, setConnection] = useState<SavedConnection | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<Record<string, ReceiptSummary>>({});
  const [quick, setQuick] = useState<Record<string, QuickExpense>>({});
  const [income, setIncome] = useState<Record<string, QuickIncome>>({});
  const [desktop, setDesktop] = useState<DesktopData | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const dataTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [categories, setCategories] = useState<Category[]>(FALLBACK_CATEGORIES);
  const [allCategories, setAllCategories] = useState<Category[]>(sharedCategories as Category[]);
  const [vendors, setVendors] = useState<Vendor[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef<{ attempt: number; timer: ReturnType<typeof setTimeout> | null }>({ attempt: 0, timer: null });
  const pingRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onlineListeners = useRef(new Set<() => void>());
  const phaseRef = useRef<Phase>("loading");
  phaseRef.current = phase;

  const client = useMemo(
    () => (connection && token ? new DesktopClient(connection.activeHost, connection.port, token) : null),
    [connection, token],
  );

  const rememberReceipt = useCallback((r: ReceiptSummary) => setReceipts((m) => ({ ...m, [r.id]: r })), []);
  const rememberQuick = useCallback((q: QuickExpense) => setQuick((m) => ({ ...m, [q.id]: q })), []);
  const rememberIncome = useCallback((i: QuickIncome) => setIncome((m) => ({ ...m, [i.id]: i })), []);

  // Last known desktop data, for offline viewing.
  useEffect(() => {
    void storage.loadDesktop().then((d) => d && setDesktop((cur) => cur ?? d));
  }, []);

  const refreshDesktop = useCallback(async () => {
    if (!client) return;
    const res = await client.desktopData();
    if (res.body) {
      setDesktop(res.body);
      void storage.saveDesktop(res.body);
    }
  }, [client]);

  /* ---------- Load saved pairing ---------- */
  useEffect(() => {
    void (async () => {
      const [c, t] = await Promise.all([storage.getConnection(), storage.getToken()]);
      if (c && t) {
        setConnection(c);
        setToken(t);
        setPhase("connecting");
      } else {
        setPhase("unpaired");
      }
    })();
  }, []);

  const closeSocket = useCallback(() => {
    if (pingRef.current) clearInterval(pingRef.current);
    pingRef.current = null;
    if (retryRef.current.timer) clearTimeout(retryRef.current.timer);
    retryRef.current.timer = null;
    const ws = wsRef.current;
    wsRef.current = null;
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
  }, []);

  const refresh = useCallback(async () => {
    if (!client) return;
    const [r, q, s, cats, vens, inc] = await Promise.all([
      client.receipts(),
      client.quickList(),
      client.status(),
      client.categories(),
      client.vendors(),
      client.incomeList(),
    ]);
    if (inc.body) setIncome(Object.fromEntries(inc.body.map((x) => [x.id, x])));
    void refreshDesktop();
    setDataVersion((v) => v + 1);
    if (r.body) setReceipts(Object.fromEntries(r.body.map((x) => [x.id, x])));
    if (q.body) setQuick(Object.fromEntries(q.body.map((x) => [x.id, x])));
    if (s.body) setStatus(s.body);
    if (cats.body) {
      setAllCategories(cats.body);
      setCategories(cats.body.filter((c) => c.kind === "expense" && !c.archived));
    }
    if (vens.body) setVendors(vens.body);
  }, [client, refreshDesktop]);

  const forget = useCallback(
    async (next: Phase, message: string | null) => {
      closeSocket();
      await storage.clearPairing();
      setConnection(null);
      setToken(null);
      setStatus(null);
      setLastError(message);
      setPhase(next);
    },
    [closeSocket],
  );

  /* ---------- WebSocket with reconnect + host failover ---------- */
  const connect = useCallback(() => {
    if (!client || !connection || !token) return;
    closeSocket();
    setPhase((p) => (p === "online" ? "online" : "connecting"));

    const scheduleRetry = () => {
      const attempt = ++retryRef.current.attempt;
      const delay = Math.min(30_000, 1_000 * 2 ** Math.min(attempt, 5));
      retryRef.current.timer = setTimeout(async () => {
        // The desktop may have a new IP address: probe every known host before retrying.
        const host = await probeHosts(connection.hosts, connection.port);
        if (host && host !== connection.activeHost) {
          const updated = { ...connection, activeHost: host };
          await storage.setConnection(updated);
          setConnection(updated); // new client → effect reconnects
          return;
        }
        connect();
      }, delay);
    };

    const ws = new WebSocket(client.wsUrl);
    wsRef.current = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "auth", token }));
    ws.onmessage = (ev) => {
      let msg: WsServerMessage;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      switch (msg.type) {
        case "hello":
          retryRef.current.attempt = 0;
          setLastError(null);
          setPhase("online");
          if (pingRef.current) clearInterval(pingRef.current);
          pingRef.current = setInterval(() => ws.readyState === 1 && ws.send(JSON.stringify({ type: "ping" })), 25_000);
          void refresh();
          onlineListeners.current.forEach((fn) => fn());
          break;
        case "receipt.status":
          if ((msg.receipt.stage === "approved" || msg.receipt.stage === "rejected") && !msg.receipt.attachedTo)
            void notifyDecision(msg.receipt.stage === "approved", msg.receipt.extracted?.vendor ?? "Your receipt", msg.receipt.expenseNumber);
          rememberReceipt(msg.receipt);
          break;
        case "quick.status":
          if (msg.expense.status !== "draft") void notifyDecision(msg.expense.status === "accepted", `${msg.expense.vendor} · ${formatMoney(msg.expense.amountMinor, msg.expense.currency)}`, msg.expense.expenseNumber);
          rememberQuick(msg.expense);
          break;
        case "income.status":
          if (msg.income.status !== "draft") void notifyDecision(msg.income.status === "accepted", `Income from ${msg.income.source} · ${formatMoney(msg.income.amountMinor, msg.income.currency)}`, null);
          rememberIncome(msg.income);
          break;
        case "reference.changed":
          void refresh();
          break;
        case "data.changed":
          // Changes often come in bursts (e.g. "Approve all"): refresh once they settle.
          if (dataTimer.current) clearTimeout(dataTimer.current);
          dataTimer.current = setTimeout(() => {
            setDataVersion((v) => v + 1);
            void refreshDesktop();
          }, 600);
          break;
        case "device.revoked":
          void forget("revoked", "This phone was disconnected from the desktop. Pair again to keep sending receipts.");
          break;
        default:
          break;
      }
    };
    ws.onerror = () => setLastError("Can't reach the desktop on this network.");
    ws.onclose = (ev) => {
      if (pingRef.current) clearInterval(pingRef.current);
      if (wsRef.current !== ws) return;
      wsRef.current = null;
      if (ev.code === 4401 || ev.code === 4403) {
        void forget("revoked", "The desktop no longer recognises this phone. Pair again.");
        return;
      }
      setPhase("offline");
      if (ev.code === 1001) setLastError("Mobile connectivity was turned off on the desktop.");
      scheduleRetry();
    };
  }, [client, connection, token, closeSocket, refresh, refreshDesktop, rememberReceipt, rememberQuick, forget]);

  useEffect(() => {
    if (client) connect();
    return closeSocket;
  }, [client, connect, closeSocket]);

  // Reconnect straight away when the app comes back to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active" && client && phaseRef.current !== "online") {
        retryRef.current.attempt = 0;
        connect();
      }
    });
    return () => sub.remove();
  }, [client, connect]);

  /* ---------- Pairing ---------- */
  const pairWith = useCallback<ConnectionCtx["pairWith"]>(
    async (p) => {
      const host = await probeHosts(p.hosts, p.port);
      if (!host) {
        return { ok: false, error: `Can't reach ${p.name}. Check the phone is on the same Wi-Fi and the desktop's firewall allows Spendly on private networks.` };
      }
      const deviceId = await storage.getDeviceId();
      const res = await pair(host, p.port, {
        code: p.code,
        deviceId,
        deviceName: (Device.deviceName ?? Device.modelName ?? "Phone").slice(0, 60),
        platform: Platform.OS === "ios" || Platform.OS === "android" || Platform.OS === "web" ? Platform.OS : "other",
      });
      if (!res.body) return { ok: false, error: res.error ?? "Pairing failed." };
      const saved: SavedConnection = {
        desktopId: res.body.desktopId,
        desktopName: res.body.desktopName,
        hosts: p.hosts,
        port: p.port,
        activeHost: host,
        deviceId,
        pairedAt: new Date().toISOString(),
      };
      await storage.setToken(res.body.token);
      await storage.setConnection(saved);
      retryRef.current.attempt = 0;
      setLastError(null);
      setToken(res.body.token);
      setConnection(saved);
      setPhase("connecting");
      return { ok: true };
    },
    [],
  );

  const value: ConnectionCtx = {
    phase,
    connection,
    status,
    client,
    lastError,
    receipts,
    quick,
    income,
    desktop,
    dataVersion,
    categories,
    allCategories,
    vendors,
    pairWith,
    disconnect: () => forget("unpaired", null),
    reconnect: () => {
      retryRef.current.attempt = 0;
      connect();
    },
    refresh,
    markUnauthorized: () => void forget("revoked", "The desktop no longer recognises this phone. Pair again."),
    onOnline: (fn) => {
      onlineListeners.current.add(fn);
      return () => onlineListeners.current.delete(fn);
    },
    rememberReceipt,
    rememberQuick,
    rememberIncome,
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useConnection() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useConnection must be used inside ConnectionProvider");
  return ctx;
}
