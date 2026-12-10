import { describe, expect, it } from "vitest";
import { applyItemNames, itemKey } from "./analytics";
import { api } from "./api";

describe("item names", () => {
  it("applies remembered names, ignoring case and spacing of the original", () => {
    const out = applyItemNames([{ name: "NEWLANKA  keerirawsamba" }, { name: "Carrot" }], { [itemKey("Newlanka Keerirawsamba")]: "Keeri samba rice" });
    expect(out.map((i) => i.name)).toEqual(["Keeri samba rice", "Carrot"]);
  });

  it("renames the item on other expenses and remembers it", async () => {
    const { rows } = await api.listExpenses({ view: "all", filters: { vendorIds: ["ven-grocers"] } });
    const withEggs = rows.filter((e) => e.items?.some((i) => i.name === "Eggs (10)"));
    expect(withEggs.length).toBeGreaterThan(1);
    const changed = await api.renameItems([{ from: "eggs (10)", to: "Brown eggs x10" }], withEggs[0].id);
    expect(changed).toBe(withEggs.length - 1);
    const after = (await api.listExpenses({ view: "all", filters: { vendorIds: ["ven-grocers"] } })).rows;
    expect(after.some((e) => e.id !== withEggs[0].id && e.items?.some((i) => i.name === "Eggs (10)"))).toBe(false);
    expect(JSON.parse(localStorage.getItem("spendly.itemNames") ?? "{}")[itemKey("Eggs (10)")]).toBe("Brown eggs x10");
  });
});
