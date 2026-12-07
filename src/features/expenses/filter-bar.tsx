import { Check, ChevronDown, Search, X } from "lucide-react";
import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { CategoryDot, Kbd } from "@/components/common";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RANGE_LABELS, rangeFor } from "@/lib/dates";
import { formatAmount } from "@/lib/money";
import { useCategories, useVendors } from "@/lib/queries";
import { PAYMENT_METHODS, type ExpenseFilters, type ExpenseStatus, type RangePreset } from "@/lib/types";
import { cn } from "@/lib/utils";

export type GroupBy = "none" | "category" | "vendor" | "status";

interface Option {
  value: string;
  label: string;
  color?: string;
}

const chipBase =
  "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

function FacetChip({
  label,
  options,
  selected,
  onChange,
  multi = true,
}: {
  label: string;
  options: Option[];
  selected: string[];
  onChange: (values: string[]) => void;
  multi?: boolean;
}) {
  const active = selected.length > 0;
  const summary = !active
    ? "Any"
    : selected.length === 1
      ? (options.find((o) => o.value === selected[0])?.label ?? "1 selected")
      : `${selected.length} selected`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            chipBase,
            active ? "border-brand bg-brand-soft text-foreground" : "border-dashed text-muted-foreground hover:bg-muted",
          )}
        >
          <span className={cn(active && "text-muted-foreground")}>{label}</span>
          <span className={cn("max-w-[140px] truncate", active ? "font-medium text-foreground" : "")}>{summary}</span>
          <ChevronDown className="size-3 opacity-60" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[240px] rounded-xl p-0">
        <Command>
          {options.length > 7 && <CommandInput placeholder={`Filter ${label.toLowerCase()}…`} className="h-9 text-[13px]" />}
          <CommandList className="max-h-[280px]">
            <CommandEmpty className="py-4 text-center text-xs text-muted-foreground">No matches.</CommandEmpty>
            <CommandGroup>
              {options.map((o) => {
                const isOn = selected.includes(o.value);
                return (
                  <CommandItem
                    key={o.value}
                    value={o.label}
                    onSelect={() =>
                      onChange(multi ? (isOn ? selected.filter((v) => v !== o.value) : [...selected, o.value]) : isOn ? [] : [o.value])
                    }
                    className="gap-2 text-[13px]"
                  >
                    <span
                      className={cn(
                        "grid size-3.5 place-items-center rounded-[4px] border",
                        isOn && "border-brand bg-brand text-brand-foreground",
                      )}
                    >
                      {isOn && <Check className="size-2.5" strokeWidth={3} />}
                    </span>
                    {o.color && <CategoryDot color={o.color} />}
                    <span className="truncate">{o.label}</span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
          {active && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="w-full border-t px-3 py-2 text-left text-xs text-brand hover:bg-muted"
            >
              Clear {label.toLowerCase()}
            </button>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

const DATE_PRESETS: Exclude<RangePreset, "custom">[] = ["today", "week", "month", "lastMonth", "year"];

function presetFor(f: ExpenseFilters): string | null {
  if (!f.from && !f.to) return null;
  return DATE_PRESETS.find((p) => {
    const r = rangeFor(p);
    return r.from === f.from && r.to === f.to;
  }) ?? "custom";
}

export const FilterBar = forwardRef<
  HTMLInputElement,
  {
    filters: ExpenseFilters;
    onChange: (f: ExpenseFilters) => void;
    groupBy: GroupBy;
    onGroupBy: (g: GroupBy) => void;
  }
>(function FilterBar({ filters, onChange, groupBy, onGroupBy }, searchRef) {
  const { data: categories = [] } = useCategories();
  const { data: vendors = [] } = useVendors();
  // Local text state: the URL updates asynchronously, so binding the input straight to it drops keystrokes.
  const [text, setText] = useState(filters.search ?? "");
  const inputEl = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (document.activeElement !== inputEl.current) setText(filters.search ?? "");
  }, [filters.search]);

  const catOptions = useMemo(
    () => categories.filter((c) => c.kind === "expense").map((c) => ({ value: c.id, label: c.name, color: c.color })),
    [categories],
  );
  const vendorOptions = useMemo(
    () => [...vendors].sort((a, b) => a.name.localeCompare(b.name)).map((v) => ({ value: v.id, label: v.name })),
    [vendors],
  );
  const datePreset = presetFor(filters);
  const hasAmount = filters.minMinor !== undefined || filters.maxMinor !== undefined;
  const anyActive =
    !!filters.search ||
    !!datePreset ||
    !!filters.categoryIds?.length ||
    !!filters.paymentMethods?.length ||
    !!filters.vendorIds?.length ||
    !!filters.statuses?.length ||
    hasAmount;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          ref={(el) => {
            inputEl.current = el;
            if (typeof searchRef === "function") searchRef(el);
            else if (searchRef) searchRef.current = el;
          }}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            onChange({ ...filters, search: e.target.value || undefined });
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") (e.target as HTMLInputElement).blur();
          }}
          placeholder="Search vendor, description, EXP-…"
          aria-label="Search expenses"
          className="h-8 w-[260px] rounded-md border bg-card pr-8 pl-8 text-[13px] outline-none placeholder:text-muted-foreground focus-visible:ring-[3px] focus-visible:ring-brand-soft focus-visible:border-brand"
        />
        <Kbd keys="/" className="absolute top-1/2 right-2 -translate-y-1/2" />
      </div>

      <FacetChip
        label="Date"
        multi={false}
        options={[
          ...DATE_PRESETS.map((p) => ({ value: p, label: RANGE_LABELS[p] })),
          ...(datePreset === "custom" ? [{ value: "custom", label: "Custom" }] : []),
        ]}
        selected={datePreset ? [datePreset] : []}
        onChange={([p]) => {
          if (!p || p === "custom") onChange({ ...filters, from: undefined, to: undefined });
          else {
            const r = rangeFor(p as Exclude<RangePreset, "custom">);
            onChange({ ...filters, from: r.from, to: r.to });
          }
        }}
      />
      <FacetChip
        label="Category"
        options={catOptions}
        selected={filters.categoryIds ?? []}
        onChange={(v) => onChange({ ...filters, categoryIds: v.length ? v : undefined })}
      />
      <FacetChip
        label="Payment"
        options={PAYMENT_METHODS.map((m) => ({ value: m, label: m }))}
        selected={filters.paymentMethods ?? []}
        onChange={(v) => onChange({ ...filters, paymentMethods: v.length ? (v as ExpenseFilters["paymentMethods"]) : undefined })}
      />
      <FacetChip
        label="Vendor"
        options={vendorOptions}
        selected={filters.vendorIds ?? []}
        onChange={(v) => onChange({ ...filters, vendorIds: v.length ? v : undefined })}
      />
      <FacetChip
        label="Status"
        options={[
          { value: "paid", label: "Paid" },
          { value: "unpaid", label: "Unpaid" },
          { value: "draft", label: "Draft" },
        ]}
        selected={filters.statuses ?? []}
        onChange={(v) => onChange({ ...filters, statuses: v.length ? (v as ExpenseStatus[]) : undefined })}
      />
      {hasAmount && (
        <span className={cn(chipBase, "border-brand bg-brand-soft")}>
          <span className="text-muted-foreground">Amount</span>
          <span className="font-medium num">
            {filters.minMinor !== undefined && `≥ ${formatAmount(filters.minMinor)}`}
            {filters.minMinor !== undefined && filters.maxMinor !== undefined && " · "}
            {filters.maxMinor !== undefined && `≤ ${formatAmount(filters.maxMinor)}`}
          </span>
          <button
            type="button"
            aria-label="Clear amount filter"
            onClick={() => onChange({ ...filters, minMinor: undefined, maxMinor: undefined })}
            className="rounded-sm text-muted-foreground hover:text-foreground"
          >
            <X className="size-3" />
          </button>
        </span>
      )}

      {anyActive && (
        <button
          type="button"
          onClick={() => {
            setText("");
            onChange({});
          }}
          className="px-1 text-[13px] text-brand hover:underline"
        >
          Clear filters
        </button>
      )}

      <div className="ml-auto flex items-center gap-2 text-[13px] text-muted-foreground">
        <span id="group-by-label">Group by</span>
        <Select value={groupBy} onValueChange={(v) => onGroupBy(v as GroupBy)}>
          <SelectTrigger aria-labelledby="group-by-label" className="h-8 w-[120px] text-[13px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">None</SelectItem>
            <SelectItem value="category">Category</SelectItem>
            <SelectItem value="vendor">Vendor</SelectItem>
            <SelectItem value="status">Status</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
});
