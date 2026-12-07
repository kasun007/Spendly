import { describe, expect, it } from "vitest";
import { filtersToSearch, parseFilterQuery, searchToFilters } from "./filter-query";
import { CATEGORIES } from "./mock/seed";

const now = new Date(2026, 11, 7);

describe("parseFilterQuery", () => {
  it("parses category and relative date", () => {
    const r = parseFilterQuery("fuel last month", CATEGORIES, now)!;
    expect(r.filters).toMatchObject({ categoryIds: ["cat-fuel"], from: "2026-11-01", to: "2026-11-30" });
    expect(r.chips).toEqual(["Last month", "Fuel"]);
  });

  it("parses amount comparisons", () => {
    expect(parseFilterQuery("> 10,000", CATEGORIES, now)!.filters).toEqual({ minMinor: 1000001 });
    expect(parseFilterQuery("under 500", CATEGORIES, now)!.filters).toEqual({ maxMinor: 49999 });
    expect(parseFilterQuery(">= 2,500.50", CATEGORIES, now)!.filters).toEqual({ minMinor: 250050 });
  });

  it("parses status and multi-word categories by first word", () => {
    const r = parseFilterQuery("unpaid office", CATEGORIES, now)!;
    expect(r.filters).toMatchObject({ statuses: ["unpaid"], categoryIds: ["cat-office"] });
  });

  it("returns null for plain text", () => {
    expect(parseFilterQuery("colombo grocers", CATEGORIES, now)).toBeNull();
  });
});

describe("URL filters", () => {
  it("round-trips", () => {
    const f = { search: "rice", categoryIds: ["cat-food", "cat-fuel"], minMinor: 100, from: "2026-12-01" };
    const back = searchToFilters(filtersToSearch("unpaid", f));
    expect(back.view).toBe("unpaid");
    expect(back.filters).toMatchObject(f);
  });
});
