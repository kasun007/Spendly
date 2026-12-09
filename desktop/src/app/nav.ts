import type { LucideIcon } from "lucide-react";
import { ChartColumn, FolderKanban, HandCoins, LayoutDashboard, PiggyBank, Receipt, ScanLine, Settings, Smartphone, Store, Tags } from "lucide-react";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Hotkey string for useHotkey, e.g. "g d" */
  keys: string;
  /** Sidebar section. */
  group: "main" | "money" | "planning" | "setup";
}

export const NAV_GROUPS: { id: NavItem["group"]; label: string | null }[] = [
  { id: "main", label: null },
  { id: "money", label: "Money" },
  { id: "planning", label: "Planning" },
  { id: "setup", label: "Setup" },
];

export const NAV: NavItem[] = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, keys: "g d", group: "main" },
  { to: "/expenses", label: "Expenses", icon: Receipt, keys: "g e", group: "money" },
  { to: "/income", label: "Income", icon: HandCoins, keys: "g i", group: "money" },
  { to: "/projects", label: "Projects", icon: FolderKanban, keys: "g o", group: "money" },
  { to: "/scanner", label: "Receipt Scanner", icon: ScanLine, keys: "g r", group: "money" },
  { to: "/budgets", label: "Budgets", icon: PiggyBank, keys: "g b", group: "planning" },
  { to: "/vendors", label: "Vendors", icon: Store, keys: "g v", group: "setup" },
  { to: "/categories", label: "Categories", icon: Tags, keys: "g c", group: "setup" },
  { to: "/reports", label: "Reports", icon: ChartColumn, keys: "g p", group: "planning" },
  { to: "/mobile", label: "Mobile Devices", icon: Smartphone, keys: "g m", group: "setup" },
  { to: "/settings", label: "Settings", icon: Settings, keys: "mod+,", group: "setup" },
];

export function navFor(pathname: string): NavItem {
  if (pathname === "/") return NAV[0];
  return NAV.slice(1).find((n) => pathname.startsWith(n.to)) ?? NAV[0];
}
