import { useEffect, useState } from "react";
import { CategoryDot } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { suggestLimit } from "@/lib/analytics";
import { formatMoney, parseMoney, toInputString } from "@/lib/money";
import { useSetBudget } from "@/lib/mutations";
import type { Category } from "@/lib/types";

const OVERALL = "__overall";

export interface BudgetDialogState {
  /** Fixed target when editing or setting from a suggestion; undefined lets the user choose. */
  categoryId?: string | null;
  /** Display name of the fixed target ("Overall", "Food"). */
  label?: string;
  limitMinor?: number;
  avg3Minor?: number;
}

/** Set or change a monthly limit. Offers a suggestion from the last 3 months when there is one. */
export function BudgetDialog({
  state,
  onOpenChange,
  choices,
  allowOverall,
  avgFor,
}: {
  state: BudgetDialogState | null;
  onOpenChange: (open: boolean) => void;
  /** Expense categories that don't have a budget yet. */
  choices: Category[];
  allowOverall: boolean;
  avgFor: (categoryId: string | null) => number;
}) {
  const set = useSetBudget();
  const [target, setTarget] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [touched, setTouched] = useState(false);
  const fixed = state?.categoryId !== undefined;
  const editing = state?.limitMinor !== undefined;

  useEffect(() => {
    if (!state) return;
    const t = state.categoryId === undefined ? (allowOverall ? OVERALL : (choices[0]?.id ?? "")) : (state.categoryId ?? OVERALL);
    setTarget(t);
    setAmount(state.limitMinor !== undefined ? toInputString(state.limitMinor) : "");
    setTouched(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const categoryId = target === OVERALL ? null : target;
  const avg = state?.avg3Minor ?? (target ? avgFor(categoryId) : 0);
  const suggestion = avg > 0 ? suggestLimit(avg) : null;
  const limit = parseMoney(amount);
  const error = touched && (limit === null || limit <= 0) ? "Enter a monthly limit greater than 0." : null;
  const label = fixed ? (state?.label ?? "") : categoryId === null ? "Overall" : (choices.find((c) => c.id === categoryId)?.name ?? "");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (limit === null || limit <= 0 || !target) return;
    await set.mutateAsync({ categoryId, limitMinor: limit, label });
    onOpenChange(false);
  };

  return (
    <Dialog open={!!state} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editing ? `Change the ${label} limit` : fixed ? `Set a budget for ${label}` : "Set a monthly budget"}
            </DialogTitle>
            <DialogDescription className="text-xs">The limit applies every month. You'll see a warning from 90% of it.</DialogDescription>
          </DialogHeader>

          {!fixed && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="budget-target" className="text-xs font-normal text-muted-foreground">
                Budget for
              </Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger id="budget-target" className="h-[34px]">
                  <SelectValue placeholder="Choose…" />
                </SelectTrigger>
                <SelectContent>
                  {allowOverall && <SelectItem value={OVERALL}>Overall (all spending)</SelectItem>}
                  {choices.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      <CategoryDot color={c.color} />
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="budget-limit" className="text-xs font-normal text-muted-foreground">
              Monthly limit
            </Label>
            <div className="flex items-center gap-2">
              <span className="text-[13px] text-muted-foreground">LKR</span>
              <Input
                id="budget-limit"
                autoFocus
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="h-11 text-right text-[20px] font-semibold num"
                aria-invalid={!!error}
                aria-describedby="budget-hint"
              />
            </div>
            {error && (
              <p role="alert" className="text-[11px] text-destructive">
                {error}
              </p>
            )}
            <p id="budget-hint" className="text-xs text-muted-foreground num">
              {avg > 0 ? (
                <>
                  You spent {formatMoney(avg)} a month on average over the last 3 months.{" "}
                  {suggestion && (
                    <button type="button" className="text-brand hover:underline" onClick={() => setAmount(toInputString(suggestion))}>
                      Use {formatMoney(suggestion)}
                    </button>
                  )}
                </>
              ) : (
                "No spending here in the last 3 months."
              )}
            </p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={set.isPending || !target}>
              {editing ? "Save limit" : "Set budget"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
