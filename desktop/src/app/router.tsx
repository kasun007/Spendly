import { ScanText } from "lucide-react";
import { createHashRouter } from "react-router";
import { AppShell } from "@/components/app-shell/app-shell";
import { BudgetsPage } from "@/features/budgets/budgets-page";
import { CategoriesPage } from "@/features/categories/categories-page";
import { DashboardPage } from "@/features/dashboard/dashboard-page";
import { ExpensesPage } from "@/features/expenses/expenses-page";
import { IncomePage } from "@/features/income/income-page";
import { MobilePage } from "@/features/mobile/mobile-page";
import { PlaceholderPage } from "@/features/placeholder/placeholder-page";
import { ProjectsPage } from "@/features/projects/projects-page";
import { ReportsPage } from "@/features/reports/reports-page";
import { ReviewPage } from "@/features/scanner/review-page";
import { ScannerPage } from "@/features/scanner/scanner-page";
import { SettingsPage } from "@/features/settings/settings-page";
import { VendorsPage } from "@/features/vendors/vendors-page";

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
      { path: "income", element: <IncomePage /> },
      { path: "projects", element: <ProjectsPage /> },
      { path: "scanner", element: <ScannerPage /> },
      {
        path: "scanner/review/:receiptId",
        element: <ReviewPage />,
      },
      { path: "budgets", element: <BudgetsPage /> },
      { path: "vendors", element: <VendorsPage /> },
      { path: "categories", element: <CategoriesPage /> },
      { path: "reports", element: <ReportsPage /> },
      { path: "mobile", element: <MobilePage /> },
      { path: "settings", element: <SettingsPage /> },
      {
        path: "*",
        element: <PlaceholderPage title="Not found" icon={ScanText} milestone="no milestone" body="This page doesn't exist." />,
      },
    ],
  },
]);
