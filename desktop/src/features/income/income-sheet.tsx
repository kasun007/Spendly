import { zodResolver } from "@hookform/resolvers/zod";
import { format, isValid, parse } from "date-fns";
import { useEffect, useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { CategoryDot, ShortcutHint } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, toISO } from "@/lib/dates";
import { parseMoney, toInputString } from "@/lib/money";
import { useSaveIncome } from "@/lib/mutations";
import { useCategories, useSettings } from "@/lib/queries";
import type { Income } from "@/lib/types";

const schema = z.object({
  amount: z
    .string()
    .trim()
    .min(1, "Enter an amount")
    .refine((s) => {
      const v = parseMoney(s);
      return v !== null && v > 0;
    }, "Enter an amount greater than 0, with up to 2 decimals"),
  source: z.string().trim().min(1, "Enter who paid you").max(120),
  date: z
    .string()
    .trim()
    .refine((s) => isValid(parse(s, "dd/MM/yyyy", new Date())), "Use DD/MM/YYYY"),
  categoryId: z.string().min(1, "Choose a category"),
  note: z.string().max(500),
});
type FormValues = z.infer<typeof schema>;

const LAST_CATEGORY = "spendly.lastIncomeCategory";

/** Add or edit an income entry (FR-06). `editing` undefined = closed, null = new entry. */
export function IncomeSheet({ editing, sources, onClose }: { editing: Income | null | undefined; sources: string[]; onClose: () => void }) {
  const open = editing !== undefined;
  const { data: categories = [] } = useCategories();
  const save = useSaveIncome();
  const { data: settings } = useSettings();
  const { register, handleSubmit, control, reset, formState } = useForm<FormValues>({ resolver: zodResolver(schema), mode: "onTouched" });
  const incomeCategories = useMemo(
    () => categories.filter((c) => c.kind === "income" && (!c.archived || c.id === editing?.categoryId)),
    [categories, editing],
  );

  useEffect(() => {
    if (!open) return;
    reset(
      editing
        ? { amount: toInputString(editing.amountMinor), source: editing.source, date: formatDate(editing.date), categoryId: editing.categoryId, note: editing.note ?? "" }
        : {
            amount: "",
            source: "",
            date: format(new Date(), "dd/MM/yyyy"),
            categoryId: localStorage.getItem(LAST_CATEGORY) ?? incomeCategories[0]?.id ?? "",
            note: "",
          },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing, reset]);

  const onSubmit = handleSubmit(async (v) => {
    localStorage.setItem(LAST_CATEGORY, v.categoryId);
    await save.mutateAsync({
      id: editing?.id,
      input: {
        amountMinor: parseMoney(v.amount)!,
        source: v.source.trim(),
        date: toISO(parse(v.date, "dd/MM/yyyy", new Date())),
        categoryId: v.categoryId,
        currency: editing?.currency ?? settings?.currency ?? "LKR",
        note: v.note.trim() || undefined,
      },
    });
    onClose();
  });
  const err = formState.errors;

  return (
    <Sheet open={open} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="w-[440px] gap-0 bg-card sm:max-w-[440px]">
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle className="text-sm font-semibold">{editing ? "Edit income" : "New income"}</SheetTitle>
          <SheetDescription className="text-xs">Client payments, salary, refunds and anything else coming in.</SheetDescription>
        </SheetHeader>
        <form
          id="income-form"
          onSubmit={onSubmit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void onSubmit();
          }}
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-5"
          noValidate
        >
          <Field label="Amount" htmlFor="income-amount" error={err.amount?.message}>
            <div className="flex items-center gap-2">
              <span className="text-[13px] text-muted-foreground">{editing?.currency ?? settings?.currency ?? "LKR"}</span>
              <Input
                id="income-amount"
                inputMode="decimal"
                autoFocus
                placeholder="0.00"
                autoComplete="off"
                className="h-11 text-right text-[22px] font-semibold num"
                aria-invalid={!!err.amount}
                {...register("amount")}
              />
            </div>
          </Field>
          <Field label="From" htmlFor="income-source" error={err.source?.message}>
            <Input id="income-source" list="income-sources" autoComplete="off" className="h-[34px]" aria-invalid={!!err.source} {...register("source")} />
            <datalist id="income-sources">
              {sources.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </Field>
          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Date" htmlFor="income-date" error={err.date?.message}>
              <Input id="income-date" placeholder="DD/MM/YYYY" className="h-[34px] num" aria-invalid={!!err.date} {...register("date")} />
            </Field>
            <Field label="Category" htmlFor="income-category" error={err.categoryId?.message}>
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="income-category" className="h-[34px] w-full">
                      <SelectValue placeholder="Choose…" />
                    </SelectTrigger>
                    <SelectContent>
                      {incomeCategories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          <CategoryDot color={c.color} />
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
          </div>
          <Field label="Note" htmlFor="income-note" error={err.note?.message}>
            <Textarea id="income-note" rows={3} className="resize-none" placeholder="Invoice number, project…" {...register("note")} />
          </Field>
        </form>
        <SheetFooter className="flex-row justify-end gap-2 border-t px-6 py-3">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="income-form" disabled={save.isPending}>
            {editing ? "Save changes" : "Add income"}
            <ShortcutHint keys="mod+enter" />
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, htmlFor, error, children }: { label: string; htmlFor?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={htmlFor} className="text-xs font-normal text-muted-foreground">
        {label}
      </Label>
      {children}
      {error && (
        <p role="alert" className="text-[11px] text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
