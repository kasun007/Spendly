import { describe, expect, it } from "vitest";
import { csvCell, expensesToCsv } from "./csv";
import { CATEGORIES } from "./mock/seed";
import type { Expense } from "./types";

describe("csv", () => {
  it("escapes formula prefixes", () => {
    expect(csvCell("=SUM(A1)")).toBe(`"'=SUM(A1)"`);
    expect(csvCell("+94 77")).toBe(`"'+94 77"`);
    expect(csvCell("@cmd")).toBe(`"'@cmd"`);
  });

  it("quotes commas, quotes and newlines", () => {
    expect(csvCell('Rice, "5kg"')).toBe(`"Rice, ""5kg"""`);
    expect(csvCell("plain")).toBe("plain");
  });

  it("writes amounts without floats or grouping", () => {
    const e: Expense = {
      id: "1",
      number: "EXP-1",
      date: "2026-12-07",
      vendorId: "v",
      vendorName: "Shop",
      description: "Lunch",
      categoryId: "cat-food",
      paymentMethod: "Card",
      status: "paid",
      amountMinor: 123450,
      currency: "LKR",
      recurring: false,
      needsReview: false,
    };
    const csv = expensesToCsv([e], new Map(CATEGORIES.map((c) => [c.id, c])));
    expect(csv.split("\r\n")[1]).toBe("EXP-1,07/12/2026,Shop,Lunch,Food,Card,paid,1234.50,LKR,,,,,,");
    const usd = expensesToCsv([{ ...e, originalAmountMinor: 1250, originalCurrency: "USD", fxRate: "302.75", projectName: "Trip" }], new Map(CATEGORIES.map((c) => [c.id, c])));
    expect(usd.split("\r\n")[1].endsWith(",12.50,USD,302.75,Trip")).toBe(true);
  });
});
