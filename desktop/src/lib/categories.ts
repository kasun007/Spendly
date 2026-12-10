import { CATEGORY_COLORS } from "@/features/categories/category-dialog";
import { api } from "./api";
import type { Category, CategoryKind } from "./types";

/** Prefix of a category the user typed on the phone that the desktop hasn't created yet. */
export const NEW_CATEGORY_PREFIX = "new:";
export const isNewCategoryId = (id: string) => id.startsWith(NEW_CATEGORY_PREFIX);
export const newCategoryName = (id: string) => id.slice(NEW_CATEGORY_PREFIX.length).trim();

/** A colour not used yet by categories of this kind, so a new one stands out from the rest. */
export function nextCategoryColor(existing: Category[]): string {
  const used = new Set(existing.map((c) => c.color.toLowerCase()));
  const palette = CATEGORY_COLORS.filter((c) => c.name !== "Grey");
  return (palette.find((c) => !used.has(c.value.toLowerCase())) ?? palette[existing.length % palette.length]).value;
}

/**
 * The category with this name (ignoring case), restored if it was archived, or a new one. Lets a
 * name typed once be reused everywhere instead of creating near-duplicates.
 */
export async function findOrCreateCategory(name: string, kind: CategoryKind): Promise<Category> {
  const clean = name.trim().replace(/\s+/g, " ");
  const all = await api.listCategories();
  const same = all.find((c) => c.kind === kind && c.name.toLowerCase() === clean.toLowerCase());
  if (same) return same.archived ? api.updateCategory(same.id, { archived: false }) : same;
  return api.createCategory({ name: clean, kind, color: nextCategoryColor(all.filter((c) => c.kind === kind)) });
}
