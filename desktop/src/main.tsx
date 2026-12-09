import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";
import ReactDOM from "react-dom/client";
import { RouterProvider } from "react-router";
import "@fontsource-variable/inter";
import "@/styles/globals.css";
import { router } from "@/app/router";
import { UiStateProvider } from "@/app/ui-state";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/hooks/use-theme";
import { initMockApi } from "@/lib/api.mock";

/** Fade out the splash in index.html once the app has painted, keeping it up briefly so it doesn't flicker. */
function hideSplash() {
  const el = document.getElementById("splash");
  if (!el) return;
  const wait = Math.max(0, 700 - performance.now());
  setTimeout(() => {
    el.classList.add("hide");
    el.addEventListener("transitionend", () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 600); // in case transitions are disabled
  }, wait);
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { refetchOnWindowFocus: false, retry: 1 },
  },
});

// Load saved expenses (behind the splash) before the first render.
void initMockApi().finally(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider>
          <TooltipProvider delayDuration={300}>
            <UiStateProvider>
              <RouterProvider router={router} />
            </UiStateProvider>
            <Toaster visibleToasts={3} />
          </TooltipProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </React.StrictMode>,
  );
  requestAnimationFrame(() => requestAnimationFrame(hideSplash));
});

