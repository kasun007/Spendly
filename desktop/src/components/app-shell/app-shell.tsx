import { Outlet, useNavigate } from "react-router";
import { toast } from "sonner";
import { NAV } from "@/app/nav";
import { useUi } from "@/app/ui-state";
import { useHotkey } from "@/hooks/use-hotkeys";
import { useTheme } from "@/hooks/use-theme";
import { CommandPalette } from "./command-palette";
import { Header } from "./header";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { Sidebar } from "./sidebar";
import { ExpenseSheet } from "@/features/expenses/expense-sheet";
import { GlobalDropzone } from "@/features/scanner/global-dropzone";
import { useMobileEvents } from "@/features/mobile/use-mobile-events";

export function AppShell() {
  useMobileEvents();
  return (
    <div className="flex h-screen overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header />
        <main className="min-w-0 flex-1 overflow-auto">
          <Outlet />
        </main>
      </div>
      <GlobalHotkeys />
      <CommandPalette />
      <ShortcutsDialog />
      <ExpenseSheet />
      <GlobalDropzone />
    </div>
  );
}

function GlobalHotkeys() {
  const navigate = useNavigate();
  const { setPaletteOpen, setShortcutsOpen, openNewExpense, paletteOpen } = useUi();
  const { toggle } = useTheme();

  useHotkey("mod+k", () => setPaletteOpen(!paletteOpen), { allowInInputs: true });
  useHotkey("mod+shift+l", toggle, { allowInInputs: true });
  useHotkey("?", () => setShortcutsOpen(true));
  useHotkey("n", openNewExpense);
  useHotkey("s", () => navigate("/scanner"));
  useHotkey("i", () => toast("Income entry arrives in milestone M2."));

  return (
    <>
      {NAV.map((n) => (
        <NavHotkey key={n.to} keys={n.keys} to={n.to} />
      ))}
    </>
  );
}

function NavHotkey({ keys, to }: { keys: string; to: string }) {
  const navigate = useNavigate();
  useHotkey(keys, () => navigate(to), { allowInInputs: keys.startsWith("mod") });
  return null;
}
