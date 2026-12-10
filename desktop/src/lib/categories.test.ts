import { describe, expect, it } from "vitest";
import { api } from "./api";
import { findOrCreateCategory, nextCategoryColor } from "./categories";

describe("findOrCreateCategory", () => {
  it("creates a new income category once, then reuses it by name", async () => {
    const before = (await api.listCategories()).filter((c) => c.kind === "income").length;
    const a = await findOrCreateCategory("  Rental   income ", "income");
    expect(a).toMatchObject({ name: "Rental income", kind: "income" });
    const b = await findOrCreateCategory("RENTAL INCOME", "income");
    expect(b.id).toBe(a.id);
    expect((await api.listCategories()).filter((c) => c.kind === "income").length).toBe(before + 1);
  });

  it("restores an archived category instead of duplicating it", async () => {
    const a = await findOrCreateCategory("Grants", "income");
    await api.updateCategory(a.id, { archived: true });
    const b = await findOrCreateCategory("grants", "income");
    expect(b.id).toBe(a.id);
    expect(b.archived).toBeFalsy();
  });

  it("picks a colour not already used", () => {
    const color = nextCategoryColor([{ id: "x", name: "X", kind: "income", color: "#C2410C" }]);
    expect(color.toLowerCase()).not.toBe("#c2410c");
  });
});
