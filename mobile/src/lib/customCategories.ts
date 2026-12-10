import AsyncStorage from "@react-native-async-storage/async-storage";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Category } from "../../../shared/src/mobile-api";

const KEY = "spendly.customIncomeCategories.v1";
/** Same prefix the desktop expects: it creates (or matches by name) the category on approval. */
export const NEW_CATEGORY_PREFIX = "new:";
export const isNewCategoryId = (id: string) => id.startsWith(NEW_CATEGORY_PREFIX);

const norm = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * Income categories typed on this phone, kept so they can be picked again (even offline) until
 * the desktop has a category with the same name, at which point the desktop's one is used.
 */
export function useCustomIncomeCategories(desktop: Category[], color: string) {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    void AsyncStorage.getItem(KEY).then((raw) => raw && setNames(JSON.parse(raw) as string[]));
  }, []);

  const byName = useMemo(() => new Map(desktop.map((c) => [c.name.toLowerCase(), c])), [desktop]);

  const categories = useMemo<Category[]>(
    () => [
      ...desktop,
      ...names.filter((n) => !byName.has(n.toLowerCase())).map((n) => ({ id: `${NEW_CATEGORY_PREFIX}${n}`, name: n, color, kind: "income" as const })),
    ],
    [desktop, names, byName, color],
  );

  /** Adds a name (or finds an existing category with it) and returns the id to select. */
  const add = useCallback(
    (raw: string): string | null => {
      const name = norm(raw).slice(0, 40);
      if (!name) return null;
      const existing = byName.get(name.toLowerCase());
      if (existing) return existing.id;
      const already = names.find((n) => n.toLowerCase() === name.toLowerCase());
      if (already) return `${NEW_CATEGORY_PREFIX}${already}`;
      const next = [...names, name];
      setNames(next);
      void AsyncStorage.setItem(KEY, JSON.stringify(next));
      return `${NEW_CATEGORY_PREFIX}${name}`;
    },
    [names, byName],
  );

  /** A "new:" id whose name the desktop now has resolves to the desktop's category. */
  const resolve = useCallback(
    (id: string) => (isNewCategoryId(id) ? (byName.get(id.slice(NEW_CATEGORY_PREFIX.length).toLowerCase())?.id ?? id) : id),
    [byName],
  );

  return { categories, add, resolve };
}
