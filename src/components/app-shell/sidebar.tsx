import { NavLink } from "react-router";
import { NAV } from "@/app/nav";
import { keyLabel } from "@/hooks/use-hotkeys";
import { rangeFor } from "@/lib/dates";
import { formatWhole, percentOf } from "@/lib/money";
import { useDashboard, useReceiptQueue, useSettings } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { format } from "date-fns";

export function Sidebar() {
  const { data: settings } = useSettings();
  const { data: queue } = useReceiptQueue();
  const currency = settings?.currency ?? "LKR";

  return (
    <aside
      aria-label="Main navigation"
      className="flex w-14 shrink-0 flex-col border-r bg-sidebar min-[900px]:w-[232px]"
    >
      <div className="flex h-14 items-center gap-2.5 px-3.5 min-[900px]:px-4">
        <div className="grid size-[26px] shrink-0 place-items-center rounded-[7px] bg-foreground text-[13px] font-bold text-background">
          S
        </div>
        <span className="hidden text-[15px] font-semibold tracking-tight min-[900px]:inline">Spendly</span>
        <span className="ml-auto hidden rounded-sm border bg-card px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground min-[900px]:inline">
          {currency}
        </span>
      </div>

      <nav className="flex flex-1 flex-col gap-0.5 px-2 pt-2 min-[900px]:px-3">
        {NAV.map((item) => {
          const Icon = item.icon;
          const isScanner = item.to === "/scanner";
          const count = isScanner ? (queue?.length ?? 0) : 0;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              title={item.label}
              className={({ isActive }) =>
                cn(
                  "group flex h-8 items-center gap-2.5 rounded-[7px] px-2.5 text-[13px] text-sidebar-foreground transition-colors hover:bg-muted",
                  "justify-center min-[900px]:justify-start",
                  isActive && "bg-sidebar-accent font-medium text-foreground ring-1 ring-border hover:bg-sidebar-accent",
                )
              }
            >
              <Icon className="size-4 shrink-0" strokeWidth={1.8} aria-hidden />
              <span className="hidden truncate min-[900px]:inline">{item.label}</span>
              {count > 0 ? (
                <span className="ml-auto hidden rounded-full bg-brand-soft px-1.5 text-[11px] font-medium text-brand min-[900px]:inline">
                  {count} new
                </span>
              ) : (
                <span className="ml-auto hidden text-[11px] text-muted-foreground/70 opacity-0 transition-opacity group-hover:opacity-100 min-[900px]:inline">
                  {keyLabel(item.keys).join(" ")}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <SidebarFooter />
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
