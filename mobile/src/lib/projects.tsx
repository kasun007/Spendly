import * as Crypto from "expo-crypto";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { needsPush, projectExpenseStatus, projectTotals, type LocalProject, type ProjectExpense, type ProjectExpenseStatus, type ProjectTotals } from "./core";
import { useConnection } from "./connection";
import { deleteLocal } from "./photos";
import { useQueue } from "./queue";
import { storage } from "./storage";

/**
 * Projects live on the phone: create them and add expenses offline. Nothing is sent until the
 * user pushes the project; then the project and its new expenses go through the upload queue,
 * and the desktop decides what becomes a real expense.
 */

interface ProjectsCtx {
  projects: LocalProject[];
  expensesOf: (projectId: string) => ProjectExpense[];
  statusOf: (e: ProjectExpense) => ProjectExpenseStatus;
  totalsOf: (p: LocalProject) => ProjectTotals;
  canPush: (p: LocalProject) => boolean;
  create: (input: { name: string; budgetMinor: number | null; note: string | null }) => string;
  update: (clientId: string, input: { name: string; budgetMinor: number | null; note: string | null }) => void;
  /** Removes the project from this phone. Anything already on the desktop stays there. */
  remove: (clientId: string) => void;
  addExpense: (projectId: string, e: Omit<ProjectExpense, "clientId" | "projectId" | "createdAt" | "pushed">) => void;
  /** Only expenses that haven't been pushed can be changed or removed. */
  updateExpense: (clientId: string, fields: Partial<Omit<ProjectExpense, "clientId" | "projectId" | "createdAt" | "pushed">>) => void;
  removeExpense: (clientId: string) => void;
  /** Every project expense, for looking one up by clientId. */
  allExpenses: ProjectExpense[];
  /** Queue the project and its unsent expenses for the desktop. Returns how many expenses were queued. */
  push: (clientId: string) => number;
}

const Ctx = createContext<ProjectsCtx | null>(null);

export function ProjectsProvider({ children }: { children: ReactNode }) {
  const conn = useConnection();
  const { items, enqueueProjectPush } = useQueue();
  const [data, setData] = useState<{ projects: LocalProject[]; expenses: ProjectExpense[] }>({ projects: [], expenses: [] });
  const ref = useRef(data);

  useEffect(() => {
    void storage.loadProjects().then((d) => {
      ref.current = d;
      setData(d);
    });
  }, []);

  const commit = useCallback((next: { projects: LocalProject[]; expenses: ProjectExpense[] }) => {
    ref.current = next;
    setData(next);
    void storage.saveProjects(next);
  }, []);

  const desktop = useMemo(() => Object.values(conn.quick).map((q) => ({ clientId: q.clientId, status: q.status })), [conn.quick]);
  const statusOf = useCallback((e: ProjectExpense) => projectExpenseStatus(e, items, desktop), [items, desktop]);
  const expensesOf = useCallback(
    (projectId: string) => data.expenses.filter((e) => e.projectId === projectId).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    [data.expenses],
  );

  const value = useMemo<ProjectsCtx>(
    () => ({
      projects: [...data.projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
      expensesOf,
      statusOf,
      totalsOf: (p) => projectTotals(p, expensesOf(p.clientId), statusOf),
      canPush: (p) => needsPush(p, expensesOf(p.clientId)),
      create: (input) => {
        const now = new Date().toISOString();
        const clientId = `proj-${Crypto.randomUUID()}`;
        commit({ ...ref.current, projects: [...ref.current.projects, { ...input, clientId, createdAt: now, updatedAt: now, pushedAt: null }] });
        return clientId;
      },
      update: (clientId, input) =>
        commit({
          ...ref.current,
          projects: ref.current.projects.map((p) => (p.clientId === clientId ? { ...p, ...input, updatedAt: new Date().toISOString() } : p)),
        }),
      remove: (clientId) => {
        ref.current.expenses.filter((e) => e.projectId === clientId && !e.pushed).forEach((e) => deleteLocal(e.photoUri));
        commit({ projects: ref.current.projects.filter((p) => p.clientId !== clientId), expenses: ref.current.expenses.filter((e) => e.projectId !== clientId) });
      },
      addExpense: (projectId, e) => {
        const now = new Date().toISOString();
        commit({
          projects: ref.current.projects.map((p) => (p.clientId === projectId ? { ...p, updatedAt: p.pushedAt && p.updatedAt <= p.pushedAt ? p.updatedAt : now } : p)),
          expenses: [...ref.current.expenses, { ...e, clientId: Crypto.randomUUID(), projectId, createdAt: now, pushed: false }],
        });
      },
      updateExpense: (clientId, fields) =>
        commit({ ...ref.current, expenses: ref.current.expenses.map((e) => (e.clientId === clientId && !e.pushed ? { ...e, ...fields } : e)) }),
      removeExpense: (clientId) => {
        const gone = ref.current.expenses.find((e) => e.clientId === clientId && !e.pushed);
        deleteLocal(gone?.photoUri);
        commit({ ...ref.current, expenses: ref.current.expenses.filter((e) => e.clientId !== clientId || e.pushed) });
      },
      allExpenses: data.expenses,
      push: (clientId) => {
        const project = ref.current.projects.find((p) => p.clientId === clientId);
        if (!project) return 0;
        const unsent = ref.current.expenses.filter((e) => e.projectId === clientId && !e.pushed);
        const queued = enqueueProjectPush(project, unsent);
        const ids = new Set(unsent.map((e) => e.clientId));
        const now = new Date().toISOString();
        commit({
          projects: ref.current.projects.map((p) => (p.clientId === clientId ? { ...p, pushedAt: now, updatedAt: p.updatedAt > now ? now : p.updatedAt } : p)),
          expenses: ref.current.expenses.map((e) => (ids.has(e.clientId) ? { ...e, pushed: true } : e)),
        });
        return queued;
      },
    }),
    [data.projects, data.expenses, expensesOf, statusOf, commit, enqueueProjectPush],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useProjects() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useProjects must be used inside ProjectsProvider");
  return ctx;
}
