import { useQueryClient } from "@tanstack/react-query";
import { isValid, parse } from "date-fns";
import { CircleCheck, Plus, Sparkles, TriangleAlert, X } from "lucide-react";
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { CategoryDot, ConfidenceMeter, ShortcutHint } from "@/components/common";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useHotkey } from "@/hooks/use-hotkeys";
import { api, isApiError } from "@/lib/api";
import { formatDate, toISO } from "@/lib/dates";
import { useInvalidateExpenses } from "@/lib/mutations";
import { formatAmount, formatMoney, formatQty, lineTotal, parseMoney, parseQty, toInputString } from "@/lib/money";
import { useCategories, useSettings, useVendors } from "@/lib/queries";
import { checkTotals, confidenceOf, formatRate, isUncertain, vatOn } from "@/lib/receipt";
import { PAYMENT_METHODS, type Confidence, type CurrencyCode, type ExtractedField, type ReceiptApproval, type ReceiptItem, type ReceiptReview } from "@/lib/types";
import { cn } from "@/lib/utils";

const CURRENCIES: CurrencyCode[] = ["LKR", "USD", "EUR", "GBP", "INR"];

interface ItemRow {
  key: string;
  name: string;
  qty: string;
  unit: string;
  ocrFlag?: string;
}

interface FormValues {
  vendor: string;
  receiptNumber: string;
  date: string; // DD/MM/YYYY
  time: string;
  categoryId: string;
  paymentMethod: string;
  currency: string;
  vat: string;
  items: ItemRow[];
  subtotal: string;
  discount: string;
  total: string;
}

type FieldName = "vendor" | "receiptNumber" | "date" | "time" | "categoryId" | "paymentMethod" | "currency" | "vat";

const money = (v: number | null | undefined) => (v === null || v === undefined ? "" : toInputString(v));

function toForm(r: ReceiptReview): FormValues {
  const f = r.fields;
  return {
    vendor: f.vendor.value ?? "",
    receiptNumber: f.receiptNumber.value ?? "",
    date: f.date.value ? formatDate(f.date.value) : "",
    time: f.time.value ?? "",
    categoryId: f.category.value ?? "",
    paymentMethod: f.paymentMethod.value ?? "",
    currency: f.currency.value ?? "LKR",
    vat: money(f.vat.value),
    items: r.items.map((i) => ({ key: i.id, name: i.name, qty: formatQty(i.qtyMilli), unit: toInputString(i.unitMinor), ocrFlag: i.ocrFlag })),
    subtotal: money(r.subtotal.value),
    discount: money(r.discount.value),
    total: money(r.total.value),
  };
}

const parseOr0 = (s: string) => parseMoney(s) ?? 0;

export function ReviewForm({ review, onHighlight }: { review: ReceiptReview; onHighlight: (key: string | null) => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const invalidateExpenses = useInvalidateExpenses();
  const { data: categories = [] } = useCategories();
  const { data: vendors = [] } = useVendors();
  const [duplicateDismissed, setDuplicateDismissed] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState<null | "approve" | "draft" | "reject" | "reprocess">(null);
  const bodyRef = useRef<HTMLFormElement>(null);

  const { control, register, handleSubmit, reset, formState, setValue } = useForm<FormValues>({ defaultValues: toForm(review) });
  const { data: settings } = useSettings();
  const items = useFieldArray({ control, name: "items" });
  const dirty = formState.dirtyFields;

  const fieldMeta: Record<FieldName, ExtractedField<unknown>> = {
    vendor: review.fields.vendor,
    receiptNumber: review.fields.receiptNumber,
    date: review.fields.date,
    time: review.fields.time,
    categoryId: review.fields.category,
    paymentMethod: review.fields.paymentMethod,
    currency: review.fields.currency,
    vat: review.fields.vat,
  };
  const levelOf = (name: FieldName): Confidence => confidenceOf(fieldMeta[name]);
  const uncertain = (name: FieldName) => isUncertain(levelOf(name)) && !dirty[name];
  const boxKey: Partial<Record<FieldName, string>> = {
    vendor: "vendor",
    receiptNumber: "receiptNumber",
    date: "date",
    time: "time",
    paymentMethod: "paymentMethod",
    vat: "vat",
  };
  const focusProps = (name: FieldName) => ({
    onFocus: () => onHighlight(boxKey[name] ?? null),
    onMouseEnter: () => onHighlight(boxKey[name] ?? null),
    onBlur: () => onHighlight(null),
  });

  /* ---------- Tab → next uncertain field ---------- */
  const onKeyDown = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key !== "Tab" || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    const targets = Array.from(bodyRef.current?.querySelectorAll<HTMLElement>("[data-uncertain='true']") ?? []);
    const current = document.activeElement;
    const next = targets.find((t) => t !== current && current && current.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
    if (next) {
      e.preventDefault();
      next.focus();
    }
  };

  /* ---------- Totals ---------- */
  const watched = useWatch({ control });
  const totals = useMemo(() => {
    const rows: ReceiptItem[] = (watched.items ?? []).map((i, idx) => {
      const qtyMilli = parseQty(i?.qty ?? "") ?? 0;
      const unitMinor = parseMoney(i?.unit ?? "") ?? 0;
      return { id: String(idx), name: i?.name ?? "", qtyMilli, unitMinor, totalMinor: lineTotal(qtyMilli, unitMinor) };
    });
    const subtotal = parseOr0(watched.subtotal ?? "");
    const discount = parseOr0(watched.discount ?? "");
    const vat = parseOr0(watched.vat ?? "");
    const total = parseOr0(watched.total ?? "");
    return { rows, subtotal, discount, vat, total, check: checkTotals(rows, subtotal, discount, vat, total) };
  }, [watched]);

  /* ---------- Actions ---------- */
  const goNext = () => {
    const next = review.queue.nextId ?? review.queue.prevId;
    navigate(next ? `/scanner/review/${next}` : "/scanner", { replace: true });
  };

  const refreshQueues = () =>
    Promise.all([invalidateExpenses(), qc.invalidateQueries({ queryKey: ["receipts"] })]);

  const toApproval = (v: FormValues): ReceiptApproval | string => {
    if (!v.vendor.trim()) return "vendor";
    const d = parse(v.date, "dd/MM/yyyy", new Date());
    if (!isValid(d)) return "date";
    if (!v.categoryId) return "categoryId";
    if (!PAYMENT_METHODS.includes(v.paymentMethod as never)) return "paymentMethod";
    const total = parseMoney(v.total);
    if (total === null || total <= 0) return "total";
    return {
      vendor: v.vendor.trim(),
      receiptNumber: v.receiptNumber.trim(),
      date: toISO(d),
      time: v.time.trim(),
      categoryId: v.categoryId,
      paymentMethod: v.paymentMethod as ReceiptApproval["paymentMethod"],
      currency: v.currency as CurrencyCode,
      vatMinor: parseOr0(v.vat),
      discountMinor: parseOr0(v.discount),
      totalMinor: total,
      items: v.items.map((i, idx) => {
        const qtyMilli = parseQty(i.qty) ?? 1000;
        const unitMinor = parseMoney(i.unit) ?? 0;
        return { id: `${review.id}-${idx}`, name: i.name.trim(), qtyMilli, unitMinor, totalMinor: lineTotal(qtyMilli, unitMinor) };
      }),
    };
  };

  const LABELS: Record<string, string> = {
    vendor: "Enter the vendor",
    date: "Enter the date as DD/MM/YYYY",
    categoryId: "Choose a category",
    paymentMethod: "Choose a payment method",
    total: "Enter the total",
  };

  const decide = (mode: "approve" | "draft") =>
    handleSubmit(async (v) => {
      const data = toApproval(v);
      if (typeof data === "string") {
        toast.warning(LABELS[data] ?? "Check the highlighted fields");
        bodyRef.current?.querySelector<HTMLElement>(`[name="${data}"], #field-${data}`)?.focus();
        return;
      }
      setBusy(mode);
      try {
        const expense = mode === "approve" ? await api.approveReceipt(review.id, data) : await api.saveReceiptDraft(review.id, data);
        await refreshQueues();
        toast(mode === "approve" ? `Expense ${expense.number} created from this receipt` : `Saved ${expense.number} as a draft`, {
          description: `${expense.vendorName} · ${formatMoney(expense.amountMinor, expense.currency)}`,
          duration: 10_000,
          action: {
            label: "Undo",
            onClick: async () => {
              await api.undoReceiptDecision(review.id, expense.id);
              await refreshQueues();
              navigate(`/scanner/review/${review.id}`);
            },
          },
          cancel: { label: "Open", onClick: () => navigate(`/expenses?q=${expense.number}${mode === "draft" ? "&view=drafts" : ""}`) },
        });
        goNext();
      } catch (e) {
        toast.error(isApiError(e) ? e.message : "Couldn't save this receipt.");
      } finally {
        setBusy(null);
      }
    })();

  useHotkey("mod+enter", () => void decide("approve"), { allowInInputs: true, enabled: !rejectOpen && !busy });

  const reprocess = async () => {
    setBusy("reprocess");
    try {
      const fresh = await api.reprocessReceipt(review.id);
      reset(toForm(fresh));
      toast("Processed again", { description: "OCR and extraction re-ran. Your edits were replaced." });
    } finally {
      setBusy(null);
    }
  };

  const reject = async () => {
    setBusy("reject");
    try {
      await api.rejectReceipt(review.id);
      await refreshQueues();
      toast(`Rejected ${review.fileName}`, { description: "The original file stays in Receipt history for 30 days." });
      setRejectOpen(false);
      goNext();
    } finally {
      setBusy(null);
    }
  };

  const expenseCategories = categories.filter((c) => c.kind === "expense" && !c.archived);
  const vendorHint = review.vendorMatch
    ? `Matches a saved vendor · ${review.vendorMatch.receiptCount} earlier receipt${review.vendorMatch.receiptCount === 1 ? "" : "s"}`
    : "New vendor · will be added when you approve";
  const missingVat = !review.fields.vat.value && !dirty.vat;
  // With a VAT rate in Settings, offer VAT on top of the subtotal when the receipt doesn't show it.
  const vatRate = settings?.vatRateBp ?? null;
  const suggestedVat = vatRate ? vatOn(totals.subtotal - totals.discount, vatRate) : 0;
  const vatHint =
    vatRate && suggestedVat > 0 ? (
      <>
        Not found on receipt ·{" "}
        <button type="button" className="text-brand hover:underline" onClick={() => setValue("vat", toInputString(suggestedVat), { shouldDirty: true })}>
          Add {formatRate(vatRate)}: {formatAmount(suggestedVat)}
        </button>
      </>
    ) : (
      "Not found on receipt"
    );
  const overallPct = Math.round(review.overallScore * 100);
  const currency = (watched.currency as CurrencyCode) ?? "LKR";

  return (
    <div className="@container flex h-full flex-col bg-background">
      <form
        ref={bodyRef}
        onSubmit={(e) => e.preventDefault()}
        onKeyDown={onKeyDown}
        className="flex flex-1 flex-col gap-4 overflow-y-auto px-6 py-5 [&>*]:shrink-0"
        noValidate
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-lg leading-6 font-semibold">Review extracted data</h1>
            <p className="mt-1 text-[13px] text-muted-foreground">Check highlighted fields before saving. Nothing is saved until you approve.</p>
          </div>
          <div className="shrink-0 text-right">
            <div className={cn("text-lg leading-6 font-semibold num", overallPct < 60 && "text-warning")}>{overallPct}%</div>
            <div className="text-[11px] text-muted-foreground">Overall confidence</div>
          </div>
        </div>

        {/* Duplicate */}
        {review.duplicateOf && !duplicateDismissed && (
          <Alert role="alert" className="border-warning/30 bg-warning-soft">
            <TriangleAlert className="text-warning" />
            <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-foreground">
              <span>
                <span className="font-medium">Possible duplicate.</span> {review.duplicateOf.expenseNumber} has the same vendor, date and total.
              </span>
              <span className="ml-auto flex items-center gap-2">
                <Link to={`/expenses?q=${review.duplicateOf.expenseNumber}`} className="text-brand hover:underline">
                  Compare
                </Link>
                <Button type="button" variant="ghost" size="sm" className="h-7" onClick={() => setDuplicateDismissed(true)}>
                  Not a duplicate
                </Button>
              </span>
            </AlertDescription>
          </Alert>
        )}

        {/* Fields */}
        <div className="grid grid-cols-2 gap-x-3.5 gap-y-3">
          <ReviewField name="vendor" label="Vendor" level={levelOf("vendor")} edited={!!dirty.vendor} hint={review.fields.vendor.hint ?? vendorHint} hintMuted>
            <TextInput
              {...register("vendor")}
              {...focusProps("vendor")}
              list="review-vendors"
              uncertain={uncertain("vendor")}
            />
            <datalist id="review-vendors">
              {vendors.map((v) => (
                <option key={v.id} value={v.name} />
              ))}
            </datalist>
          </ReviewField>

          <ReviewField name="receiptNumber" label="Receipt number" level={levelOf("receiptNumber")} edited={!!dirty.receiptNumber} hint={review.fields.receiptNumber.hint}>
            <TextInput {...register("receiptNumber")} {...focusProps("receiptNumber")} uncertain={uncertain("receiptNumber")} className="num" />
          </ReviewField>

          <ReviewField name="date" label="Date" level={levelOf("date")} edited={!!dirty.date} hint={review.fields.date.hint ?? (levelOf("date") === "none" ? "Not found on receipt" : undefined)}>
            <TextInput {...register("date")} {...focusProps("date")} placeholder="DD/MM/YYYY" uncertain={uncertain("date")} className="num" />
          </ReviewField>

          <ReviewField name="time" label="Time" level={levelOf("time")} edited={!!dirty.time} hint={levelOf("time") === "low" && !dirty.time ? "Partly smudged. Check against the receipt." : undefined}>
            <TextInput {...register("time")} {...focusProps("time")} placeholder="HH:mm" uncertain={uncertain("time")} className="num" />
          </ReviewField>

          <ReviewField
            name="categoryId"
            label="Category"
            level={levelOf("categoryId")}
            edited={!!dirty.categoryId}
            hint={review.fields.category.aiSuggested && !dirty.categoryId ? "Suggested by AI from the items" : undefined}
            hintMuted
          >
            <Controller
              control={control}
              name="categoryId"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger
                    id="field-categoryId"
                    data-uncertain={uncertain("categoryId")}
                    {...focusProps("categoryId")}
                    className={cn("h-[34px] w-full text-[13px]", uncertain("categoryId") && "border-warning bg-warning-soft")}
                  >
                    <SelectValue placeholder="Choose…" />
                  </SelectTrigger>
                  <SelectContent>
                    {expenseCategories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        <CategoryDot color={c.color} />
                        {c.name}
                        {review.fields.category.aiSuggested && review.fields.category.value === c.id && (
                          <span className="ml-1 inline-flex items-center gap-0.5 text-[11px] text-brand">
                            <Sparkles className="size-3" /> AI
                          </span>
                        )}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </ReviewField>

          <ReviewField name="paymentMethod" label="Payment method" level={levelOf("paymentMethod")} edited={!!dirty.paymentMethod} hint={dirty.paymentMethod ? undefined : review.fields.paymentMethod.hint}>
            <Controller
              control={control}
              name="paymentMethod"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger
                    id="field-paymentMethod"
                    data-uncertain={uncertain("paymentMethod")}
                    {...focusProps("paymentMethod")}
                    className={cn("h-[34px] w-full text-[13px]", uncertain("paymentMethod") && "border-warning bg-warning-soft")}
                  >
                    <SelectValue placeholder="Choose…" />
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
          </ReviewField>

          <ReviewField name="currency" label="Currency" level={levelOf("currency")} edited={!!dirty.currency} hint={review.fields.currency.hint} hintMuted>
            <Controller
              control={control}
              name="currency"
              render={({ field }) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id="field-currency" {...focusProps("currency")} className="h-[34px] w-full text-[13px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CURRENCIES.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </ReviewField>

          <ReviewField name="vat" label="VAT" level={levelOf("vat")} edited={!!dirty.vat} hint={missingVat ? vatHint : undefined}>
            <TextInput {...register("vat")} {...focusProps("vat")} inputMode="decimal" placeholder="0.00" uncertain={uncertain("vat")} className="text-right num" />
          </ReviewField>
        </div>

        {/* Items */}
        <section className="overflow-hidden rounded-[10px] border">
          <table className="w-full text-[13px]">
            <caption className="sr-only">Line items</caption>
            <thead className="bg-sidebar text-xs text-muted-foreground">
              <tr className="h-8 border-b">
                <th scope="col" className="pl-3 text-left font-medium">Item</th>
                <th scope="col" className="w-16 text-right font-medium">Qty</th>
                <th scope="col" className="w-24 text-right font-medium">Unit</th>
                <th scope="col" className="w-28 pr-3 text-right font-medium">Total</th>
                <th scope="col" className="w-8">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.fields.map((row, idx) => {
                const line = totals.rows[idx];
                return (
                  <tr
                    key={row.id}
                    className="group h-9 border-b last:border-b-0 hover:bg-muted/60"
                    onMouseEnter={() => onHighlight(row.key)}
                    onMouseLeave={() => onHighlight(null)}
                  >
                    <td className="pl-1">
                      <div className="flex items-center gap-1.5">
                        <CellInput {...register(`items.${idx}.name`)} aria-label={`Item ${idx + 1} name`} onFocus={() => onHighlight(row.key)} className="min-w-0 flex-1" />
                        {row.ocrFlag && <span className="shrink-0 pr-2 text-[11px] text-warning">{row.ocrFlag}</span>}
                      </div>
                    </td>
                    <td>
                      <CellInput {...register(`items.${idx}.qty`)} aria-label={`Item ${idx + 1} quantity`} inputMode="decimal" onFocus={() => onHighlight(row.key)} className="text-right num" />
                    </td>
                    <td>
                      <CellInput {...register(`items.${idx}.unit`)} aria-label={`Item ${idx + 1} unit price`} inputMode="decimal" onFocus={() => onHighlight(row.key)} className="text-right num" />
                    </td>
                    <td className="pr-3 text-right font-medium num">{line ? formatAmount(line.totalMinor) : "—"}</td>
                    <td className="text-center">
                      <button
                        type="button"
                        onClick={() => items.remove(idx)}
                        aria-label={`Remove item ${idx + 1}`}
                        className="rounded p-1 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-destructive focus-visible:opacity-100"
                      >
                        <X className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <button
            type="button"
            onClick={() => items.append({ key: `new-${Date.now()}`, name: "", qty: "1", unit: "" })}
            className="flex h-8 w-full items-center gap-1.5 border-t px-3 text-xs text-brand hover:bg-muted"
          >
            <Plus className="size-3.5" /> Add item
          </button>
        </section>

        {/* Totals */}
        <section className="ml-auto flex w-full max-w-[340px] flex-col gap-1.5 text-[13px]">
          <TotalRow label="Subtotal">
            <TotalInput {...register("subtotal")} aria-label="Subtotal" onFocus={() => onHighlight("subtotal")} onBlur={() => onHighlight(null)} />
          </TotalRow>
          <TotalRow label="Discount">
            <span className="text-muted-foreground">−</span>
            <TotalInput {...register("discount")} aria-label="Discount" onFocus={() => onHighlight("discount")} onBlur={() => onHighlight(null)} />
          </TotalRow>
          <TotalRow label="VAT">
            {missingVat ? (
              <span className="text-xs text-warning">
                Not found on receipt ·{" "}
                <Link to="/settings" className="underline">
                  add rate in Settings
                </Link>
              </span>
            ) : (
              <span className="num">{formatAmount(totals.vat)}</span>
            )}
          </TotalRow>
          <div className="mt-1 flex items-center justify-between border-t pt-2.5">
            <span className="text-sm font-semibold">Grand total</span>
            <span className="flex items-center gap-1.5">
              <span className="text-xs text-muted-foreground">{currency}</span>
              <TotalInput
                {...register("total")}
                aria-label="Grand total"
                onFocus={() => onHighlight("total")}
                onBlur={() => onHighlight(null)}
                className="text-sm font-semibold"
              />
            </span>
          </div>
          <ValidationLine check={totals.check} hasVat={totals.vat > 0} currency={currency} />
        </section>
      </form>

      {/* Footer */}
      <footer className="flex shrink-0 items-center gap-2 border-t bg-card px-6 py-3">
        <Button type="button" variant="outline" className="h-8 text-destructive hover:text-destructive" onClick={() => setRejectOpen(true)} disabled={!!busy}>
          Reject
        </Button>
        <Button type="button" variant="outline" className="h-8" onClick={reprocess} disabled={!!busy}>
          {busy === "reprocess" ? "Processing…" : "Process again"}
        </Button>
        <span className="hidden flex-1 text-center text-xs text-muted-foreground @min-[780px]:inline">Tab to next uncertain field</span>
        <div className="ml-auto flex items-center gap-2 @min-[780px]:ml-0">
          <Button type="button" variant="outline" className="h-8" onClick={() => decide("draft")} disabled={!!busy}>
            Save as draft
          </Button>
          <Button type="button" className="h-8 bg-brand text-brand-foreground hover:bg-brand/90" onClick={() => decide("approve")} disabled={!!busy}>
            Approve and save
            <ShortcutHint keys="mod+enter" className="opacity-75" />
          </Button>
        </div>
      </footer>

      <AlertDialog open={rejectOpen} onOpenChange={setRejectOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-sm font-semibold">Reject this receipt?</AlertDialogTitle>
            <AlertDialogDescription className="text-[13px]">
              The extracted data for <span className="font-medium text-foreground">{review.fileName}</span>
              {review.total.value ? <> ({formatMoney(review.total.value)})</> : null} is discarded. The original file stays in Receipt
              history for 30 days.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={reject}>
              Reject receipt
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

    </div>
  );
}

/* ---------- Pieces ---------- */

function ReviewField({
  name,
  label,
  level,
  edited,
  hint,
  hintMuted,
  children,
}: {
  name: string;
  label: string;
  level: Confidence;
  edited: boolean;
  hint?: ReactNode;
  hintMuted?: boolean;
  children: ReactNode;
}) {
  const warn = !edited && (level === "low" || level === "none");
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={`field-${name}`} className="text-xs text-muted-foreground">
          {label}
        </label>
        {edited ? <span className="text-[11px] font-medium text-muted-foreground">Edited</span> : <ConfidenceMeter level={level} />}
      </div>
      {children}
      {hint && !edited && <p className={cn("text-[11px] leading-[14px]", warn && !hintMuted ? "text-warning" : "text-muted-foreground")}>{hint}</p>}
    </div>
  );
}

const TextInput = ({ uncertain, className, ...props }: React.ComponentProps<"input"> & { uncertain?: boolean }) => (
  <input
    id={props.name ? `field-${props.name}` : undefined}
    data-uncertain={uncertain}
    autoComplete="off"
    className={cn(
      "h-[34px] w-full min-w-0 rounded-md border bg-card px-2.5 text-[13px] outline-none transition-[box-shadow,border-color] placeholder:text-muted-foreground focus-visible:border-brand focus-visible:ring-[3px] focus-visible:ring-brand-soft",
      uncertain && "border-warning bg-warning-soft",
      className,
    )}
    {...props}
  />
);

const CellInput = ({ className, ...props }: React.ComponentProps<"input">) => (
  <input
    autoComplete="off"
    className={cn(
      "h-7 w-full rounded-md border border-transparent bg-transparent px-2 text-[13px] outline-none hover:border-border focus-visible:border-brand focus-visible:bg-card focus-visible:ring-[3px] focus-visible:ring-brand-soft",
      className,
    )}
    {...props}
  />
);

const TotalInput = ({ className, ...props }: React.ComponentProps<"input">) => (
  <input
    autoComplete="off"
    inputMode="decimal"
    className={cn(
      "h-7 w-28 rounded-md border border-transparent bg-transparent px-2 text-right text-[13px] outline-none num hover:border-border focus-visible:border-brand focus-visible:bg-card focus-visible:ring-[3px] focus-visible:ring-brand-soft",
      className,
    )}
    {...props}
  />
);

function TotalRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-7 items-center justify-between">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1">{children}</span>
    </div>
  );
}

function ValidationLine({ check, hasVat, currency }: { check: ReturnType<typeof checkTotals>; hasVat: boolean; currency: CurrencyCode }) {
  const ok = check.itemsMatchSubtotal && check.totalMatches;
  if (ok) {
    return (
      <p className="mt-1 flex items-start gap-1.5 text-xs text-success">
        <CircleCheck className="mt-px size-3.5 shrink-0" />
        Items add up to the subtotal, and subtotal minus discount{hasVat ? " plus VAT" : ""} equals the total.
      </p>
    );
  }
  return (
    <p role="status" className="mt-1 flex items-start gap-1.5 text-xs text-warning">
      <TriangleAlert className="mt-px size-3.5 shrink-0" />
      <span>
        {!check.itemsMatchSubtotal && <>Items differ from the subtotal by {formatMoney(Math.abs(check.itemsDiff), currency)}. </>}
        {!check.totalMatches && <>Total is off by {formatMoney(Math.abs(check.totalDiff), currency)}.</>}
      </span>
    </p>
  );
}
