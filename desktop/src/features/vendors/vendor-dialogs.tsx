import { useEffect, useState } from "react";
import { CategoryDot } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMoney } from "@/lib/money";
import { useMergeVendors, useSaveVendor } from "@/lib/mutations";
import { useCategories } from "@/lib/queries";
import type { VendorStat } from "@/lib/types";
import { cn } from "@/lib/utils";

const NONE = "__none";

export function VendorDialog({ vendor, onOpenChange }: { vendor: VendorStat | null; onOpenChange: (open: boolean) => void }) {
  const save = useSaveVendor();
  const { data: categories = [] } = useCategories();
  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState<string>(NONE);

  useEffect(() => {
    if (!vendor) return;
    setName(vendor.name);
    setCategoryId(vendor.defaultCategoryId ?? NONE);
  }, [vendor]);

  const choices = categories.filter((c) => c.kind === "expense" && (!c.archived || c.id === vendor?.defaultCategoryId));
  const error = !name.trim() ? "Enter a name." : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!vendor || error) return;
    await save.mutateAsync({ id: vendor.id, patch: { name, defaultCategoryId: categoryId === NONE ? undefined : categoryId } });
    onOpenChange(false);
  };

  return (
    <Dialog open={!!vendor} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">Edit vendor</DialogTitle>
            <DialogDescription className="text-xs">
              Renaming updates all {vendor?.expenseCount ?? 0} of this vendor's expenses. The default category is suggested when you add a new one.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="vendor-name" className="text-xs font-normal text-muted-foreground">
              Name
            </Label>
            <Input id="vendor-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-invalid={!!error} />
            {error && (
              <p role="alert" className="text-[11px] text-destructive">
                {error}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="vendor-category" className="text-xs font-normal text-muted-foreground">
              Default category
            </Label>
            <Select value={categoryId} onValueChange={setCategoryId}>
              <SelectTrigger id="vendor-category" className="h-[34px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>None</SelectItem>
                {choices.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    <span className="flex items-center gap-2">
                      <CategoryDot color={c.color} />
                      {c.name}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending || !!error}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Pick which vendor to keep; every other vendor's expenses move to it. */
export function MergeDialog({ vendors, onOpenChange }: { vendors: VendorStat[] | null; onOpenChange: (open: boolean) => void }) {
  const merge = useMergeVendors();
  const [keepId, setKeepId] = useState<string>("");

  useEffect(() => {
    if (!vendors?.length) return;
    // Suggest keeping the one with the most history.
    setKeepId([...vendors].sort((a, b) => b.expenseCount - a.expenseCount)[0].id);
  }, [vendors]);

  const keep = vendors?.find((v) => v.id === keepId);
  const others = vendors?.filter((v) => v.id !== keepId) ?? [];
  const moving = others.reduce((n, v) => n + v.expenseCount, 0);

  const submit = async () => {
    if (!keep) return;
    await merge.mutateAsync({ targetId: keep.id, sourceIds: others.map((v) => v.id), targetName: keep.name });
    onOpenChange(false);
  };

  return (
    <Dialog open={!!vendors} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle className="text-sm font-semibold">Merge {vendors?.length ?? 0} vendors</DialogTitle>
          <DialogDescription className="text-xs">Choose the name to keep. Expenses from the others move to it, and the others are removed.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Vendor to keep" className="flex flex-col gap-1.5">
          {vendors?.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={v.id === keepId}
              onClick={() => setKeepId(v.id)}
              className={cn(
                "flex items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                v.id === keepId ? "border-brand bg-brand-soft" : "hover:bg-muted",
              )}
            >
              <span className={cn("grid size-4 place-items-center rounded-full border", v.id === keepId && "border-brand")}>
                {v.id === keepId && <span className="size-2 rounded-full bg-brand" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium">{v.name}</span>
                <span className="block text-xs text-muted-foreground num">
                  {v.expenseCount} expense{v.expenseCount === 1 ? "" : "s"} · {formatMoney(v.totalMinor)}
                </span>
              </span>
              {v.id === keepId && <span className="text-[11px] font-medium text-brand">Keep</span>}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground num">
          {moving} expense{moving === 1 ? "" : "s"} will move to <span className="font-medium text-foreground">{keep?.name}</span>. This can't be undone.
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!keep || merge.isPending}>
            Merge into {keep?.name ?? "…"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
