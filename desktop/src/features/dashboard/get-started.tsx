import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Circle, FolderKanban, ReceiptText, Smartphone, X } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useUi } from "@/app/ui-state";
import { Button } from "@/components/ui/button";
import { inboxOrEmpty, isTauri, mobile } from "@/lib/mobile";
import { formatMoney, sumMinor } from "@/lib/money";
import { sampleDataOn } from "@/lib/sample-data";
import type { DashboardSummary } from "@/lib/types";
import { cn } from "@/lib/utils";

const DISMISS_KEY = "spendly.getStarted.dismissed";
const CATEGORIES_SEEN = "spendly.getStarted.categories";

/** First-run checklist, shown once sample data is removed until everything is done or it's dismissed. */
export function GetStarted({ data }: { data: DashboardSummary | undefined }) {
  const navigate = useNavigate();
  const { openNewExpense } = useUi();
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISS_KEY) === "1");
  const { data: devices = [] } = useQuery({ queryKey: ["mobile", "devices"], queryFn: mobile.devices, enabled: isTauri() });
  if (sampleDataOn() || dismissed || !data) return null;

  const items = [
    { done: data.recent.some((t) => t.kind === "expense"), label: "Add your first expense", hint: "By hand, or drop a receipt anywhere", action: openNewExpense },
    { done: data.budgets.length > 0, label: "Set a monthly budget", hint: "Overall or per category", action: () => navigate("/budgets") },
    { done: devices.length > 0, label: "Pair your phone", hint: "Capture receipts and expenses on the go", action: () => navigate("/mobile") },
    { done: data.recent.some((t) => t.kind === "income"), label: "Record income", hint: "To see your net balance", action: () => navigate("/income?new=1") },
    {
      done: localStorage.getItem(CATEGORIES_SEEN) === "1",
      label: "Check your categories",
      hint: "Rename or add your own",
      action: () => {
        localStorage.setItem(CATEGORIES_SEEN, "1");
        navigate("/categories");
      },
    },
  ];
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;

  return (
    <section aria-labelledby="get-started" className="rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="get-started" className="text-[15px] font-semibold">
            Get started
          </h2>
          <p className="text-xs text-muted-foreground num">
            {done} of {items.length} done
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-7"
          aria-label="Hide the getting started list"
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, "1");
            setDismissed(true);
          }}
        >
          <X className="size-4" />
        </Button>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
        <div className="h-full rounded-full bg-brand transition-[width]" style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((i) => (
          <li key={i.label}>
            <button
              onClick={i.action}
              disabled={i.done}
              className={cn(
                "flex w-full items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                i.done && "cursor-default opacity-60 hover:bg-transparent",
              )}
            >
              {i.done ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> : <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />}
              <span>
                <span className={cn("block text-[13px] font-medium", i.done && "line-through")}>
                  {i.label}
                  <span className="sr-only">{i.done ? " (done)" : ""}</span>
                </span>
                <span className="block text-xs text-muted-foreground">{i.hint}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Things waiting for the user: phone drafts, phone projects, receipts to review. */
export function WaitingForYou({ receiptsWaiting }: { receiptsWaiting: number }) {
  const { data: inbox } = useQuery({ queryKey: ["mobile", "inbox"], queryFn: inboxOrEmpty, enabled: isTauri() });
  const drafts = (inbox?.quickExpenses ?? []).filter((q) => !q.projectId);
  const projectDrafts = (inbox?.quickExpenses ?? []).filter((q) => q.projectId);
  const cards = [
    receiptsWaiting > 0 && {
      icon: ReceiptText,
      to: "/scanner",
      title: `${receiptsWaiting} receipt${receiptsWaiting === 1 ? "" : "s"} to review`,
      detail: "Check what was read, then approve",
    },
    drafts.length > 0 && {
      icon: Smartphone,
      to: "/expenses?view=drafts",
      title: `${drafts.length} expense${drafts.length === 1 ? "" : "s"} from your phone`,
      detail: `${formatMoney(sumMinor(drafts.map((d) => d.amountMinor)))} waiting for approval`,
    },
    projectDrafts.length > 0 && {
      icon: FolderKanban,
      to: "/projects",
      title: `${inbox!.projects.length} project${inbox!.projects.length === 1 ? "" : "s"} to review`,
      detail: `${projectDrafts.length} expense${projectDrafts.length === 1 ? "" : "s"} · ${formatMoney(sumMinor(projectDrafts.map((d) => d.amountMinor)))}`,
    },
  ].filter(Boolean) as { icon: typeof ReceiptText; to: string; title: string; detail: string }[];
  if (!cards.length) return null;
  return (
    <section aria-label="Waiting for you" className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3">
      {cards.map((c) => (
        <Link
          key={c.to}
          to={c.to}
          className="flex items-center gap-3 rounded-xl border border-brand/25 bg-brand-soft px-4 py-3 transition-colors hover:border-brand/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <c.icon className="size-5 shrink-0 text-brand" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate text-[13px] font-medium">{c.title}</span>
            <span className="block truncate text-xs text-muted-foreground num">{c.detail}</span>
          </span>
        </Link>
      ))}
    </section>
  );
}
