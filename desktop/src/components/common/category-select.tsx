import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  const invalidate = useInvalidateData();

  const add = async () => {
    const clean = name.trim();
    if (!clean) return input.current?.focus();
    setBusy(true);
    try {
      const existed = categories.some((c) => c.name.toLowerCase() === clean.toLowerCase());
      const created = await findOrCreateCategory(clean, kind);
      await invalidate();
      onChange(created.id);
      setAdding(false);
      setName("");
      toast(existed ? `Using ${created.name}` : `Added ${created.name}`, { description: existed ? "You already had this category." : `Saved as ${kind === "income" ? "an income" : "an expense"} category for next time.` });
    } catch (e) {
      toast.error("Couldn't add the category.", { description: String((e as { message?: string }).message ?? e) });
    } finally {
      setBusy(false);
    }
  };

  if (adding)
    return (
      <div className="flex gap-1.5">
        <Input
          id={id}
          ref={input}
          autoFocus
          maxLength={40}
          placeholder={kind === "income" ? "e.g. Rental income" : "e.g. Pet care"}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              void add();
            }
            if (e.key === "Escape") {
              e.stopPropagation();
              setAdding(false);
            }
          }}
          className="h-[34px] min-w-0 flex-1"
          aria-label={`New ${kind} category name`}
        />
        <Button type="button" size="sm" className="h-[34px]" disabled={busy} onClick={() => void add()}>
          Add
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-[34px] px-2" onClick={() => setAdding(false)}>
          Cancel
        </Button>
      </div>
    );

  return (
    <Select
      value={value}
      onValueChange={(v) => {
        if (v === NEW) {
          setName("");
          setAdding(true);
        } else onChange(v);
      }}
    >
      <SelectTrigger id={id} className="h-[34px] w-full" aria-invalid={invalid}>
        <SelectValue placeholder="Choose…" />
      </SelectTrigger>
      <SelectContent>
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
  );
}
