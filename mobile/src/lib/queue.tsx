import * as Crypto from "expo-crypto";
import { File } from "expo-file-system";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  applyFailure,
  classifyResult,
  dueItems,
  recoverInterrupted,
  type LocalProject,
  type ProjectExpense,
  type QueueItem,
  isEditable,
  type QueuedIncome,
  type QueuedProject,
  type QueuedQuick,
  type QueuedReceipt,
} from "./core";
import { useConnection } from "./connection";
import { deleteLocal, receiptsDir } from "./photos";
import { storage, type AppPrefs } from "./storage";

/**
 * Persistent offline queue (docs/mobile-companion.md §6).
 * - Captures are copied into the app's private document directory before anything else.
 * - Each item keeps one uploadId / clientId for its whole life, so retries are idempotent.
 * - The local file is deleted only after the desktop acknowledges the upload.
 */

interface QueueCtx {
  items: QueueItem[];
  progress: Record<string, number>;
  prefs: AppPrefs;
  setPrefs: (p: AppPrefs) => void;
  enqueueReceipt: (src: { uri: string; width: number; height: number; note: string | null; attachTo?: string | null }) => Promise<string>;
  /** Pass a clientId to link an attached photo queued with the same id. */
  enqueueQuick: (body: Omit<QueuedQuick["body"], "clientId"> & { clientId?: string }) => Promise<string>;
  enqueueIncome: (body: Omit<QueuedIncome["body"], "clientId">) => Promise<string>;
  /** Change an expense or income that hasn't started sending. Returns false if it's too late. */
  editItem: (uploadId: string, body: Partial<QueuedQuick["body"]> | Partial<QueuedIncome["body"]>) => boolean;
  /** Queue a project and its unsent expenses in one go (project first). Returns how many expenses were queued. */
  enqueueProjectPush: (project: LocalProject, expenses: ProjectExpense[]) => number;
  retryNow: (uploadId?: string) => void;
  discard: (uploadId: string) => void;
}

const Ctx = createContext<QueueCtx | null>(null);

export function QueueProvider({ children }: { children: ReactNode }) {
  const conn = useConnection();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [prefs, setPrefsState] = useState<AppPrefs>({ autoUpload: true, notify: false, appLock: false });
  const itemsRef = useRef<QueueItem[]>([]);
  const running = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /** Single writer: update state, ref and disk together. */
  const commit = useCallback((next: QueueItem[]) => {
    itemsRef.current = next;
    setItems(next);
    void storage.saveQueue(next);
  }, []);
  const patch = useCallback(
    (uploadId: string, change: (i: QueueItem) => QueueItem) => commit(itemsRef.current.map((i) => (i.uploadId === uploadId ? change(i) : i))),
    [commit],
  );

  useEffect(() => {
    void (async () => {
      const [saved, p] = await Promise.all([storage.loadQueue(), storage.getPrefs()]);
      commit(recoverInterrupted(saved));
      setPrefsState(p);
      setLoaded(true);
    })();
  }, [commit]);

  /* ---------- Processor ---------- */
  const process = useCallback(async () => {
    if (running.current || !loaded || conn.phase !== "online" || !conn.client || !prefs.autoUpload) return;
    running.current = true;
    try {
      for (const item of dueItems(itemsRef.current)) {
        if (conn.phase !== "online") break;
        patch(item.uploadId, (i) => ({ ...i, state: "uploading" }));

        if (item.kind === "receipt") {
          if (!item.fileUri || !new File(item.fileUri).exists) {
            patch(item.uploadId, (i) => ({ ...i, state: "failed", lastError: "The photo is missing from this phone. Capture it again." }));
            continue;
          }
          const res = await conn.client.uploadReceipt(
            item.fileUri,
            { uploadId: item.uploadId, note: item.note, capturedAt: item.capturedAt, attachTo: item.attachTo ?? null },
            (f) => setProgress((p) => ({ ...p, [item.uploadId]: f })),
          );
          setProgress((p) => {
            const { [item.uploadId]: _drop, ...rest } = p;
            return rest;
          });
          const outcome = classifyResult(res.status);
          if (outcome === "ack" && res.body) {
            // Desktop acknowledged: now (and only now) remove the local copy.
            deleteLocal(item.fileUri);
            conn.rememberReceipt(res.body.receipt);
            patch(item.uploadId, (i) => ({ ...(i as QueuedReceipt), state: "acknowledged", fileUri: null, receiptId: res.body!.receipt.id, lastError: null }));
          } else if (outcome === "unauthorized") {
            patch(item.uploadId, (i) => ({ ...i, state: "pending_sync", lastError: "Pair with the desktop again to send this." }));
            conn.markUnauthorized();
            break;
          } else {
            patch(item.uploadId, (i) => applyFailure(i, outcome === "ack" ? "retry" : outcome, res.error ?? "Upload failed."));
          }
        } else if (item.kind === "income") {
          const res = await conn.client.createIncome(item.body);
          const outcome = classifyResult(res.status);
          if (outcome === "ack" && res.body) {
            conn.rememberIncome(res.body.income);
            patch(item.uploadId, (i) => ({ ...i, state: "acknowledged", lastError: null }));
          } else if (outcome === "unauthorized") {
            patch(item.uploadId, (i) => ({ ...i, state: "pending_sync" }));
            conn.markUnauthorized();
            break;
          } else {
            patch(item.uploadId, (i) => applyFailure(i, outcome === "ack" ? "retry" : outcome, res.error ?? "Couldn't send."));
          }
        } else if (item.kind === "project") {
          const res = await conn.client.pushProject(item.body);
          const outcome = classifyResult(res.status);
          if (outcome === "ack") {
            patch(item.uploadId, (i) => ({ ...i, state: "acknowledged", lastError: null }));
          } else if (outcome === "unauthorized") {
            patch(item.uploadId, (i) => ({ ...i, state: "pending_sync" }));
            conn.markUnauthorized();
            break;
          } else {
            patch(item.uploadId, (i) => applyFailure(i, outcome, res.error ?? "Couldn't send the project."));
          }
        } else {
          const res = await conn.client.createQuick(item.body);
          const outcome = classifyResult(res.status);
          if (outcome === "ack" && res.body) {
            conn.rememberQuick(res.body.expense);
            patch(item.uploadId, (i) => ({ ...(i as QueuedQuick), state: "acknowledged", serverId: res.body!.expense.id, lastError: null }));
          } else if (outcome === "unauthorized") {
            patch(item.uploadId, (i) => ({ ...i, state: "pending_sync" }));
            conn.markUnauthorized();
            break;
          } else {
            patch(item.uploadId, (i) => applyFailure(i, outcome === "ack" ? "retry" : outcome, res.error ?? "Couldn't send."));
          }
        }
      }
    } finally {
      running.current = false;
      scheduleNext();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, conn.phase, conn.client, prefs.autoUpload, patch]);

  const scheduleNext = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    const pending = itemsRef.current.filter((i) => i.state === "pending_sync");
    if (!pending.length) return;
    const wait = Math.max(1_000, Math.min(...pending.map((i) => i.nextAttemptAt)) - Date.now());
    timer.current = setTimeout(() => void process(), wait);
  }, [process]);

  useEffect(() => {
    void process();
    return conn.onOnline(() => void process());
  }, [process, conn]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  /* ---------- Public API ---------- */
  const enqueueReceipt = useCallback<QueueCtx["enqueueReceipt"]>(
    async ({ uri, width, height, note, attachTo }) => {
      const uploadId = Crypto.randomUUID();
      // Copy out of the camera/cache directory so the OS can't clean it up before upload.
      const dest = new File(receiptsDir(), `${uploadId}.jpg`);
      await new File(uri).copy(dest);
      const item: QueuedReceipt = {
        kind: "receipt",
        uploadId,
        fileUri: dest.uri,
        width,
        height,
        note: note?.trim() ? note.trim().slice(0, 500) : null,
        capturedAt: new Date().toISOString(),
        state: "pending_sync",
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
        receiptId: null,
        attachTo: attachTo ?? null,
      };
      commit([item, ...itemsRef.current]);
      setTimeout(() => void process(), 0);
      return uploadId;
    },
    [commit, process],
  );

  const enqueueQuick = useCallback<QueueCtx["enqueueQuick"]>(
    async ({ clientId: given, ...body }) => {
      const clientId = given ?? Crypto.randomUUID();
      const item: QueuedQuick = {
        kind: "quick",
        uploadId: clientId,
        body: { ...body, clientId },
        capturedAt: new Date().toISOString(),
        state: "pending_sync",
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
        serverId: null,
      };
      commit([item, ...itemsRef.current]);
      setTimeout(() => void process(), 0);
      return clientId;
    },
    [commit, process],
  );

  const enqueueIncome = useCallback<QueueCtx["enqueueIncome"]>(
    async (body) => {
      const clientId = Crypto.randomUUID();
      const item: QueuedIncome = {
        kind: "income",
        uploadId: clientId,
        body: { ...body, clientId },
        capturedAt: new Date().toISOString(),
        state: "pending_sync",
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
      };
      commit([item, ...itemsRef.current]);
      setTimeout(() => void process(), 0);
      return clientId;
    },
    [commit, process],
  );

  const editItem = useCallback<QueueCtx["editItem"]>(
    (uploadId, body) => {
      const item = itemsRef.current.find((i) => i.uploadId === uploadId);
      if (!item || !isEditable(item) || (item.kind !== "quick" && item.kind !== "income")) return false;
      // A failed item gets another chance after the user fixes it.
      patch(uploadId, (i) => ({ ...i, body: { ...(i as QueuedQuick).body, ...body, clientId: uploadId }, state: "pending_sync", nextAttemptAt: 0, lastError: null }) as QueueItem);
      setTimeout(() => void process(), 0);
      return true;
    },
    [patch, process],
  );

  const enqueueProjectPush = useCallback<QueueCtx["enqueueProjectPush"]>(
    (project, expenses) => {
      const t = Date.now();
      const existing = new Set(itemsRef.current.map((i) => i.uploadId));
      const projectItem: QueuedProject = {
        kind: "project",
        uploadId: `project-${project.clientId}-${t}`,
        body: { clientId: project.clientId, name: project.name, budgetMinor: project.budgetMinor, note: project.note },
        capturedAt: new Date(t).toISOString(),
        state: "pending_sync",
        attempts: 0,
        nextAttemptAt: 0,
        lastError: null,
      };
      // Expenses carry their own clientId, so a repeated push never sends one twice.
      const expenseItems: QueuedQuick[] = expenses
        .filter((e) => !existing.has(e.clientId))
        .map((e, i) => ({
          kind: "quick",
          uploadId: e.clientId,
          body: {
            clientId: e.clientId,
            amountMinor: e.amountMinor,
            currency: e.currency,
            date: e.date,
            vendor: e.vendor,
            categoryId: e.categoryId,
            paymentMethod: e.paymentMethod,
            note: e.note,
            projectId: project.clientId,
          },
          // Just after the project, so the desktop learns its name first.
          capturedAt: new Date(t + 1 + i).toISOString(),
          state: "pending_sync",
          attempts: 0,
          nextAttemptAt: 0,
          lastError: null,
          serverId: null,
        }));
      // Photos go first so they're on the desktop when their expense arrives.
      const photoItems: QueuedReceipt[] = expenses
        .filter((e) => e.photoUri && !existing.has(`photo-${e.clientId}`))
        .map((e) => ({
          kind: "receipt",
          uploadId: `photo-${e.clientId}`,
          fileUri: e.photoUri!,
          width: 0,
          height: 0,
          note: null,
          capturedAt: new Date(t).toISOString(),
          state: "pending_sync",
          attempts: 0,
          nextAttemptAt: 0,
          lastError: null,
          receiptId: null,
          attachTo: e.clientId,
        }));
      // An unsent older update of the same project is superseded by this one.
      const kept = itemsRef.current.filter(
        (i) => !(i.kind === "project" && i.body.clientId === project.clientId && i.state !== "uploading" && i.state !== "acknowledged"),
      );
      commit([projectItem, ...photoItems, ...expenseItems, ...kept]);
      setTimeout(() => void process(), 0);
      return expenseItems.length;
    },
    [commit, process],
  );

  const retryNow = useCallback(
    (uploadId?: string) => {
      commit(
        itemsRef.current.map((i) =>
          (!uploadId || i.uploadId === uploadId) && (i.state === "pending_sync" || i.state === "failed")
            ? { ...i, state: "pending_sync", nextAttemptAt: 0 }
            : i,
        ),
      );
      if (conn.phase !== "online") conn.reconnect();
      setTimeout(() => void process(), 0);
    },
    [commit, conn, process],
  );

  /** User-initiated removal of an item that hasn't been acknowledged (asks first in the UI). */
  const discard = useCallback(
    (uploadId: string) => {
      const item = itemsRef.current.find((i) => i.uploadId === uploadId);
      if (!item || item.state === "uploading") return;
      if (item.kind === "receipt") deleteLocal(item.fileUri);
      commit(itemsRef.current.filter((i) => i.uploadId !== uploadId));
    },
    [commit],
  );

  const setPrefs = useCallback(
    (p: AppPrefs) => {
      setPrefsState(p);
      void storage.setPrefs(p);
    },
    [],
  );

  return (
    <Ctx.Provider value={{ items, progress, prefs, setPrefs, enqueueReceipt, enqueueQuick, enqueueIncome, editItem, enqueueProjectPush, retryNow, discard }}>{children}</Ctx.Provider>
  );
}

export function useQueue() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useQueue must be used inside QueueProvider");
  return ctx;
}
