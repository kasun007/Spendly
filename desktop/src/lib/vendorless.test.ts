import { describe, expect, it } from "vitest";
import { api } from "./api";

const base = { date: "2026-12-01", vendorId: "", categoryId: "cat-food", paymentMethod: "Bank transfer" as const, status: "paid" as const, amountMinor: 8_500_000, currency: "LKR" as const };

describe("expenses without a vendor", () => {
  it("are labelled by description and don't create a vendor", async () => {
    const before = (await api.listVendors()).length;
    const e = await api.createExpense({ ...base, vendorName: "  ", description: "Rent" });
    expect(e).toMatchObject({ vendorId: "", vendorName: "Rent" });
    expect((await api.listVendors()).length).toBe(before);
    // Clearing the vendor on an existing expense works too.
    const withVendor = await api.createExpense({ ...base, vendorName: "Landlord Perera", description: "Rent" });
    const cleared = await api.updateExpense(withVendor.id, { vendorName: "" });
    expect(cleared).toMatchObject({ vendorId: "", vendorName: "Rent" });
  });

  it("fall back to the category name with no description", async () => {
    const e = await api.createExpense({ ...base, vendorName: "", description: "" });
    expect(e.vendorName).toBe((await api.listCategories()).find((c) => c.id === "cat-food")!.name);
  });
});

describe("saved expenses", () => {
  it("are saved, updated by name instead of duplicated, and deleted", async () => {
    const t = { name: "Rent", vendorName: "", description: "Monthly rent", categoryId: "cat-food", paymentMethod: "Bank transfer" as const, amountMinor: 8_500_000, currency: "LKR" as const };
    const a = await api.saveTemplate(t);
    const b = await api.saveTemplate({ ...t, name: " rent ", amountMinor: 9_000_000 });
    expect(b.id).toBe(a.id);
    const list = await api.listTemplates();
    expect(list.filter((x) => x.name.toLowerCase() === "rent")).toHaveLength(1);
    expect(list.find((x) => x.id === a.id)?.amountMinor).toBe(9_000_000);
    await api.deleteTemplate(a.id);
    expect((await api.listTemplates()).some((x) => x.id === a.id)).toBe(false);
  });
});
