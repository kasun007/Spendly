import vendorsJson from "@shared/data/vendors.json";
import { describe, expect, it } from "vitest";
import { buildReceipts } from "./mock/receipts";
import { VENDORS } from "./mock/seed";
import { checkTotals, confidenceOf, formatRate, vatOn } from "./receipt";

describe("receipt helpers", () => {
  it("buckets confidence", () => {
    expect(confidenceOf({ value: "x", score: 0.9 })).toBe("high");
    expect(confidenceOf({ value: "x", score: 0.85 })).toBe("high");
    expect(confidenceOf({ value: "x", score: 0.7 })).toBe("medium");
    expect(confidenceOf({ value: "x", score: 0.3 })).toBe("low");
    expect(confidenceOf({ value: null, score: 0 })).toBe("none");
  });

  it("validates sample receipt totals", () => {
    for (const r of buildReceipts(new Date(2026, 11, 7))) {
      const check = checkTotals(r.items, r.subtotal.value!, r.discount.value ?? 0, r.fields.vat.value ?? 0, r.total.value!);
      expect(check, r.id).toMatchObject({ itemsMatchSubtotal: true, totalMatches: true });
    }
  });

  it("reports the difference when totals don't add up", () => {
    const items = [{ id: "a", name: "A", qtyMilli: 1000, unitMinor: 100000, totalMinor: 100000 }];
    expect(checkTotals(items, 100000, 0, 0, 105000)).toMatchObject({ totalMatches: false, totalDiff: -5000 });
  });
});


describe("shared seed data", () => {
  it("desktop sample vendors match shared/data/vendors.json", () => {
    expect(VENDORS.map((v) => v.id).sort()).toEqual(vendorsJson.map((v) => v.id).sort());
  });
});

describe("VAT suggestion", () => {
  it("adds VAT on top of the base at a rate in basis points", () => {
    expect(vatOn(1_000_000, 1800)).toBe(180_000);
    expect(vatOn(33_333, 1800)).toBe(6_000); // 59.9994 → 60.00
    expect(vatOn(0, 1800)).toBe(0);
    expect(formatRate(1800)).toBe("18%");
    expect(formatRate(750)).toBe("7.5%");
  });
});
