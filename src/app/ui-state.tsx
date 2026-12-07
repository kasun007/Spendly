import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import type { Expense } from "@/lib/types";

/** App-wide overlay state: command palette, shortcuts sheet and the add/edit expense sheet. */
interface UiState {
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  shortcutsOpen: boolean;
  setShortcutsOpen: (open: boolean) => void;
  expenseSheet: { open: boolean; editing?: Expense };
  openNewExpense: () => void;
  openEditExpense: (e: Expense) => void;
  closeExpenseSheet: () => void;
}

const Ctx = createContext<UiState | null>(null);

export function UiStateProvider({ children }: { children: ReactNode }) {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [expenseSheet, setExpenseSheet] = useState<UiState["expenseSheet"]>({ open: false });

  const openNewExpense = useCallback(() => setExpenseSheet({ open: true }), []);
  const openEditExpense = useCallback((editing: Expense) => setExpenseSheet({ open: true, editing }), []);
  const closeExpenseSheet = useCallback(() => setExpenseSheet((s) => ({ ...s, open: false })), []);

  const value = useMemo(
    () => ({
      paletteOpen,
      setPaletteOpen,
      shortcutsOpen,
      setShortcutsOpen,
      expenseSheet,
      openNewExpense,
      openEditExpense,
      closeExpenseSheet,
    }),
    [paletteOpen, shortcutsOpen, expenseSheet, openNewExpense, openEditExpense, closeExpenseSheet],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useUi() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useUi must be used inside UiStateProvider");
  return ctx;
}

/** True while any modal overlay is open, so page-level single-key shortcuts can stand down. */
export function useOverlayOpen() {
  const { paletteOpen, shortcutsOpen, expenseSheet } = useUi();
  return paletteOpen || shortcutsOpen || expenseSheet.open;
}
