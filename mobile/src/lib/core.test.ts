import { describe, expect, it } from "vitest";
import {
  applyFailure,
  backoffMs,
  classifyResult,
  dueItems,
  formatAmount,
  isPrivateIpv4,
  parseDate,
  parseMoney,
  parsePairingPayload,
  recoverInterrupted,
  type QueueItem,
} from "./core";

const payload = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    v: 1,
    app: "spendly",
    desktopId: "d1",
    name: "Kasun's Mac",
    hosts: ["192.168.1.24"],
    port: 47821,
    code: "x".repeat(43),
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    ...over,
  });

describe("pairing payload", () => {
  it("accepts a valid desktop code", () => {
    const r = parsePairingPayload(payload());
    expect(r.ok && r.payload.hosts).toEqual(["192.168.1.24"]);
  });

  it("refuses public hosts and keeps only private ones", () => {
    expect(parsePairingPayload(payload({ hosts: ["8.8.8.8"] })).ok).toBe(false);
    const r = parsePairingPayload(payload({ hosts: ["8.8.8.8", "10.0.0.4"] }));
    expect(r.ok && r.payload.hosts).toEqual(["10.0.0.4"]);
  });

  it("rejects other QR codes, expired codes and bad ports", () => {
    expect(parsePairingPayload("https://example.com").ok).toBe(false);
    expect(parsePairingPayload(payload({ app: "other" })).ok).toBe(false);
    expect(parsePairingPayload(payload({ expiresAt: new Date(Date.now() - 1000).toISOString() })).ok).toBe(false);
    expect(parsePairingPayload(payload({ port: 70000 })).ok).toBe(false);
  });

  it("classifies private addresses", () => {
    expect(isPrivateIpv4("172.16.0.1")).toBe(true);
    expect(isPrivateIpv4("172.32.0.1")).toBe(false);
    expect(isPrivateIpv4("192.168.300.1")).toBe(false);
    expect(isPrivateIpv4("desktop.local")).toBe(false);
  });
});

describe("money and dates", () => {
  it("parses and formats integer minor units", () => {
    expect(parseMoney("1,250.5")).toBe(125050);
    expect(parseMoney("0.1")).toBe(10);
    expect(parseMoney("12.345")).toBeNull();
    expect(formatAmount(125050)).toBe("1,250.50");
  });

  it("parses DD/MM/YYYY strictly", () => {
    expect(parseDate("07/12/2026")).toBe("2026-12-07");
    expect(parseDate("31/02/2026")).toBeNull();
  });
});

describe("offline queue", () => {
  const item = (over: Partial<QueueItem> = {}): QueueItem =>
    ({
      kind: "receipt",
      uploadId: "u1",
      fileUri: "file:///r.jpg",
      width: 10,
      height: 10,
      note: null,
      capturedAt: "2026-12-07T10:00:00Z",
      state: "pending_sync",
      attempts: 0,
      nextAttemptAt: 0,
      lastError: null,
      receiptId: null,
      ...over,
    }) as QueueItem;

  it("backs off 5 s, 15 s, 1 min, then 5 min", () => {
    expect([1, 2, 3, 4, 9].map(backoffMs)).toEqual([5_000, 15_000, 60_000, 300_000, 300_000]);
  });

  it("classifies HTTP results", () => {
    expect(classifyResult(201)).toBe("ack");
    expect(classifyResult(200)).toBe("ack"); // idempotent duplicate is still an acknowledgement
    expect(classifyResult(0)).toBe("retry");
    expect(classifyResult(503)).toBe("retry");
    expect(classifyResult(429)).toBe("retry");
    expect(classifyResult(401)).toBe("unauthorized");
    expect(classifyResult(415)).toBe("fail");
  });

  it("keeps retrying network failures and stops on permanent ones", () => {
    const now = 1_000_000;
    const retried = applyFailure(item(), "retry", "offline", now);
    expect(retried).toMatchObject({ state: "pending_sync", attempts: 1, nextAttemptAt: now + 5_000 });
    expect(applyFailure(item(), "fail", "bad file", now)).toMatchObject({ state: "failed", lastError: "bad file" });
  });

  it("selects due items oldest first and recovers interrupted uploads", () => {
    const items = [
      item({ uploadId: "b", capturedAt: "2026-12-07T11:00:00Z" }),
      item({ uploadId: "a", capturedAt: "2026-12-07T09:00:00Z" }),
      item({ uploadId: "later", nextAttemptAt: Date.now() + 60_000 }),
      item({ uploadId: "done", state: "acknowledged" }),
    ];
    expect(dueItems(items).map((i) => i.uploadId)).toEqual(["a", "b"]);
    expect(recoverInterrupted([item({ state: "uploading" })])[0].state).toBe("pending_sync");
  });
});
