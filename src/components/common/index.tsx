import type { LucideIcon } from "lucide-react";
import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { keyLabel } from "@/hooks/use-hotkeys";
import { isApiError } from "@/lib/api";
import { formatAmount } from "@/lib/money";
import { useCategoryMap } from "@/lib/queries";
import type { Confidence, CurrencyCode, ExpenseStatus, Minor } from "@/lib/types";
import { cn } from "@/lib/utils";

/* ---------- Kbd ---------- */

export function Kbd({ keys, className }: { keys: string; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      {keyLabel(keys).map((k, i) => (
        <kbd key={i} className="kbd">
          {k}
        </kbd>
      ))}
    </span>
  );
}

/** Faded shortcut hint shown inside buttons: "N", "Ctrl ↵" */
export function ShortcutHint({ keys, className }: { keys: string; className?: string }) {
  return <span className={cn("ml-1 text-[11px] font-normal opacity-55", className)}>{keyLabel(keys).join(" ")}</span>;
}

/* ---------- Money ---------- */

export function Money({
  minor,
  currency,
  sign,
  className,
  currencyClassName,
}: {
  minor: Minor;
  currency?: CurrencyCode;
  sign?: "auto" | "always";
  className?: string;
  currencyClassName?: string;
}) {
  return (
    <span className={cn("num whitespace-nowrap", className)}>
      {currency && <span className={cn("mr-1 text-muted-foreground", currencyClassName)}>{currency}</span>}
      {formatAmount(minor, { sign })}
    </span>
  );
}

/* ---------- Category ---------- */

export function CategoryDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2 shrink-0 rounded-[2px]", className)} style={{ backgroundColor: color }} />;
}

export function CategoryLabel({ id, className }: { id: string; className?: string }) {
  const c = useCategoryMap().get(id);
  if (!c) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-2", className)}>
      <CategoryDot color={c.color} />
      <span className="truncate">{c.name}</span>
    </span>
  );
}

/* ---------- Status badge ---------- */

const STATUS: Record<ExpenseStatus, { label: string; cls: string }> = {
  paid: { label: "Paid", cls: "bg-muted text-muted-foreground" },
  unpaid: { label: "Unpaid", cls: "bg-warning-soft text-warning" },
  draft: { label: "Draft", cls: "bg-brand-soft text-brand" },
};

export function StatusBadge({ status }: { status: ExpenseStatus }) {
  const s = STATUS[status];
  return <span className={cn("inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium", s.cls)}>{s.label}</span>;
}

/* ---------- Confidence meter ---------- */

const CONF: Record<Confidence, { bars: number; label: string; warn: boolean }> = {
  high: { bars: 3, label: "High", warn: false },
  medium: { bars: 2, label: "Medium", warn: false },
  low: { bars: 1, label: "Low", warn: true },
  none: { bars: 0, label: "Not found", warn: true },
};

export function ConfidenceMeter({ level, className }: { level: Confidence; className?: string }) {
  const c = CONF[level];
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-[11px] font-medium", c.warn ? "text-warning" : "text-muted-foreground", className)}>
      <span className="inline-flex items-end gap-[2px]" aria-hidden>
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className={cn("h-2.5 w-1 rounded-[1px]", i < c.bars ? (c.warn ? "bg-warning" : "bg-foreground") : "bg-border")}
          />
        ))}
      </span>
      <span>
        <span className="sr-only">Confidence: </span>
        {c.label}
      </span>
    </span>
  );
}

/* ---------- Page header ---------- */

export function PageTitle({ title, summary, actions }: { title: ReactNode; summary?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-[22px] leading-7 font-semibold tracking-tight">{title}</h1>
        {summary && <p className="mt-1 text-[13px] text-muted-foreground num">{summary}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------- Empty & error states ---------- */

export function EmptyState({
  icon: Icon,
  title,
  body,
  actions,
  hint,
  className,
}: {
  icon: LucideIcon;
  title: string;
  body: ReactNode;
  actions?: ReactNode;
  hint?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-16 text-center", className)}>
      <Icon className="size-11 text-muted-foreground" strokeWidth={1.4} aria-hidden />
      <h2 className="mt-4 text-[15px] font-semibold">{title}</h2>
      <p className="mt-1.5 max-w-sm text-[13px] text-muted-foreground">{body}</p>
      {actions && <div className="mt-5 flex items-center gap-2">{actions}</div>}
      {hint && <p className="mt-3 text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function ErrorState({ error, onRetry, className }: { error: unknown; onRetry?: () => void; className?: string }) {
  const message = isApiError(error) ? error.message : "Something went wrong while loading this view.";
  const hint = isApiError(error) ? error.hint : error instanceof Error ? error.message : undefined;
  return (
    <Alert role="alert" className={cn("border-destructive/30", className)}>
      <AlertTriangle className="text-destructive" />
      <AlertTitle>{message}</AlertTitle>
      <AlertDescription>
        {hint && <p>{hint}</p>}
        {onRetry && (
          <Button variant="link" className="h-auto p-0 text-brand" onClick={onRetry}>
            Try again
          </Button>
        )}
      </AlertDescription>
    </Alert>
  );
}

/* ---------- Card ---------- */

export function Panel({
  title,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("rounded-xl border bg-card", className)}>
      {title && (
        <header className="flex items-center justify-between gap-3 px-[18px] pt-4">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </header>
      )}
      <div className={cn("p-[18px]", title && "pt-3", bodyClassName)}>{children}</div>
    </section>
  );
}
