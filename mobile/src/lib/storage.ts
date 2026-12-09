import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import type { LocalProject, ProjectExpense, QueueItem } from "./core";
import type { BudgetUse, DesktopData, SummaryResponse } from "../../../shared/src/mobile-api";

/**
 * Secrets (device token) live in SecureStore (Keychain / Keystore), readable only while the
 * phone is unlocked and never backed up to other devices. Non-secret state uses AsyncStorage.
 */

const SECURE_OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const K = {
  token: "spendly.token",
  connection: "spendly.connection",
  deviceId: "spendly.deviceId",
  queue: "spendly.queue.v1",
  settings: "spendly.settings",
  projects: "spendly.projects.v1",
  summary: "spendly.summary.v1",
  budgets: "spendly.budgets.v1",
  desktop: "spendly.desktopData.v1",
};

export interface SavedConnection {
  desktopId: string;
  desktopName: string;
  hosts: string[];
  port: number;
  activeHost: string;
  deviceId: string;
  pairedAt: string;
}

export interface AppPrefs {
  autoUpload: boolean;
  /** Local notification when the desktop approves or discards something. */
  notify: boolean;
  /** Ask for fingerprint / face / device PIN when opening the app. */
  appLock: boolean;
}

export const storage = {
  async getDeviceId(): Promise<string> {
    const existing = await SecureStore.getItemAsync(K.deviceId, SECURE_OPTS);
    if (existing) return existing;
    const id = `phone-${Crypto.randomUUID()}`;
    await SecureStore.setItemAsync(K.deviceId, id, SECURE_OPTS);
    return id;
  },

  getToken: () => SecureStore.getItemAsync(K.token, SECURE_OPTS),
  setToken: (t: string) => SecureStore.setItemAsync(K.token, t, SECURE_OPTS),

  async getConnection(): Promise<SavedConnection | null> {
    const raw = await SecureStore.getItemAsync(K.connection, SECURE_OPTS);
    return raw ? (JSON.parse(raw) as SavedConnection) : null;
  },
  setConnection: (c: SavedConnection) => SecureStore.setItemAsync(K.connection, JSON.stringify(c), SECURE_OPTS),

  /** Forget the desktop. Queued receipts are kept so they can be sent after pairing again. */
  async clearPairing() {
    await SecureStore.deleteItemAsync(K.token, SECURE_OPTS);
    await SecureStore.deleteItemAsync(K.connection, SECURE_OPTS);
  },

  async loadQueue(): Promise<QueueItem[]> {
    try {
      const raw = await AsyncStorage.getItem(K.queue);
      return raw ? (JSON.parse(raw) as QueueItem[]) : [];
    } catch {
      return [];
    }
  },
  saveQueue: (items: QueueItem[]) => AsyncStorage.setItem(K.queue, JSON.stringify(items)),

  async getPrefs(): Promise<AppPrefs> {
    const raw = await AsyncStorage.getItem(K.settings);
    return { autoUpload: true, notify: false, appLock: false, ...(raw ? JSON.parse(raw) : {}) };
  },
  setPrefs: (p: AppPrefs) => AsyncStorage.setItem(K.settings, JSON.stringify(p)),

  async loadProjects(): Promise<{ projects: LocalProject[]; expenses: ProjectExpense[] }> {
    try {
      const raw = await AsyncStorage.getItem(K.projects);
      const v = raw ? JSON.parse(raw) : null;
      return { projects: v?.projects ?? [], expenses: v?.expenses ?? [] };
    } catch {
      return { projects: [], expenses: [] };
    }
  },
  saveProjects: (data: { projects: LocalProject[]; expenses: ProjectExpense[] }) => AsyncStorage.setItem(K.projects, JSON.stringify(data)),

  async loadSummary(): Promise<SummaryResponse | null> {
    try {
      const raw = await AsyncStorage.getItem(K.summary);
      return raw ? (JSON.parse(raw) as SummaryResponse) : null;
    } catch {
      return null;
    }
  },
  saveSummary: (s: SummaryResponse) => AsyncStorage.setItem(K.summary, JSON.stringify(s)),

  async loadBudgets(): Promise<BudgetUse[] | null> {
    try {
      const raw = await AsyncStorage.getItem(K.budgets);
      return raw ? (JSON.parse(raw) as BudgetUse[]) : null;
    } catch {
      return null;
    }
  },
  saveBudgets: (b: BudgetUse[]) => AsyncStorage.setItem(K.budgets, JSON.stringify(b)),

  async loadDesktop(): Promise<DesktopData | null> {
    try {
      const raw = await AsyncStorage.getItem(K.desktop);
      return raw ? (JSON.parse(raw) as DesktopData) : null;
    } catch {
      return null;
    }
  },
  saveDesktop: (d: DesktopData) => AsyncStorage.setItem(K.desktop, JSON.stringify(d)),
};
