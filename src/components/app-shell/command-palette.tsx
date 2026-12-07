import { useQuery } from "@tanstack/react-query";
import { HandCoins, Keyboard, Moon, Plus, ScanLine, SlidersHorizontal } from "lucide-react";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { NAV } from "@/app/nav";
import { useUi } from "@/app/ui-state";
import { Kbd } from "@/components/common";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useTheme } from "@/hooks/use-theme";
import { api } from "@/lib/api";
import { formatShortDate } from "@/lib/dates";
import { filtersToSearch, parseFilterQuery } from "@/lib/filter-query";
import { formatMoney } from "@/lib/money";
import { useCategories, useExpenses } from "@/lib/queries";
import { toast } from "sonner";

const FILTER_VALUE = "__palette-filter__";

export function CommandPalette() {
  const { paletteOpen, setPaletteOpen, openNewExpense, setShortcutsOpen } = useUi();
  const { toggle } = useTheme();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const deferred = useDeferredValue(query);
  const { data: categories = [] } = useCategories();
  const parsed = useMemo(() => parseFilterQuery(deferred, categories), [deferred, categories]);
  // cmdk won't auto-select a force-mounted item, so select the parsed filter result ourselves.
  const [selected, setSelected] = useState("");
  useEffect(() => {
    if (parsed) setSelected(FILTER_VALUE);
  }, [parsed]);

  const { data: preview } = useQuery({
    queryKey: ["palette-preview", parsed?.filters],
    queryFn: () => api.listExpenses({ view: "all", filters: parsed!.filters }),
    enabled: paletteOpen && !!parsed,
  });
  const { data: recent } = useExpenses({ view: "all", filters: {} });

  const run = (fn: () => void) => {
    setPaletteOpen(false);
    setQuery("");
    // Let the dialog close before opening the next overlay.
    setTimeout(fn, 0);
  };

  const parsedLabel = (() => {
    if (!parsed) return "";
    const cat = parsed.filters.categoryIds?.length === 1 ? categories.find((c) => c.id === parsed.filters.categoryIds![0])?.name.toLowerCase() : null;
    const n = preview?.total;
    return `Show ${n ?? "…"} ${cat ? `${cat} ` : ""}expense${n === 1 ? "" : "s"}`;
  })();

  return (
    <Dialog
      open={paletteOpen}
      onOpenChange={(o) => {
        setPaletteOpen(o);
        if (!o) setQuery("");
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="top-[120px] w-[620px] max-w-[calc(100%-2rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[620px]"
      >
        <DialogTitle className="sr-only">Command palette</DialogTitle>
        <DialogDescription className="sr-only">Search actions, pages and expenses</DialogDescription>
        <Command loop value={selected} onValueChange={setSelected} className="bg-card [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground">
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder="Type a command, page, or filter like “fuel last month”…"
            className="h-12 text-[15px]"
          />
          {parsed && (
            <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
              {parsed.chips.map((c) => (
                <span key={c} className="rounded-sm border border-brand bg-brand-soft px-1.5 py-0.5 text-[11px] font-medium text-brand">
                  {c}
                </span>
              ))}
            </div>
          )}
          <CommandList className="max-h-[380px] p-1.5">
            {!parsed && <CommandEmpty className="py-8 text-center text-[13px] text-muted-foreground">No matches.</CommandEmpty>}

            {parsed && (
              <CommandGroup heading="Filter" forceMount>
                <CommandItem
                  forceMount
                  value={FILTER_VALUE}
                  onSelect={() => run(() => navigate(`/expenses?${filtersToSearch("all", parsed.filters)}`))}
                  className="h-9 gap-2.5 text-[13px]"
                >
                  <SlidersHorizontal className="size-4" strokeWidth={1.8} />
                  <span>{parsedLabel}</span>
                  {preview && <span className="ml-auto text-xs text-muted-foreground num">{formatMoney(preview.sumMinor)}</span>}
                </CommandItem>
              </CommandGroup>
            )}

            <CommandGroup heading="Actions">
              <PaletteItem icon={Plus} label="New expense" keys="n" onSelect={() => run(openNewExpense)} />
              <PaletteItem icon={ScanLine} label="Scan a receipt" keys="s" onSelect={() => run(() => navigate("/scanner"))} />
              <PaletteItem
                icon={HandCoins}
                label="Record income"
                keys="i"
                onSelect={() => run(() => toast("Income entry arrives in milestone M2."))}
              />
              <PaletteItem icon={Moon} label="Toggle theme" keys="mod+shift+l" onSelect={() => run(toggle)} />
              <PaletteItem icon={Keyboard} label="Keyboard shortcuts" keys="?" onSelect={() => run(() => setShortcutsOpen(true))} />
            </CommandGroup>

            <CommandGroup heading="Go to">
              {NAV.map((n) => (
                <PaletteItem key={n.to} icon={n.icon} label={n.label} keys={n.keys} onSelect={() => run(() => navigate(n.to))} />
              ))}
            </CommandGroup>

            {recent && recent.rows.length > 0 && (
              <CommandGroup heading="Recent">
                {recent.rows.slice(0, 5).map((e) => (
                  <CommandItem
                    key={e.id}
                    value={`${e.number} ${e.vendorName} ${e.description}`}
                    onSelect={() => run(() => navigate(`/expenses?q=${encodeURIComponent(e.number)}`))}
                    className="h-9 gap-2.5 text-[13px]"
                  >
                    <span className="w-14 text-xs text-muted-foreground num">{formatShortDate(e.date)}</span>
                    <span className="truncate font-medium">{e.vendorName}</span>
                    <span className="truncate text-muted-foreground">{e.description}</span>
                    <span className="ml-auto text-xs num">{formatMoney(e.amountMinor, e.currency)}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
          <div className="flex items-center gap-3 border-t px-3 py-2 text-[11px] text-muted-foreground">
            <span>↑↓ move</span>
            <span>Enter open</span>
            <span>Esc close</span>
          </div>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

function PaletteItem({
  icon: Icon,
  label,
  keys,
  onSelect,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  keys: string;
  onSelect: () => void;
}) {
  return (
    <CommandItem value={label} onSelect={onSelect} className="h-9 gap-2.5 text-[13px]">
      <Icon className="size-4" strokeWidth={1.8} />
      <span>{label}</span>
      <Kbd keys={keys} className="ml-auto" />
    </CommandItem>
  );
}
