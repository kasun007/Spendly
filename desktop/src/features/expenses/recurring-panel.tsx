import { useMutation, useQuery } from "@tanstack/react-query";
import { Pause, Play, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CategoryLabel } from "@/components/common";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/dates";
import { formatMoney } from "@/lib/money";
import { useInvalidateData } from "@/lib/mutations";
import type { RecurringRule } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Recurring expenses (Expenses › Recurring): what repeats, when it's next due, pause or delete. */
export function RecurringPanel() {
  const { data: rules = [] } = useQuery({ queryKey: ["recurring"], queryFn: api.listRecurring });
  const invalidate = useInvalidateData();
  const save = useMutation({
    mutationFn: (r: RecurringRule) => api.saveRecurring(r),
    onSuccess: async (r) => {
      await invalidate();
      toast(r.active ? `Resumed ${r.vendorName}` : `Paused ${r.vendorName}`);
    },
  });
  const remove = useMutation({
    mutationFn: (r: RecurringRule) => api.deleteRecurring(r.id),
    onSuccess: async (_, r) => {
      await invalidate();
      toast(`Stopped repeating ${r.vendorName}`, { description: "Expenses already created stay." });
    },
  });

  if (!rules.length) {
    return (
      <p className="rounded-xl border border-dashed px-4 py-3 text-[13px] text-muted-foreground">
        <Repeat className="mr-1.5 inline size-3.5" aria-hidden />
        To make an expense repeat, choose <span className="font-medium text-foreground">Repeat: every week or every month</span> when you add it. A draft is created each
        time it's due.
      </p>
    );
  }
  return (
    <section aria-labelledby="recurring-rules" className="rounded-xl border bg-card">
      <h2 id="recurring-rules" className="px-4 pt-3 text-[13px] font-semibold">
        Repeating expenses
      </h2>
      <ul className="p-2">
        {rules.map((r) => (
          <li key={r.id} className={cn("flex flex-wrap items-center gap-3 rounded-lg px-2 py-2 text-[13px]", !r.active && "opacity-60")}>
            <Repeat className="size-4 text-muted-foreground" aria-hidden />
            <span className="min-w-[160px] flex-1 truncate font-medium">{r.vendorName}</span>
            <span className="w-[160px]">
              <CategoryLabel id={r.categoryId} />
            </span>
            <span className="w-[110px] text-muted-foreground">{r.frequency === "weekly" ? "Every week" : "Every month"}</span>
            <span className="w-[150px] text-muted-foreground num">{r.active ? `Next ${formatDate(r.nextDate)}` : "Paused"}</span>
            <span className="w-[120px] text-right font-medium num">{formatMoney(r.amountMinor, r.currency)}</span>
            <span className="flex gap-1">
              <Button variant="ghost" size="icon" className="size-7" aria-label={`${r.active ? "Pause" : "Resume"} ${r.vendorName}`} onClick={() => save.mutate({ ...r, active: !r.active })}>
                {r.active ? <Pause className="size-4" /> : <Play className="size-4" />}
              </Button>
              <Button variant="ghost" size="icon" className="size-7 text-destructive hover:text-destructive" aria-label={`Stop repeating ${r.vendorName}`} onClick={() => remove.mutate(r)}>
                <Trash2 className="size-4" />
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
