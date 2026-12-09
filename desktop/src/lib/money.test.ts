import { describe, expect, it } from "vitest";
import {
  changePct,
  formatAmount,
  formatCompact,
  formatMoney,
  formatQty,
  lineTotal,
  parseMoney,
  parseQty,
  sumMinor,
  toInputString, convertToBase } from "./money";

describe("money", () => {
  it("formats minor units with grouping and two decimals", () => {
    expect(formatAmount(784250)).toBe("7,842.50");
    expect(formatAmount(5)).toBe("0.05");
    expect(formatAmount(0)).toBe("0.00");
    expect(formatAmount(41000000)).toBe("410,000.00");
  });

  it("uses a true minus sign and optional plus", () => {
    expect(formatAmount(-23250)).toBe("−232.50");
    expect(formatAmount(41000000, { sign: "always" })).toBe("+410,000.00");
    expect(formatMoney(-23250)).toBe("−LKR 232.50");
    expect(formatMoney(784250)).toBe("LKR 7,842.50");
  });

  it("formats compact values", () => {
    expect(formatCompact(5520000)).toBe("55.2k");
    expect(formatCompact(124050000)).toBe("1.24M");
    expect(formatCompact(50000)).toBe("500");
  });

  it("parses without floating point error", () => {
    expect(parseMoney("0.1")).toBe(10);
    expect(parseMoney("1,234.5")).toBe(123450);
    expect(parseMoney("LKR 7,842.50")).toBe(784250);
    expect(parseMoney("-200.00")).toBe(-20000);
    expect(parseMoney("(232.50)")).toBe(-23250);
    expect(parseMoney("12.345")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("")).toBeNull();
  });

  it("round-trips input strings", () => {
    expect(toInputString(123450)).toBe("1234.50");
    expect(parseMoney(toInputString(-5))).toBe(-5);
  });

  it("computes line totals with integer maths", () => {
    expect(lineTotal(22500, 31100)).toBe(699750); // 22.5 L × 311.00
    expect(lineTotal(3000, 33333)).toBe(99999);
    expect(lineTotal(1500, 33)).toBe(50); // 49.5 → 50 (half up)
  });

  it("sums and compares", () => {
    expect(sumMinor([10, 20, 30])).toBe(60);
    expect(changePct(110, 100)).toBeCloseTo(10);
    expect(changePct(10, 0)).toBeNull();
  });
});

describe("quantities", () => {
  it("parses and formats thousandths", () => {
    expect(parseQty("22.5")).toBe(22500);
    expect(parseQty("4")).toBe(4000);
    expect(parseQty("0.125")).toBe(125);
    expect(parseQty("1.2345")).toBeNull();
    expect(formatQty(22500)).toBe("22.5");
    expect(formatQty(4000)).toBe("4");
    expect(formatQty(125)).toBe("0.125");
  });
});

describe("currency conversion", () => {
  it("converts at a typed rate without floating-point drift", () => {
    expect(convertToBase(1_250, "302.75")).toBe(378_438); // USD 12.50 → LKR 3,784.38
    expect(convertToBase(100, "0.1")).toBe(10);
    expect(convertToBase(33, "3.333333")).toBe(110);
    expect(convertToBase(100, "0")).toBeNull();
    expect(convertToBase(100, "abc")).toBeNull();
    expect(convertToBase(100, "1,5")).toBeNull();
  });
});
