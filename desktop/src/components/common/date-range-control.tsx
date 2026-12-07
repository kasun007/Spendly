import { useState } from "react";
import type { DateRange as DayRange } from "react-day-picker";
import { ToggleGroup } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDate, fromISO, RANGE_LABELS, rangeFor, toISO } from "@/lib/dates";
import type { DateRange, RangePreset } from "@/lib/types";
import { cn } from "@/lib/utils";

const PRESETS: Exclude<RangePreset, "custom">[] = ["today", "week", "month", "lastMonth", "year"];

const itemCls =
  "h-[26px] rounded-[7px] px-2.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground data-[state=on]:bg-card data-[state=on]:font-medium data-[state=on]:text-foreground data-[state=on]:shadow-[0_1px_2px_rgba(0,0,0,.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

/** Segmented date range control (design-spec §4.1). */
export function DateRangeControl({ value, onChange }: { value: DateRange; onChange: (r: DateRange) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DayRange | undefined>();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToggleGroup.Root
        type="single"
        value={value.preset}
        onValueChange={(v) => {
          if (!v) return;
          if (v === "custom") {
            setDraft({ from: fromISO(value.from), to: fromISO(value.to) });
            setOpen(true);
            return;
          }
          onChange(rangeFor(v as Exclude<RangePreset, "custom">));
        }}
        aria-label="Date range"
        className="inline-flex items-center gap-0.5 rounded-[9px] bg-muted p-[3px]"
      >
        {PRESETS.map((p) => (
          <ToggleGroup.Item key={p} value={p} className={itemCls}>
            {RANGE_LABELS[p]}
          </ToggleGroup.Item>
        ))}
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <ToggleGroup.Item value="custom" className={itemCls}>
              {value.preset === "custom" ? `${formatDate(value.from)} – ${formatDate(value.to)}` : RANGE_LABELS.custom}
            </ToggleGroup.Item>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-auto rounded-xl p-0">
            <Calendar
              mode="range"
              numberOfMonths={2}
              selected={draft}
              onSelect={setDraft}
              defaultMonth={draft?.from}
              weekStartsOn={1}
            />
            <div className="flex items-center justify-between gap-3 border-t px-3 py-2.5">
              <span className="text-xs text-muted-foreground num">
                {draft?.from ? formatDate(draft.from) : "DD/MM/YYYY"} – {draft?.to ? formatDate(draft.to) : "DD/MM/YYYY"}
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" className="h-7" onClick={() => setOpen(false)}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  className="h-7"
                  disabled={!draft?.from}
                  onClick={() => {
                    if (!draft?.from) return;
                    onChange({ preset: "custom", from: toISO(draft.from), to: toISO(draft.to ?? draft.from) });
                    setOpen(false);
                  }}
                >
                  Apply
                </Button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </ToggleGroup.Root>
      {value.preset !== "custom" && (
        <span className={cn("text-xs text-muted-foreground num")}>
          {formatDate(value.from)} – {formatDate(value.to)}
        </span>
      )}
    </div>
  );
}
