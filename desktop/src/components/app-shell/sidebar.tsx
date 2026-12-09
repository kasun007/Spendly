import { useQuery } from "@tanstack/react-query";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useState } from "react";
import { NavLink } from "react-router";
import { NAV, NAV_GROUPS } from "@/app/nav";
import { keyLabel, useHotkey } from "@/hooks/use-hotkeys";
import { inboxOrEmpty, isTauri } from "@/lib/mobile";
import { rangeFor } from "@/lib/dates";
import { formatWhole, percentOf } from "@/lib/money";
import { useDashboard, useReceiptQueue, useSettings } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

const COLLAPSED_KEY = "spendly.sidebar.collapsed";

export function Sidebar() {
  const { data: settings } = useSettings();
  const { data: queue } = useReceiptQueue();
  const { data: inbox } = useQuery({ queryKey: ["mobile", "inbox"], queryFn: inboxOrEmpty, enabled: isTauri() });
  const currency = settings?.currency ?? "LKR";
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(COLLAPSED_KEY) === "1");
  const toggle = () =>
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
  useHotkey("mod+b", toggle);

  // What's waiting on each page, shown as a badge.
  const counts: Record<string, { n: number; label: string }> = {
    "/scanner": { n: queue?.length ?? 0, label: "new" },
    "/expenses": { n: (inbox?.quickExpenses ?? []).filter((q) => !q.projectId).length, label: "to approve" },
    "/projects": { n: inbox?.projects.length ?? 0, label: "to review" },
    "/income": { n: inbox?.incomeDrafts.length ?? 0, label: "to approve" },
  };
  const wide = collapsed ? "hidden" : "hidden min-[900px]:inline";

  return (
    <aside
      aria-label="Main navigation"
      className={cn("flex shrink-0 flex-col border-r bg-sidebar transition-[width] duration-150", collapsed ? "w-14" : "w-14 min-[900px]:w-[232px]")}
    >
      <div className={cn("flex h-14 items-center gap-2.5 px-3.5", !collapsed && "min-[900px]:px-4")}>
        <img src="/brand/mark.png" alt="" aria-hidden className="size-[28px] shrink-0 object-contain" draggable={false} />
        <span className={cn("text-[15px] font-semibold tracking-tight", wide)}>Spendly</span>
        <span className={cn("ml-auto rounded-sm border bg-card px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground", wide)}>{currency}</span>
      </div>

      <nav className={cn("flex flex-1 flex-col gap-0.5 overflow-y-auto px-2 pt-1", !collapsed && "min-[900px]:px-3")}>
        {NAV_GROUPS.map((g) => (
          <div key={g.id} role="group" aria-label={g.label ?? "Overview"} className="flex flex-col gap-0.5">
            {g.label && (
              <div className={cn("mt-3 mb-1 px-2.5 text-[11px] font-medium tracking-wide text-muted-foreground/80 uppercase", wide)}>{g.label}</div>
            )}
            {g.label && <div className={cn("my-2 h-px bg-border", collapsed ? "block" : "min-[900px]:hidden")} aria-hidden />}
            {NAV.filter((item) => item.group === g.id).map((item) => {
              const Icon = item.icon;
              const badge = counts[item.to];
              const n = badge?.n ?? 0;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === "/"}
                  title={n ? `${item.label} · ${n} ${badge.label}` : item.label}
                  aria-label={n ? `${item.label}, ${n} ${badge.label}` : undefined}
                  className={({ isActive }) =>
                    cn(
                      "group relative flex h-8 items-center gap-2.5 rounded-[7px] px-2.5 text-[13px] text-sidebar-foreground transition-colors hover:bg-muted",
                      collapsed ? "justify-center" : "justify-center min-[900px]:justify-start",
                      isActive && "bg-sidebar-accent font-medium text-foreground ring-1 ring-border hover:bg-sidebar-accent",
                    )
                  }
                >
                  <Icon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden />
                  <span className={cn("truncate", wide)}>{item.label}</span>
                  {n > 0 ? (
                    <>
                      <span className={cn("ml-auto rounded-full bg-brand-soft px-1.5 text-[11px] font-medium text-brand num", wide)}>
                        {n} {badge.label === "new" ? "new" : ""}
                      </span>
                      {/* Collapsed: a dot on the icon. */}
                      <span aria-hidden className={cn("absolute top-1 right-1 size-2 rounded-full bg-brand", collapsed ? "block" : "min-[900px]:hidden")} />
                    </>
                  ) : (
                    <span className={cn("ml-auto text-[11px] text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100", wide)}>
                      {keyLabel(item.keys).join(" ")}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      <button
        type="button"
        onClick={toggle}
        className={cn(
          "mx-2 mb-2 flex h-8 items-center gap-2.5 rounded-[7px] px-2.5 text-[12px] text-muted-foreground hover:bg-muted hover:text-foreground",
          collapsed ? "justify-center" : "justify-center min-[900px]:justify-start",
        )}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        title={`${collapsed ? "Expand" : "Collapse"} sidebar (${keyLabel("mod+b").join("")})`}
      >
        {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
        <span className={wide}>Collapse</span>
      </button>

      {!collapsed && <SidebarFooter />}
    </aside>
  );
}

function SidebarFooter() {
  const range = rangeFor("month");
  const { data } = useDashboard(range);
  const overall = data?.budgets.find((b) => b.categoryId === null);
  const pct = overall ? Math.min(100, percentOf(overall.spentMinor, overall.limitMinor)) : 0;
  const over = overall ? overall.spentMinor > overall.limitMinor : false;

  return (
    <div className="hidden border-t px-4 py-4 min-[900px]:block">
      {overall && (
        <div className="mb-3">
          <div className="mb-1.5 text-xs font-medium">{format(new Date(), "MMMM")} budget</div>
          <div
            className="h-1.5 overflow-hidden rounded-full bg-muted"
            role="progressbar"
            aria-valuenow={Math.round(pct)}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Monthly budget used"
          >
            <div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-brand")} style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-1.5 text-[11px] text-muted-foreground num">
            {data && overall ? `LKR ${formatWhole(overall.spentMinor)} of ${formatWhole(overall.limitMinor)}` : " "}
          </div>
        </div>
      )}
      <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="size-1.5 rounded-full bg-success" aria-hidden />
        Saved locally · Offline ready
      </div>
    </div>
  );
}
