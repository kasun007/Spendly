import { zodResolver } from "@hookform/resolvers/zod";
import { format, isValid, parse } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { nextOccurrence } from "@/lib/analytics";
import { api } from "@/lib/api";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { useUi } from "@/app/ui-state";
import { ShortcutHint } from "@/components/common";
import { CategorySelect } from "@/components/common/category-select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { formatDate, toISO } from "@/lib/dates";
import { convertToBase, formatMoney, parseMoney, toInputString } from "@/lib/money";
import { isMobileQuickId } from "@/lib/mobile-inbox";
import { useDeleteExpenses, useSaveExpense } from "@/lib/mutations";
import { useCategories, useSettings, useVendors } from "@/lib/queries";
import { PAYMENT_METHODS, type CurrencyCode, type Expense, type ExpenseStatus, type PaymentMethod } from "@/lib/types";

const CURRENCY_CODES: CurrencyCode[] = ["LKR", "USD", "EUR", "GBP", "INR"];
import { cn } from "@/lib/utils";
import { ItemsPanel } from "./items-panel";
import { SavedExpenses } from "./saved-expenses";

const schema = z.object({
  amount: z
    .string()
    .trim()
    .min(1, "Enter an amount")
    .refine((s) => {
      const v = parseMoney(s);
      return v !== null && v > 0;
    }, "Enter an amount greater than 0, with up to 2 decimals"),
  vendor: z.string().trim().max(120),
  date: z
    .string()
    .trim()
    .refine((s) => isValid(parse(s, "dd/MM/yyyy", new Date())), "Use DD/MM/YYYY"),
  description: z.string().trim().max(200),
  categoryId: z.string().min(1, "Choose a category"),
  paymentMethod: z.enum(PAYMENT_METHODS as [PaymentMethod, ...PaymentMethod[]]),
  status: z.enum(["paid", "unpaid"]),
  note: z.string().max(500),
});

type FormValues = z.infer<typeof schema>;

const LAST_CATEGORY = "spendly.lastCategory";

export function ExpenseSheet() {
  const { expenseSheet, closeExpenseSheet } = useUi();
  const editing = expenseSheet.editing;
  const { data: categories = [] } = useCategories();
  const { data: vendors = [] } = useVendors();
  const save = useSaveExpense();
  const qc = useQueryClient();
  const [repeat, setRepeat] = useState<"never" | "weekly" | "monthly">("never");
  // "Save for reuse": keeps this expense as a one-click saved expense (e.g. Rent).
  const [keep, setKeep] = useState(false);
  const [keepName, setKeepName] = useState("");
  const { data: settings } = useSettings();
  const discard = useDeleteExpenses();
  const fromPhone = !!editing && isMobileQuickId(editing.id) && editing.status === "draft";
  // Item names corrected in this sheet, saved with the expense.
  const [items, setItems] = useState<Expense["items"]>(undefined);
  useEffect(() => {
    if (expenseSheet.open) setItems(editing?.items);
  }, [expenseSheet.open, editing]);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), mode: "onTouched" });
  const { register, handleSubmit, control, reset, formState, setValue, getFieldState } = form;

  // Typing a known vendor suggests the category last used with it (until you pick one yourself).
  const vendorValue = useWatch({ control, name: "vendor" });
  useEffect(() => {
    if (editing) return;
    const match = vendors.find((v) => v.name.toLowerCase() === (vendorValue ?? "").trim().toLowerCase());
    const cat = match?.defaultCategoryId;
    if (cat && !getFieldState("categoryId").isDirty && categories.some((c) => c.id === cat && !c.archived)) setValue("categoryId", cat);
  }, [vendorValue, vendors, categories, editing, getFieldState, setValue]);

  // Paid in another currency: the amount field holds the foreign amount, converted at `rate`.
  const base: CurrencyCode = editing?.currency ?? settings?.currency ?? "LKR";
  const [paidIn, setPaidIn] = useState<CurrencyCode>(base);
  const [rate, setRate] = useState("");
  const [rateError, setRateError] = useState<string | null>(null);
  useEffect(() => {
    if (!expenseSheet.open) return;
    setRepeat("never");
    setKeep(false);
    setKeepName("");
    setPaidIn(editing?.originalCurrency ?? editing?.currency ?? settings?.currency ?? "LKR");
    setRate(editing?.fxRate ?? localStorage.getItem(`spendly.rate.${editing?.originalCurrency ?? ""}`) ?? "");
    setRateError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [expenseSheet.open, editing]);
  const foreign = paidIn !== base;
  const typedAmount = parseMoney(useWatch({ control, name: "amount" }) ?? "");
  const converted = foreign && typedAmount ? convertToBase(typedAmount, rate) : null;

  useEffect(() => {
    if (!expenseSheet.open) return;
    reset(
      editing
        ? {
            amount: toInputString(editing.originalAmountMinor ?? editing.amountMinor),
            vendor: editing.vendorId ? editing.vendorName : "",
            date: formatDate(editing.date),
            description: editing.description,
            categoryId: editing.categoryId,
            paymentMethod: editing.paymentMethod,
            status: editing.status === "unpaid" ? "unpaid" : "paid",
            note: editing.note ?? "",
          }
        : {
            amount: "",
            vendor: "",
            date: format(new Date(), "dd/MM/yyyy"),
            description: "",
            categoryId: localStorage.getItem(LAST_CATEGORY) ?? "cat-food",
            paymentMethod: "Card",
            status: "paid",
            note: "",
          },
    );
  }, [expenseSheet.open, editing, reset]);

  const onSubmit = handleSubmit(async (v) => {
    const typed = parseMoney(v.amount)!;
    const inBase = foreign ? convertToBase(typed, rate) : typed;
    if (inBase === null) {
      setRateError(`Enter how many ${base} one ${paidIn} cost, e.g. 302.75.`);
      return;
    }
    if (foreign) localStorage.setItem(`spendly.rate.${paidIn}`, rate.trim());
    const fx = foreign ? { originalAmountMinor: typed, originalCurrency: paidIn, fxRate: rate.trim() } : { originalAmountMinor: undefined, originalCurrency: undefined, fxRate: undefined };
    localStorage.setItem(LAST_CATEGORY, v.categoryId);
    const status: ExpenseStatus = editing?.status === "draft" && v.status === "paid" ? "paid" : v.status;
    const date = toISO(parse(v.date, "dd/MM/yyyy", new Date()));
    if (!editing && repeat !== "never") {
      await api.saveRecurring({
        vendorName: v.vendor,
        description: v.description,
        categoryId: v.categoryId,
        paymentMethod: v.paymentMethod,
        amountMinor: inBase,
        currency: base,
        frequency: repeat,
        nextDate: nextOccurrence(date, repeat),
        active: true,
      });
    }
    await save.mutateAsync({
      id: editing?.id,
      input: {
        ...fx,
        amountMinor: inBase,
        vendorName: v.vendor,
        vendorId: "",
        date: toISO(parse(v.date, "dd/MM/yyyy", new Date())),
        description: v.description,
        categoryId: v.categoryId,
        paymentMethod: v.paymentMethod,
        status,
        currency: base,
        note: v.note || undefined,
        receiptId: editing?.receiptId,
        recurring: editing?.recurring ?? repeat !== "never",
        ...(items ? { items } : {}),
      },
    });
    if (keep) {
      const name = keepName.trim() || v.vendor.trim() || v.description.trim() || categories.find((c) => c.id === v.categoryId)?.name || "Expense";
      await api.saveTemplate({ name, vendorName: v.vendor.trim(), description: v.description.trim(), categoryId: v.categoryId, paymentMethod: v.paymentMethod, amountMinor: inBase, currency: base, note: v.note || undefined });
      await qc.invalidateQueries({ queryKey: ["templates"] });
      toast(`Saved "${name}" for reuse`, { description: "Pick it at the top of New expense, on the desktop or your phone." });
    }
    // Renamed items: use the new names on other bills with the same item and on later receipts.
    const renames = (editing?.items ?? []).flatMap((it, i) => (items?.[i] && items[i].name !== it.name ? [{ from: it.name, to: items[i].name }] : []));
    if (editing && renames.length) {
      const others = await api.renameItems(renames, editing.id);
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "settings" });
      toast(`Renamed ${renames.length} item${renames.length === 1 ? "" : "s"}`, {
        description: others ? `Also updated on ${others} other bill${others === 1 ? "" : "s"}, and used for future receipts.` : "Future receipts with the same item will use the new name.",
      });
    }
    if (!editing && repeat !== "never") {
      // Anything already due (an older start date) becomes a draft straight away.
      const created = await api.runRecurring();
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "settings" });
      if (created) toast(`${created} earlier occurrence${created === 1 ? "" : "s"} added to Drafts`);
      toast(`Repeats ${repeat}`, { description: `A draft is created on ${formatDate(nextOccurrence(date, repeat))} and every ${repeat === "weekly" ? "week" : "month"} after.` });
    }
    closeExpenseSheet();
  });

  const expenseCategories = categories.filter((c) => c.kind === "expense" && !c.archived);
  const err = formState.errors;

  return (
    <Sheet open={expenseSheet.open} onOpenChange={(o) => !o && closeExpenseSheet()}>
      <SheetContent side="right" className="w-[480px] gap-0 bg-card sm:max-w-[480px]">
        <SheetHeader className="border-b px-6 py-4">
          <SheetTitle className="text-sm font-semibold">
            {fromPhone ? "Review expense from your phone" : editing ? `Edit ${editing.number}` : "New expense"}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {fromPhone
              ? "Check the details, then approve to add it to your expenses. The phone is told when it's saved."
              : editing
                ? "Changes are saved locally."
                : "An amount and a category are all you need."}
          </SheetDescription>
        </SheetHeader>

        <form
          id="expense-form"
          onSubmit={onSubmit}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void onSubmit();
          }}
          className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-5"
          noValidate
        >
          {!editing && (
            <SavedExpenses
              onPick={(t) => {
                const opts = { shouldDirty: true, shouldValidate: true } as const;
                setValue("amount", toInputString(t.amountMinor), opts);
                setValue("vendor", t.vendorName, opts);
                setValue("description", t.description, opts);
                if (categories.some((c) => c.id === t.categoryId && !c.archived)) setValue("categoryId", t.categoryId, opts);
                setValue("paymentMethod", t.paymentMethod, opts);
                setValue("note", t.note ?? "", opts);
                setPaidIn(t.currency);
              }}
            />
          )}

          {items?.length && editing ? (
            <ItemsPanel
              items={items}
              totalMinor={editing.amountMinor}
              currency={editing.currency}
              onRename={fromPhone ? undefined : (i, name) => setItems((cur) => cur?.map((it, j) => (j === i ? { ...it, name } : it)))}
            />
          ) : null}

          <Field label="Amount" htmlFor="amount" error={err.amount?.message}>
            <div className="flex items-center gap-2">
              <Select value={paidIn} onValueChange={(v) => {
                setPaidIn(v as CurrencyCode);
                setRate(localStorage.getItem(`spendly.rate.${v}`) ?? "");
                setRateError(null);
              }}>
                <SelectTrigger className="h-11 w-[84px] shrink-0" aria-label="Paid in currency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CURRENCY_CODES.map((code) => (
                    <SelectItem key={code} value={code}>
                      {code}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                id="amount"
                inputMode="decimal"
                autoFocus
                placeholder="0.00"
                autoComplete="off"
                className="h-11 text-right text-[22px] font-semibold num"
                aria-invalid={!!err.amount}
                {...register("amount")}
              />
            </div>
            {foreign && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
                <Label htmlFor="fx-rate" className="font-normal text-muted-foreground">
                  1 {paidIn} =
                </Label>
                <Input
                  id="fx-rate"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={rate}
                  onChange={(e) => {
                    setRate(e.target.value);
                    setRateError(null);
                  }}
                  className="h-8 w-[120px] text-right num"
                  aria-invalid={!!rateError}
                />
                <span className="text-muted-foreground">{base}</span>
                <span className="ml-auto font-medium num" aria-live="polite">
                  {converted !== null ? `= ${formatMoney(converted, base)}` : ""}
                </span>
                {rateError && (
                  <p role="alert" className="w-full text-[11px] text-destructive">
                    {rateError}
                  </p>
                )}
              </div>
            )}
          </Field>

          <Field label="Vendor (optional)" htmlFor="vendor" error={err.vendor?.message}>
            <Input id="vendor" list="vendor-list" autoComplete="off" placeholder="Leave empty for rent, fees…" className="h-[34px]" aria-invalid={!!err.vendor} {...register("vendor")} />
            <datalist id="vendor-list">
              {vendors.map((v) => (
                <option key={v.id} value={v.name} />
              ))}
            </datalist>
          </Field>

          <div className="grid grid-cols-2 gap-3.5">
            <Field label="Date" htmlFor="date" error={err.date?.message}>
              <Input id="date" placeholder="DD/MM/YYYY" className="h-[34px] num" aria-invalid={!!err.date} {...register("date")} />
            </Field>
            <Field label="Category" htmlFor="category" error={err.categoryId?.message}>
              <Controller
                control={control}
                name="categoryId"
                render={({ field }) => (
<CategorySelect id="category" kind="expense" categories={expenseCategories} value={field.value} onChange={field.onChange} invalid={!!err.categoryId} />
                )}
              />
            </Field>
            <Field label="Payment" htmlFor="payment">
              <Controller
                control={control}
                name="paymentMethod"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="payment" className="h-[34px] w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PAYMENT_METHODS.map((m) => (
                        <SelectItem key={m} value={m}>
                          {m}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            <Field label="Status">
              <Controller
                control={control}
                name="status"
                render={({ field }) => (
                  <div role="radiogroup" aria-label="Status" className="flex h-[34px] rounded-[9px] bg-muted p-[3px]">
                    {(["paid", "unpaid"] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        role="radio"
                        aria-checked={field.value === s}
                        onClick={() => field.onChange(s)}
                        className={cn(
                          "flex-1 rounded-[7px] text-[13px] capitalize text-muted-foreground transition-colors",
                          field.value === s && "bg-card font-medium text-foreground shadow-[0_1px_2px_rgba(0,0,0,.08)]",
                        )}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
              />
            </Field>
          </div>

          {!editing && (
            <Field label="Repeat" htmlFor="repeat">
              <Select value={repeat} onValueChange={(v) => setRepeat(v as typeof repeat)}>
                <SelectTrigger id="repeat" className="h-[34px] w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="never">Doesn't repeat</SelectItem>
                  <SelectItem value="weekly">Every week</SelectItem>
                  <SelectItem value="monthly">Every month</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}

          <div className="flex flex-col gap-2 rounded-[10px] border border-dashed p-3">
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} className="size-4 accent-[var(--brand)]" />
              Save for reuse
              <span className="text-xs text-muted-foreground">· add it again in one click, e.g. Rent</span>
            </label>
            {keep && (
              <Input
                aria-label="Name for this saved expense"
                placeholder="Name, e.g. Rent"
                value={keepName}
                maxLength={40}
                onChange={(e) => setKeepName(e.target.value)}
                className="h-[34px]"
              />
            )}
          </div>

          <Field label="Description" htmlFor="description">
            <Input id="description" className="h-[34px]" {...register("description")} />
          </Field>

          <Field label="Note" htmlFor="note" error={err.note?.message}>
            <Textarea id="note" rows={3} className="resize-none" {...register("note")} />
          </Field>
        </form>

        <SheetFooter className="flex-row justify-end gap-2 border-t px-6 py-3">
          {fromPhone && (
            <Button
              variant="outline"
              className="mr-auto text-destructive hover:text-destructive"
              disabled={discard.isPending}
              onClick={() => {
                discard.mutate([editing.id]);
                closeExpenseSheet();
              }}
            >
              Discard
            </Button>
          )}
          <Button variant="outline" onClick={closeExpenseSheet}>
            Cancel
          </Button>
          <Button type="submit" form="expense-form" disabled={save.isPending}>
            {fromPhone ? "Approve" : editing ? "Save changes" : "Add expense"}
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
