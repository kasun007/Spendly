import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { findOrCreateCategory } from "@/lib/categories";
import { useInvalidateData } from "@/lib/mutations";
import type { Category, CategoryKind } from "@/lib/types";
import { CategoryDot } from "./index";

const NEW = "__new__";

/**
 * Pick a category, or type a new one right here. A new name is saved as a category of this kind
 * (or matched to an existing one with the same name), so it's offered again next time.
 */
export function CategorySelect({
  id,
  kind,
  categories,
  value,
  onChange,
  invalid,
}: {
  id: string;
  kind: CategoryKind;
  categories: Category[];
  value: string;
  onChange: (id: string) => void;
  invalid?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const pickedNew = useRef(false);
  const invalidate = useInvalidateData();

  const add = async () => {
    const clean = name.trim();
    if (!clean) return input.current?.focus();
    setBusy(true);
    try {
      const existed = categories.some(
        (c) => c.name.toLowerCase() === clean.toLowerCase(),
      );
      const created = await findOrCreateCategory(clean, kind);
      await invalidate();
      onChange(created.id);
      setAdding(false);
      setName("");
      toast(existed ? `Using ${created.name}` : `Added ${created.name}`, {
        description: existed
          ? "You already had this category."
          : `Saved as ${kind === "income" ? "an income" : "an expense"} category for next time.`,
      });
    } catch (e) {
      toast.error("Couldn't add the category.", {
        description: String((e as { message?: string }).message ?? e),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Select
        value={value}
        onValueChange={(v) => {
          if (v === NEW) {
            setName("");
            pickedNew.current = true;
            setAdding(true);
          } else onChange(v);
        }}
      >
        <SelectTrigger
          id={id}
          className="h-[34px] w-full"
          aria-invalid={invalid}
        >
          <SelectValue placeholder="Choose…" />
        </SelectTrigger>
        <SelectContent
        onCloseAutoFocus={(e) => {
          // Leave focus in the new-category dialog instead of returning it to the dropdown.
          if (pickedNew.current) e.preventDefault();
          pickedNew.current = false;
        }}
      >
          {categories.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              <CategoryDot color={c.color} />
              {c.name}
            </SelectItem>
          ))}
          {categories.length > 0 && <SelectSeparator />}
          <SelectItem value={NEW} className="text-brand">
            <Plus className="size-3.5" aria-hidden />
            New category…
          </SelectItem>
        </SelectContent>
      </Select>
      <Dialog open={adding} onOpenChange={(o) => !busy && setAdding(o)}>
        <DialogContent
          className="sm:max-w-[460px]"
          onKeyDown={(e) => e.stopPropagation()}
        >
          <DialogHeader>
            <DialogTitle>New {kind} category</DialogTitle>
            <DialogDescription>
              It's saved and offered again next time. If you already have one
              with this name, that one is used.
            </DialogDescription>
          </DialogHeader>
          <form
            className="flex flex-col gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              void add();
            }}
          >
            <Label htmlFor={`${id}-new`} className="text-[13px]">
              Category name
            </Label>
            <Input
              id={`${id}-new`}
              ref={input}
              autoFocus
              maxLength={40}
              placeholder={
                kind === "income" ? "e.g. Rental income" : "e.g. Pet care"
              }
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-12 px-3.5 text-base md:text-base"
            />
            <DialogFooter className="mt-3">
              <Button
                type="button"
                variant="outline"
                size="lg"
                onClick={() => setAdding(false)}
                disabled={busy}
              >
                Cancel
              </Button>
              <Button type="submit" size="lg" disabled={busy || !name.trim()}>
                Add category
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
