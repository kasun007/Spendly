import { describe, expect, it } from "vitest";
import {
  budgetStatus,
  buildBudgetMonth,
  buildReport,
  categoryStats,
  duplicateVendorGroups,
  looksLikeSameVendor,
  dueOccurrences,
  itemPriceHistory,
  monthsBetween,
  nextOccurrence,
  projectMonth,
  normalizeVendorName,
  suggestLimit,
  vendorStats,
} from "./analytics";
import { mergeSaved } from "./ledger";
import type { Category, Expense, Income } from "./types";

const exp = (p: Partial<Expense> & Pick<Expense, "date" | "amountMinor">): Expense => ({
  id: `e-${Math.random()}`,
  number: "EXP-1",
  vendorId: "v1",
  vendorName: "Shop",
  description: "",
  categoryId: "cat-food",
  paymentMethod: "Card",
  status: "paid",
  currency: "LKR",
  recurring: false,
  needsReview: false,
  ...p,
});
const cats: Category[] = [
  { id: "cat-food", name: "Food", color: "#000", kind: "expense" },
  { id: "cat-fuel", name: "Fuel", color: "#000", kind: "expense" },
];

describe("budgets", () => {
  it("classifies ok / near / over per FR-40", () => {
    expect(budgetStatus(1_799_900, 2_000_000)).toBe("ok"); // 89.995%
    expect(budgetStatus(1_800_000, 2_000_000)).toBe("near"); // exactly 90%
    expect(budgetStatus(0, 0)).toBe("ok");
    expect(budgetStatus(1, 0)).toBe("over");
  });
  it("matches the acceptance example: Food 18,500 of 20,000 is near the limit", () => {
    expect(budgetStatus(1_850_000, 2_000_000)).toBe("near");
    expect(budgetStatus(1_700_000, 2_000_000)).toBe("ok");
    expect(budgetStatus(2_000_000, 2_000_000)).toBe("near");
    expect(budgetStatus(2_000_001, 2_000_000)).toBe("over");
  });

  it("builds a month with remaining, projection, history and unbudgeted spend", () => {
    const expenses = [
      exp({ date: "2026-12-02", amountMinor: 1_000_000 }),
      exp({ date: "2026-12-05", amountMinor: 500_000, categoryId: "cat-fuel" }),
      exp({ date: "2026-11-10", amountMinor: 900_000 }),
      exp({ date: "2026-10-10", amountMinor: 600_000 }),
    ];
    const m = buildBudgetMonth(
      "2026-12",
      [
        { id: "b0", categoryId: null, limitMinor: 3_000_000 },
        { id: "b1", categoryId: "cat-food", limitMinor: 2_000_000 },
      ],
      expenses,
      cats,
      new Date(2026, 11, 10),
    );
    expect(m.isCurrent).toBe(true);
    expect(m.daysElapsed).toBe(10);
    expect(m.overall?.spentMinor).toBe(1_500_000);
    const food = m.categories[0];
    expect(food).toMatchObject({ name: "Food", spentMinor: 1_000_000, remainingMinor: 1_000_000, status: "ok" });
    // Spent 10,000 + a typical month (5,000) × 21 of 31 days left.
    expect(food.projectedMinor).toBe(1_000_000 + Math.round((500_000 * 21) / 31));
    expect(m.overall?.projectedMinor).toBe(1_500_000 + Math.round((500_000 * 21) / 31));
    expect(food.avg3Minor).toBe(500_000); // (9,000 + 6,000 + 0) / 3
    expect(m.unbudgeted).toEqual([{ categoryId: "cat-fuel", spentMinor: 500_000, avg3Minor: 0 }]);
  });

  it("doesn't count a monthly bill twice in the projection", () => {
    const bills = ["2026-09-05", "2026-10-05", "2026-11-05", "2026-12-05"].map((date) =>
      exp({ date, amountMinor: 1_200_000, categoryId: "cat-fuel", recurring: true }),
    );
    const m = buildBudgetMonth("2026-12", [{ id: "b", categoryId: "cat-fuel", limitMinor: 1_500_000 }], bills, cats, new Date(2026, 11, 8));
    expect(m.categories[0].projectedMinor).toBeNull(); // no everyday spending history: nothing to extend
    expect(m.categories[0].avg3Minor).toBe(1_200_000);
  });

  it("projects without multiplying one-off spending", () => {
    expect(projectMonth(2_450_000, 1_000_000, 8, 31)).toBe(2_450_000 + Math.round((1_000_000 * 23) / 31));
    expect(projectMonth(100, 0, 8, 31)).toBeNull();
    expect(projectMonth(100, 3100, 31, 31)).toBe(100);
  });

  it("suggests a rounded limit", () => {
    expect(suggestLimit(1_234_567)).toBe(1_300_000);
    expect(suggestLimit(0)).toBe(100_000);
  });
});

describe("vendors", () => {
  it("normalises names", () => {
    expect(normalizeVendorName("Keells Super (Pvt) Ltd.")).toBe("keells super");
    expect(normalizeVendorName("Galle Road Café")).toBe("galle road cafe");
  });

  it("spots likely duplicates without merging different shops", () => {
    expect(looksLikeSameVendor("Keells", "Keells Super")).toBe(true);
    expect(looksLikeSameVendor("Galle Road Cafe", "Galle Road Café")).toBe(true);
    expect(looksLikeSameVendor("PickMe", "Pick Me")).toBe(true);
    expect(looksLikeSameVendor("Kandy Pharmacy", "Kandy Pharmcy")).toBe(true);
    expect(looksLikeSameVendor("Cargills", "Keells")).toBe(false);
    expect(looksLikeSameVendor("SPAR", "STAR")).toBe(false); // too short for typo matching
    expect(looksLikeSameVendor("City Cinema", "City Clinic")).toBe(false);
  });

  it("groups duplicates transitively", () => {
    const groups = duplicateVendorGroups([
      { id: "1", name: "Keells" },
      { id: "2", name: "Keells Super" },
      { id: "3", name: "KEELLS SUPER (PVT) LTD" },
      { id: "4", name: "Arpico" },
    ]);
    expect(groups.map((g) => g.map((v) => v.id).sort())).toEqual([["1", "2", "3"]]);
  });

  it("computes per-vendor stats", () => {
    const [s] = vendorStats(
      [{ id: "v1", name: "Shop" }],
      [
        exp({ date: "2026-12-01", amountMinor: 100, receiptId: "r" }),
        exp({ date: "2026-11-01", amountMinor: 200, status: "unpaid", categoryId: "cat-fuel" }),
        exp({ date: "2026-10-01", amountMinor: 300, categoryId: "cat-fuel" }),
      ],
      "2026-11-01",
      "2026-12-31",
    );
    expect(s).toMatchObject({ expenseCount: 3, receiptCount: 1, totalMinor: 600, rangeMinor: 300, unpaidMinor: 200, lastDate: "2026-12-01", topCategoryId: "cat-fuel" });
  });
});

describe("categories", () => {
  it("counts usage across expenses and income", () => {
    const income: Income[] = [{ id: "i", date: "2026-12-01", source: "X", categoryId: "cat-client", amountMinor: 50, currency: "LKR" }];
    const stats = categoryStats([exp({ date: "2026-12-03", amountMinor: 10 }), exp({ date: "2026-11-03", amountMinor: 5 })], income, new Date(2026, 11, 8));
    expect(stats.find((s) => s.categoryId === "cat-food")).toEqual({ categoryId: "cat-food", count: 2, thisMonthMinor: 10, lastDate: "2026-12-03" });
    expect(stats.find((s) => s.categoryId === "cat-client")?.count).toBe(1);
  });
});

describe("reports", () => {
  it("lists every month in a range", () => {
    expect(monthsBetween("2026-11-15", "2027-01-02")).toEqual(["2026-11", "2026-12", "2027-01"]);
  });

  it("aggregates by month, category, vendor and payment with previous-period comparison", () => {
    const expenses = [
      exp({ date: "2026-11-05", amountMinor: 1000, vendorId: "a", vendorName: "A" }),
      exp({ date: "2026-12-05", amountMinor: 3000, vendorId: "b", vendorName: "B", categoryId: "cat-fuel", paymentMethod: "Cash" }),
      exp({ date: "2026-12-06", amountMinor: 500, vendorId: "a", vendorName: "A" }),
      exp({ date: "2026-10-05", amountMinor: 700 }),
    ];
    const income: Income[] = [{ id: "i", date: "2026-12-01", source: "X", categoryId: "cat-client", amountMinor: 9000, currency: "LKR" }];
    const r = buildReport(
      { preset: "custom", from: "2026-11-01", to: "2026-12-31" },
      { from: "2026-09-01", to: "2026-10-31", label: "vs previous" },
      expenses,
      income,
    );
    expect(r.totals).toEqual({ expenseMinor: 4500, incomeMinor: 9000, expenseCount: 3, previousExpenseMinor: 700, previousIncomeMinor: 0, vatMinor: 0 });
    expect(r.vatByQuarter).toEqual([{ quarter: "2026-Q4", vatMinor: 0, grossMinor: 0, count: 0 }]);
    expect(r.monthly).toEqual([
      { month: "2026-11", expenseMinor: 1000, incomeMinor: 0 },
      { month: "2026-12", expenseMinor: 3500, incomeMinor: 9000 },
    ]);
    expect(r.byCategory[0]).toEqual({ categoryId: "cat-fuel", totalMinor: 3000, count: 1, previousMinor: 0, trend: [0, 3000] });
    expect(r.byCategory[1]).toEqual({ categoryId: "cat-food", totalMinor: 1500, count: 2, previousMinor: 700, trend: [1000, 500] });
    expect(r.byVendor.map((v) => [v.name, v.totalMinor, v.lastDate])).toEqual([["B", 3000, "2026-12-05"], ["A", 1500, "2026-12-06"]]);
    expect(r.byPayment).toEqual([{ method: "Cash", totalMinor: 3000, count: 1 }, { method: "Card", totalMinor: 1500, count: 2 }]);
    expect(r.expenses).toHaveLength(3);
  });
});

describe("saved records over demo data", () => {
  it("overrides, deletes and appends by id", () => {
    const seed = [{ id: "a", v: 1 }, { id: "b", v: 1 }, { id: "c", v: 1 }];
    expect(mergeSaved(seed, [{ id: "b", v: 2 }, { id: "c", deleted: true }, { id: "d", v: 9 }])).toEqual([{ id: "a", v: 1 }, { id: "b", v: 2 }, { id: "d", v: 9 }]);
  });
});

describe("recurring", () => {
  it("steps weekly and monthly, keeping the day of the month", () => {
    expect(nextOccurrence("2026-12-08", "weekly")).toBe("2026-12-15");
    expect(nextOccurrence("2026-01-31", "monthly")).toBe("2026-02-28");
    expect(nextOccurrence("2026-02-28", "monthly", 31)).toBe("2026-03-31");
    expect(nextOccurrence("2026-12-05", "monthly")).toBe("2027-01-05");
  });

  it("lists what's due and the next date, catching up after a gap", () => {
    expect(dueOccurrences("2026-12-10", "monthly", "2026-12-09")).toEqual({ due: [], next: "2026-12-10" });
    expect(dueOccurrences("2026-10-31", "monthly", "2026-12-31")).toEqual({ due: ["2026-10-31", "2026-11-30", "2026-12-31"], next: "2027-01-31" });
    expect(dueOccurrences("2026-12-01", "weekly", "2026-12-09").due).toEqual(["2026-12-01", "2026-12-08"]);
    expect(dueOccurrences("2020-01-01", "weekly", "2026-12-09").due).toHaveLength(12);
  });
});

describe("VAT by quarter", () => {
  it("sums VAT per calendar quarter in the range", () => {
    const r = buildReport(
      { preset: "year", from: "2026-01-01", to: "2026-12-31" },
      { from: "2025-01-01", to: "2025-12-31", label: "vs 2025" },
      [
        exp({ date: "2026-02-10", amountMinor: 11_800, vatMinor: 1_800 }),
        exp({ date: "2026-03-31", amountMinor: 5_900, vatMinor: 900 }),
        exp({ date: "2026-11-01", amountMinor: 1_180, vatMinor: 180 }),
        exp({ date: "2026-11-02", amountMinor: 5_000 }),
      ],
      [],
    );
    expect(r.totals.vatMinor).toBe(2_880);
    expect(r.vatByQuarter).toEqual([
      { quarter: "2026-Q1", vatMinor: 2_700, grossMinor: 17_700, count: 2 },
      { quarter: "2026-Q2", vatMinor: 0, grossMinor: 0, count: 0 },
      { quarter: "2026-Q3", vatMinor: 0, grossMinor: 0, count: 0 },
      { quarter: "2026-Q4", vatMinor: 180, grossMinor: 1_180, count: 1 },
    ]);
  });
});

describe("item prices", () => {
  it("tracks each item's unit price over time, ignoring case and spacing", () => {
    const item = (name: string, unitMinor: number, qtyMilli = 1000) => ({ name, unitMinor, qtyMilli, totalMinor: (unitMinor * qtyMilli) / 1000 });
    const series = itemPriceHistory([
      exp({ date: "2026-10-01", amountMinor: 1, number: "EXP-1", items: [item("Eggs (10)", 60_000), item("Milk 1L", 48_000)] }),
      exp({ date: "2026-12-01", amountMinor: 1, number: "EXP-3", items: [item("EGGS  (10)", 69_000), item("Sugar", 29_000)] }),
      exp({ date: "2026-11-01", amountMinor: 1, number: "EXP-2", items: [item("Eggs (10)", 65_000), item("Milk 1L", 46_000)] }),
    ]);
    expect(series.map((s) => s.name)).toEqual(["Eggs (10)", "Milk 1L"]); // sugar bought once
    const eggs = series[0];
    expect(eggs.points.map((p) => p.unitMinor)).toEqual([60_000, 65_000, 69_000]);
    expect([eggs.firstMinor, eggs.lastMinor, eggs.minMinor, eggs.maxMinor]).toEqual([60_000, 69_000, 60_000, 69_000]);
    expect(eggs.changePct).toBeCloseTo(15);
    expect(series[1].changePct).toBeCloseTo(-4.1667, 3);
  });
});
