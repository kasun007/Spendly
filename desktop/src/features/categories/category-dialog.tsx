import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useSaveCategory } from "@/lib/mutations";
import type { Category, CategoryKind } from "@/lib/types";
import { cn } from "@/lib/utils";

/** Category colours: distinct in hue, readable as small swatches in light and dark themes. */
export const CATEGORY_COLORS: { value: string; name: string }[] = [
  { value: "#C2410C", name: "Orange" },
  { value: "#A16207", name: "Amber" },
  { value: "#4D7C0F", name: "Olive" },
  { value: "#15803D", name: "Green" },
  { value: "#0F766E", name: "Teal" },
  { value: "#0E7490", name: "Cyan" },
  { value: "#2563EB", name: "Blue" },
  { value: "#4F46E5", name: "Indigo" },
  { value: "#7C3AED", name: "Violet" },
  { value: "#9D174D", name: "Plum" },
  { value: "#BE123C", name: "Rose" },
  { value: "#71717A", name: "Grey" },
];

/** Create a category, or rename / recolour an existing one. */
export function CategoryDialog({
  open,
  onOpenChange,
  editing,
  kind,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editing?: Category;
  kind: CategoryKind;
}) {
  const save = useSaveCategory();
  const [name, setName] = useState("");
  const [color, setColor] = useState(CATEGORY_COLORS[0].value);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(editing?.name ?? "");
    setColor(editing?.color ?? CATEGORY_COLORS[Math.floor(Math.random() * (CATEGORY_COLORS.length - 1))].value);
    setTouched(false);
  }, [open, editing]);

  const error = touched && !name.trim() ? "Enter a name." : null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!name.trim()) return;
    await save.mutateAsync(editing ? { id: editing.id, patch: { name, color } } : { input: { name, color, kind } });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[420px]">
        <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-5">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">
              {editing ? `Edit ${editing.name}` : `New ${kind} category`}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {editing ? "Changes apply to every record in this category." : "You can rename, recolour or archive it later."}
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="category-name" className="text-xs font-normal text-muted-foreground">
              Name
            </Label>
            <Input id="category-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-invalid={!!error} />
            {error && (
              <p role="alert" className="text-[11px] text-destructive">
                {error}
              </p>
            )}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-xs text-muted-foreground">Colour</legend>
            <div role="radiogroup" aria-label="Colour" className="grid grid-cols-6 gap-2">
              {CATEGORY_COLORS.map((c) => {
                const selected = c.value.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    aria-label={c.name}
                    title={c.name}
                    onClick={() => setColor(c.value)}
                    className={cn(
                      "grid h-8 place-items-center rounded-md ring-offset-2 ring-offset-background transition-shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected && "ring-2 ring-foreground",
                    )}
                    style={{ backgroundColor: c.value }}
                  >
                    {selected && <Check className="size-4 text-white" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {editing ? "Save" : "Add category"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
