import * as Crypto from "expo-crypto";
import { Directory, File, Paths } from "expo-file-system";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { applyFailure, classifyResult, dueItems, recoverInterrupted, type QueueItem, type QueuedQuick, type QueuedReceipt } from "./core";
import { useConnection } from "./connection";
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
  enqueueReceipt: (src: { uri: string; width: number; height: number; note: string | null }) => Promise<string>;
  enqueueQuick: (body: Omit<QueuedQuick["body"], "clientId">) => Promise<string>;
  retryNow: (uploadId?: string) => void;
  discard: (uploadId: string) => void;
}

const Ctx = createContext<QueueCtx | null>(null);

function receiptsDir(): Directory {
  const dir = new Directory(Paths.document, "receipts");
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

function deleteLocal(uri: string | null) {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    /* already gone */
  }
}

export function QueueProvider({ children }: { children: ReactNode }) {
  const conn = useConnection();
  const [items, setItems] = useState<QueueItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [progress, setProgress] = useState<Record<string, number>>({});
  const [prefs, setPrefsState] = useState<AppPrefs>({ autoUpload: true });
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
            { uploadId: item.uploadId, note: item.note, capturedAt: item.capturedAt },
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
    async ({ uri, width, height, note }) => {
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
      };
      commit([item, ...itemsRef.current]);
      setTimeout(() => void process(), 0);
      return uploadId;
    },
    [commit, process],
  );

  const enqueueQuick = useCallback<QueueCtx["enqueueQuick"]>(
    async (body) => {
      const clientId = Crypto.randomUUID();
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
    <Ctx.Provider value={{ items, progress, prefs, setPrefs, enqueueReceipt, enqueueQuick, retryNow, discard }}>{children}</Ctx.Provider>
  );
}

export function useQueue() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useQueue must be used inside QueueProvider");
  return ctx;
}
