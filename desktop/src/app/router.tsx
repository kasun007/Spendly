import { ChartColumn, HandCoins, PiggyBank, ScanText, Store, Tags } from "lucide-react";
import { createHashRouter } from "react-router";
import { AppShell } from "@/components/app-shell/app-shell";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { ExpensesPage } from "@/features/expenses/expenses-page";
import { MobilePage } from "@/features/mobile/mobile-page";
import { PlaceholderPage } from "@/features/placeholder/placeholder-page";
import { ReviewPage } from "@/features/scanner/review-page";
import { ScannerPage } from "@/features/scanner/scanner-page";
import { SettingsPage } from "@/features/settings/settings-page";

/**
 * Hash routing: the Tauri webview loads index.html from disk, so deep links must not
 * depend on server-side rewrites.
 */
export const router = createHashRouter([
  {
    element: <AppShell />,
    children: [
      {
        index: true,
        element: <DashboardPage />,
      },
      {
        path: "expenses",
        element: <ExpensesPage />,
      },
      {
        path: "income",
        element: <PlaceholderPage title="Income" icon={HandCoins} milestone="M2" body="Record client payments and other income, with the same table and filters as Expenses." />,
      },
      { path: "scanner", element: <ScannerPage /> },
      {
        path: "scanner/review/:receiptId",
        element: <ReviewPage />,
      },
      {
        path: "budgets",
        element: <PlaceholderPage title="Budgets" icon={PiggyBank} milestone="M4" body="Set monthly limits overall and per category. Progress already shows on the dashboard." />,
      },
      {
        path: "vendors",
        element: <PlaceholderPage title="Vendors" icon={Store} milestone="M2" body="See spend and receipt counts per vendor, and merge duplicates." />,
      },
      {
        path: "categories",
        element: <PlaceholderPage title="Categories" icon={Tags} milestone="M2" body="Create, rename, recolour and archive categories." />,
      },
      {
        path: "reports",
        element: <PlaceholderPage title="Reports" icon={ChartColumn} milestone="M4" body="Trends by month, category and vendor, with CSV and PDF export." />,
      },
      { path: "mobile", element: <MobilePage /> },
      { path: "settings", element: <SettingsPage /> },
      {
        path: "*",
        element: <PlaceholderPage title="Not found" icon={ScanText} milestone="no milestone" body="This page doesn't exist." />,
      },
    ],
  },
]);
