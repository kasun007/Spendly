import { describe, expect, it } from "vitest";
import { formatDate, previousRange, rangeFor } from "./dates";

const now = new Date(2026, 11, 7, 15, 0); // Mon 07/12/2026

describe("dates", () => {
  it("formats as DD/MM/YYYY", () => {
    expect(formatDate("2026-12-07")).toBe("07/12/2026");
  });

  it("builds preset ranges", () => {
    expect(rangeFor("month", now)).toMatchObject({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeFor("lastMonth", now)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(rangeFor("week", now)).toMatchObject({ from: "2026-12-07", to: "2026-12-13" });
  });

  it("compares month-to-date like for like", () => {
    const prev = previousRange(rangeFor("month", now), now);
    expect(prev).toEqual({ from: "2026-11-01", to: "2026-11-07", label: "vs November" });
  });

  it("compares a full last month with the month before", () => {
    const prev = previousRange(rangeFor("lastMonth", now), now);
    expect(prev).toMatchObject({ from: "2026-10-01", to: "2026-10-31" });
  });
});
