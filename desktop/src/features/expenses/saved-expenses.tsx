import { useMutation, useQuery } from "@tanstack/react-query";
import { Bookmark, X } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { formatMoney } from "@/lib/money";
import { useInvalidateData } from "@/lib/mutations";
import type { ExpenseTemplate } from "@/lib/types";

export const useTemplates = () => useQuery({ queryKey: ["templates"], queryFn: api.listTemplates });

/** One-click buttons for saved expenses (e.g. Rent) that fill in the new-expense form. */
export function SavedExpenses({ onPick }: { onPick: (t: ExpenseTemplate) => void }) {
  const { data: templates = [] } = useTemplates();
  const invalidate = useInvalidateData();
  const remove = useMutation({
    mutationFn: (t: ExpenseTemplate) => api.deleteTemplate(t.id).then(() => t),
    onSuccess: async (t) => {
      await invalidate();
      toast(`Removed ${t.name} from saved expenses`, {
        action: { label: "Undo", onClick: () => void api.saveTemplate(t).then(invalidate) },
      });
    },
  });
  if (!templates.length) return null;
  return (
    <section aria-label="Saved expenses" className="flex flex-col gap-1.5">
      <h3 className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Bookmark className="size-3.5" aria-hidden />
        Saved expenses
      </h3>
      <div className="flex flex-wrap gap-1.5">
        {templates.map((t) => (
          <span key={t.id} className="group inline-flex items-center rounded-full border bg-card text-[13px] hover:border-brand/50 hover:bg-brand-soft/50">
            <button type="button" onClick={() => onPick(t)} className="flex items-center gap-1.5 py-1 pr-1 pl-3" title={`Fill in ${t.name}`}>
              <span className="font-medium">{t.name}</span>
              <span className="text-muted-foreground num">{formatMoney(t.amountMinor, t.currency)}</span>
            </button>
            <button
              type="button"
              aria-label={`Remove ${t.name} from saved expenses`}
              onClick={() => remove.mutate(t)}
              className="mr-1 rounded-full p-1 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100"
            >
              <X className="size-3" />
            </button>
          </span>
        ))}
      </div>
    </section>
  );
}
