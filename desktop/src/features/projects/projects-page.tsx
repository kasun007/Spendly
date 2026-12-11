import { useMutation, useQuery } from "@tanstack/react-query";
import { Check, ChevronDown, FolderKanban, Smartphone } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { CategoryLabel, EmptyState, ErrorState, PageTitle } from "@/components/common";
import { Button } from "@/components/ui/button";
import { budgetStatus } from "@/lib/analytics";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { isTauri, mobile, type ProjectDetail } from "@/lib/mobile";
import { quickToExpense } from "@/lib/mobile-inbox";
import { formatMoney, percentOf, sumMinor } from "@/lib/money";
import { useApprovePhoneDraft, useDeleteExpenses, useInvalidateData } from "@/lib/mutations";
import type { QuickExpense } from "@shared/src/mobile-api";
import { cn } from "@/lib/utils";
import { PhotoButton } from "@/features/mobile/photo-button";

const STATUS_LABEL: Record<string, string> = { draft: "Waiting", accepted: "Approved", discarded: "Discarded" };

/** Projects created on paired phones; their expenses wait here for approval. */
export function ProjectsPage() {
  const desktop = isTauri();
  const { data, error, isPending, refetch } = useQuery({ queryKey: ["mobile", "projects"], queryFn: mobile.projects, enabled: desktop });

  useEffect(() => {
    document.title = "Projects · Spendly";
    return () => {
      document.title = "Spendly";
    };
  }, []);

  const projects = data ?? [];
  const waiting = projects.flatMap((p) => p.expenses.filter((e) => e.status === "draft"));

  return (
    <div className="mx-auto flex max-w-[1360px] flex-col gap-5 px-7 pt-6 pb-10">
      <PageTitle
        title="Projects"
        summary={
          desktop && data
            ? `${projects.length} project${projects.length === 1 ? "" : "s"} from your phones${waiting.length ? ` · ${waiting.length} expense${waiting.length === 1 ? "" : "s"} waiting for approval (${formatMoney(sumMinor(waiting.map((w) => w.amountMinor)))})` : ""}`
            : " "
        }
      />
      {!desktop ? (
        <EmptyState icon={FolderKanban} title="Projects come from the Spendly phone app" body="Open the desktop app to review projects pushed from your phone." />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : isPending ? (
        <div aria-busy="true" aria-label="Loading projects" className="h-40 rounded-xl border bg-card" />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={FolderKanban}
          title="No projects yet"
          body="On your phone, open Projects, create one (a trip, a renovation, an event) and add its expenses. Push it to this desktop to review and approve them here."
        />
      ) : (
        projects.map((p) => <ProjectCard key={p.id} project={p} />)
      )}
    </div>
  );
}

function ProjectCard({ project: p }: { project: ProjectDetail }) {
  const waiting = p.expenses.filter((e) => e.status === "draft");
  const approved = p.expenses.filter((e) => e.status === "accepted");
  const [open, setOpen] = useState(waiting.length > 0);
  const approveOne = useApprovePhoneDraft();
  const discard = useDeleteExpenses();
  const invalidate = useInvalidateData();

  const toExpense = (q: QuickExpense) => quickToExpense(q, "", p.name);
  const approveAll = useMutation({
    mutationFn: async () => {
      let done = 0;
      for (const q of waiting) {
        await api.updateExpense(toExpense(q).id, { status: "paid" });
        done += 1;
      }
      return done;
    },
    onSuccess: async (n) => {
      await invalidate();
      toast(`Approved ${n} expense${n === 1 ? "" : "s"} from ${p.name}`, { description: formatMoney(sumMinor(waiting.map((w) => w.amountMinor))) });
    },
    onError: async (e) => {
      await invalidate();
      toast.error("Some expenses couldn't be approved.", { description: String((e as { message?: string }).message ?? e) });
    },
  });

  const spent = sumMinor(approved.map((e) => e.amountMinor));
  const pending = sumMinor(waiting.map((e) => e.amountMinor));
  const rows = useMemo(() => [...p.expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)), [p.expenses]);

  return (
    <section aria-label={p.name} className="rounded-xl border bg-card">
      <header className="flex flex-wrap items-start gap-3 px-5 pt-4 pb-3">
        <button className="flex min-w-0 flex-1 items-start gap-2 text-left" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <ChevronDown className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", !open && "-rotate-90")} aria-hidden />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold">{p.name}</span>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Smartphone className="size-3" aria-hidden />
              {p.deviceName} · updated {formatDate(p.updatedAt.slice(0, 10))}
              {p.note && ` · ${p.note}`}
            </span>
          </span>
        </button>
        {waiting.length > 0 && (
          <Button size="sm" className="h-8" disabled={approveAll.isPending} onClick={() => approveAll.mutate()}>
            <Check className="size-4" aria-hidden />
            Approve all {waiting.length}
          </Button>
        )}
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3 px-5 pb-4 text-[13px]">
        <Stat label="Waiting for approval" value={formatMoney(pending)} detail={`${waiting.length} expense${waiting.length === 1 ? "" : "s"}`} tone={waiting.length ? "warning" : undefined} />
        <Stat label="Approved" value={formatMoney(spent)} detail={`${approved.length} in Expenses`} />
        {p.budgetMinor ? <BudgetStat budget={p.budgetMinor} approved={spent} pending={pending} /> : <Stat label="Budget" value="None" detail="Set on the phone" />}
      </div>

      {open && (
        <table className="w-full border-t text-[13px]">
          <thead className="bg-sidebar text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="w-[110px] px-5 py-2 font-medium">Date</th>
              <th scope="col" className="px-3 py-2 font-medium">Vendor</th>
              <th scope="col" className="w-[170px] px-3 py-2 font-medium">Category</th>
              <th scope="col" className="w-[130px] px-3 py-2 text-right font-medium">Amount</th>
              <th scope="col" className="w-[200px] px-5 py-2 text-right font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.id} className={cn("border-t", q.status === "discarded" && "text-muted-foreground")}>
                <td className="px-5 py-2.5 num">{formatDate(q.date)}</td>
                <td className="max-w-[260px] px-3 py-2.5">
                  <div className="flex items-center gap-1">
                    <span className={cn("truncate font-medium", q.status === "discarded" && "line-through", !q.vendor.trim() && "text-muted-foreground")}>{q.vendor.trim() || q.note || "No vendor"}</span>
                    {q.photoId && <PhotoButton receiptId={q.photoId} label={`${q.vendor.trim() || q.note || "No vendor"} · ${formatMoney(q.amountMinor)}`} />}
                  </div>
                  {q.note && <div className="truncate text-xs text-muted-foreground">{q.note}</div>}
                </td>
                <td className="px-3 py-2.5">
                  <CategoryLabel id={q.categoryId} />
                </td>
                <td className="px-3 py-2.5 text-right font-medium num">{formatMoney(q.amountMinor)}</td>
                <td className="px-5 py-2 text-right">
                  {q.status === "draft" ? (
                    <span className="inline-flex gap-1.5">
                      <Button size="sm" className="h-7 px-2.5 text-xs" disabled={approveOne.isPending || approveAll.isPending} onClick={() => approveOne.mutate(toExpense(q))}>
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs"
                        aria-label={`Discard ${q.vendor.trim() || q.note || "this expense"}`}
                        disabled={discard.isPending || approveAll.isPending}
                        onClick={() => discard.mutate([toExpense(q).id])}
                      >
                        Discard
                      </Button>
                    </span>
                  ) : (
                    <span className={cn("text-xs", q.status === "accepted" ? "text-foreground" : "text-muted-foreground")}>
                      {STATUS_LABEL[q.status] ?? q.status}
                      {q.expenseNumber && <span className="ml-1 text-muted-foreground num">· {q.expenseNumber}</span>}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="px-5 py-6 text-center text-muted-foreground">
                  No expenses pushed yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Stat({ label, value, detail, tone }: { label: string; value: string; detail: string; tone?: "warning" }) {
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2.5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 font-semibold num", tone === "warning" && "text-warning")}>{value}</div>
      <div className="text-xs text-muted-foreground">{detail}</div>
    </div>
  );
}

function BudgetStat({ budget, approved, pending }: { budget: number; approved: number; pending: number }) {
  const total = approved + pending;
  const status = budgetStatus(total, budget);
  const pct = percentOf(total, budget);
  return (
    <div className="rounded-lg bg-muted/60 px-3 py-2.5">
      <div className="text-xs text-muted-foreground">Budget {formatMoney(budget)}</div>
      <div className={cn("mt-0.5 font-semibold num", status === "over" ? "text-destructive" : status === "near" ? "text-warning" : undefined)}>
        {status === "over" ? `Over by ${formatMoney(total - budget)}` : `${formatMoney(budget - total)} left`}
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-background" role="progressbar" aria-label="Project budget used" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
        <div
          className={cn("h-full rounded-full", status === "over" ? "bg-destructive" : status === "near" ? "bg-warning" : "bg-brand")}
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
      <div className="mt-1 text-[11px] text-muted-foreground">Includes expenses waiting for approval</div>
    </div>
  );
}
