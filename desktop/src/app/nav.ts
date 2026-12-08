import type { LucideIcon } from "lucide-react";
import { ChartColumn, FolderKanban, HandCoins, LayoutDashboard, PiggyBank, Receipt, ScanLine, Settings, Smartphone, Store, Tags } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Hotkey string for useHotkey, e.g. "g d" */
  keys: string;
}

export const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, keys: "g d" },
  { to: "/expenses", label: "Expenses", icon: Receipt, keys: "g e" },
  { to: "/income", label: "Income", icon: HandCoins, keys: "g i" },
  { to: "/projects", label: "Projects", icon: FolderKanban, keys: "g o" },
  { to: "/scanner", label: "Receipt Scanner", icon: ScanLine, keys: "g r" },
  { to: "/budgets", label: "Budgets", icon: PiggyBank, keys: "g b" },
  { to: "/vendors", label: "Vendors", icon: Store, keys: "g v" },
  { to: "/categories", label: "Categories", icon: Tags, keys: "g c" },
  { to: "/reports", label: "Reports", icon: ChartColumn, keys: "g p" },
  { to: "/mobile", label: "Mobile Devices", icon: Smartphone, keys: "g m" },
  { to: "/settings", label: "Settings", icon: Settings, keys: "mod+," },
];

export function navFor(pathname: string): NavItem {
  if (pathname === "/") return NAV[0];
  return NAV.slice(1).find((n) => pathname.startsWith(n.to)) ?? NAV[0];
}
