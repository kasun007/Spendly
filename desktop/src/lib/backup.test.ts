import { describe, expect, it } from "vitest";
import { describeBackup, parseBackup } from "./backup";

const valid = {
  app: "spendly",
  format: "backup",
  version: 1,
  createdAt: "2026-12-08T10:00:00Z",
  settings: { theme: "dark", currency: "LKR", userName: "Kasun", vatRateBp: 1800 },
  nextNumber: 5003,
  records: { expense: [{ id: "e1" }, { id: "e2" }], income: [{ id: "i1" }], budget: [{ id: "b1", deleted: true }] },
};

describe("backups", () => {
  it("accepts a valid backup and fills missing kinds", () => {
    const r = parseBackup(JSON.stringify(valid));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.backup.records.category).toEqual([]);
    expect(r.backup.settings.vatRateBp).toBe(1800);
    expect(describeBackup(r.backup)).toBe("2 expenses, 1 income entry");
  });

  it("rejects anything else with a clear reason", () => {
    expect(parseBackup("not json")).toMatchObject({ ok: false, error: expect.stringContaining("valid JSON") });
    expect(parseBackup(JSON.stringify({ app: "other" }))).toMatchObject({ ok: false, error: "This file isn't a Spendly backup." });
    expect(parseBackup(JSON.stringify({ ...valid, version: 2 }))).toMatchObject({ ok: false, error: expect.stringContaining("newer version") });
    expect(parseBackup(JSON.stringify({ ...valid, records: { secrets: [] } }))).toMatchObject({ ok: false, error: expect.stringContaining("unknown data") });
    expect(parseBackup(JSON.stringify({ ...valid, records: { expense: [{ amount: 1 }] } }))).toMatchObject({ ok: false, error: expect.stringContaining("damaged") });
  });

  it("tolerates a byte-order mark", () => {
    expect(parseBackup(`\uFEFF${JSON.stringify(valid)}`).ok).toBe(true);
  });

  it("sanitises settings", () => {
    const r = parseBackup(JSON.stringify({ ...valid, settings: { theme: "neon", currency: "XYZ", userName: 5, vatRateBp: -3 } }));
    expect(r.ok && r.backup.settings).toEqual({ theme: "system", currency: "LKR", userName: "", vatRateBp: null });
  });
});
