import { useMutation, useQuery } from "@tanstack/react-query";
import { Smartphone } from "lucide-react";
import { toast } from "sonner";
import { CategoryLabel } from "@/components/common";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { findOrCreateCategory, isNewCategoryId, newCategoryName } from "@/lib/categories";
import { formatDate } from "@/lib/dates";
import { inboxOrEmpty, isTauri, mobile } from "@/lib/mobile";
import { formatMoney } from "@/lib/money";
import { useInvalidateData } from "@/lib/mutations";
import type { CurrencyCode } from "@/lib/types";
import type { QuickIncome } from "@shared/src/mobile-api";

/** Income recorded on a paired phone, waiting to be approved into Income. */
export function PhoneIncome() {
  const { data } = useQuery({ queryKey: ["mobile", "inbox"], queryFn: inboxOrEmpty, enabled: isTauri() });
  const invalidate = useInvalidateData();
  const resolve = useMutation({
    mutationFn: async ({ draft, accept }: { draft: QuickIncome; accept: boolean }) => {
      if (accept) {
        // A category typed on the phone is created here (or matched by name) on approval.
        const categoryId = isNewCategoryId(draft.categoryId) ? (await findOrCreateCategory(newCategoryName(draft.categoryId), "income")).id : draft.categoryId;
        await api.createIncome({
          date: draft.date,
          source: draft.source,
          categoryId,
          amountMinor: draft.amountMinor,
          currency: (["LKR", "USD", "EUR", "GBP", "INR"].includes(draft.currency) ? draft.currency : "LKR") as CurrencyCode,
          note: draft.note ?? undefined,
          origin: { deviceId: draft.deviceId, kind: "income", id: draft.id },
        });
      }
      await mobile.resolveIncome(draft.id, accept);
      return { draft, accept };
    },
    onSuccess: async ({ draft, accept }) => {
      await invalidate();
      toast(accept ? `Added income from ${draft.source}` : `Discarded income from ${draft.source}`, { description: formatMoney(draft.amountMinor) });
    },
    onError: (e) => toast.error("Couldn't update this income.", { description: String((e as { message?: string }).message ?? e) }),
  });

  const drafts = data?.incomeDrafts ?? [];
  if (!drafts.length) return null;
  return (
    <section aria-labelledby="phone-income" className="rounded-xl border border-brand/25 bg-brand-soft/60">
      <h2 id="phone-income" className="flex items-center gap-2 px-4 pt-3 text-[13px] font-semibold">
        <Smartphone className="size-4 text-brand" aria-hidden />
        From your phone · {drafts.length} waiting for approval
      </h2>
      <ul className="p-2">
        {drafts.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-lg px-2 py-2 text-[13px] hover:bg-card/60">
            <span className="w-[90px] text-muted-foreground num">{formatDate(d.date)}</span>
            <span className="min-w-[160px] flex-1 truncate font-medium">{d.source}</span>
            <span className="w-[170px]">
              {isNewCategoryId(d.categoryId) ? (
                <span className="inline-flex min-w-0 items-center gap-2" title="Created when you approve">
                  <span className="truncate">{newCategoryName(d.categoryId)}</span>
                  <span className="rounded-full bg-brand-soft px-1.5 py-px text-[10px] font-medium text-brand">New</span>
                </span>
              ) : (
                <CategoryLabel id={d.categoryId} />
              )}
            </span>
            <span className="w-[140px] text-right font-medium text-success num">{formatMoney(d.amountMinor, d.currency as CurrencyCode)}</span>
            <span className="flex gap-1.5">
              <Button size="sm" className="h-7 px-2.5 text-xs" disabled={resolve.isPending} onClick={() => resolve.mutate({ draft: d, accept: true })}>
                Approve
              </Button>
              <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" disabled={resolve.isPending} onClick={() => resolve.mutate({ draft: d, accept: false })}>
                Discard
              </Button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
