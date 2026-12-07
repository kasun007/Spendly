import { Moon, Search, Sun } from "lucide-react";
import { useLocation } from "react-router";
import { navFor } from "@/app/nav";
import { useUi } from "@/app/ui-state";
import { Kbd } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useTheme } from "@/hooks/use-theme";

export function Header() {
  const { pathname } = useLocation();
  const { setPaletteOpen } = useUi();
  const { resolved, toggle } = useTheme();
  const current = navFor(pathname);
  const sub = pathname.startsWith("/scanner/review") ? "Review" : null;

  return (
    <header className="flex h-14 shrink-0 items-center gap-2.5 border-b px-7">
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px]">
        <span className="text-muted-foreground">Spendly</span>
        <span className="text-muted-foreground/60">/</span>
        {sub ? (
          <>
            <span className="text-muted-foreground">{current.label}</span>
            <span className="text-muted-foreground/60">/</span>
            <span className="font-medium">{sub}</span>
          </>
        ) : (
          <span className="font-medium">{current.label}</span>
        )}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="flex h-8 w-[280px] items-center gap-2 rounded-md border bg-card px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-muted max-md:w-auto"
        >
          <Search className="size-3.5" strokeWidth={1.8} aria-hidden />
          <span className="max-md:sr-only">Search or jump to…</span>
          <Kbd keys="mod+k" className="ml-auto max-md:hidden" />
        </button>
        <Button
          variant="ghost"
          size="icon"
          className="size-8"
          onClick={toggle}
          aria-label={resolved === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          title="Toggle theme"
        >
          {resolved === "dark" ? <Sun className="size-4" strokeWidth={1.8} /> : <Moon className="size-4" strokeWidth={1.8} />}
        </Button>
      </div>
    </header>
  );
}
