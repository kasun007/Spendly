#!/usr/bin/env node
/**
 * End-to-end check of the desktop mobile API over real HTTP + WebSocket, acting as a phone.
 *
 *   cargo run --example mobile_server        # in desktop/src-tauri; copy the PAIRING {...} line
 *   node desktop/scripts/fake-phone.mjs '<pairing json>' [--expect-approval]
 *
 * Steps: pair → status → WebSocket auth → upload a receipt image (with progress-free fetch) →
 * follow stages to ready_for_review → retry same upload (idempotent) → quick expense (+ retry) →
 * verify auth is enforced. Exits non-zero on the first failure.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const payload = JSON.parse(process.argv[2] ?? process.env.SPENDLY_PAIRING ?? "null");
const expectApproval = process.argv.includes("--expect-approval");
if (!payload?.code) {
  console.error("Usage: node fake-phone.mjs '<PAIRING json>' [--expect-approval]");
  process.exit(2);
}

let step = 0;
const ok = (msg) => console.log(`  ✓ ${String(++step).padStart(2)} ${msg}`);
const fail = (msg) => {
  console.error(`  ✗ ${msg}`);
  process.exit(1);
};
const assert = (cond, msg) => (cond ? ok(msg) : fail(msg));

/* 1. Find a reachable host from the QR payload (tries each address in order). */
let base = null;
for (const host of payload.hosts) {
  try {
    const res = await fetch(`http://${host}:${payload.port}/api/v1/status`, { signal: AbortSignal.timeout(2000) });
    if (res.status === 401) {
      base = `http://${host}:${payload.port}/api/v1`;
      break;
    }
  } catch {
    /* try next */
  }
}
assert(base, `desktop reachable at ${base} (LAN address from QR, not loopback)`);

/* 2. Pair */
const deviceId = `fake-${randomUUID().slice(0, 8)}`;
let res = await fetch(`${base}/pair`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ code: payload.code, deviceId, deviceName: "Fake Phone (script)", platform: "other" }),
});
const pairBody = await res.json();
assert(res.status === 200 && pairBody.token?.length === 43, `paired as ${deviceId}, got 43-char token`);
const token = pairBody.token;
const auth = { authorization: `Bearer ${token}` };

res = await fetch(`${base}/pair`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ code: payload.code, deviceId: "again", deviceName: "x", platform: "ios" }),
});
assert(res.status === 401, "pairing code cannot be reused");

/* 3. Status */
res = await fetch(`${base}/status`, { headers: auth });
const status = await res.json();
assert(res.ok && status.device.id === deviceId, `status OK: desktop "${status.desktopName}", OCR ${status.ocrAvailable ? "available" : "not installed"}`);

/* 4. WebSocket */
const wsUrl = base.replace(/^http/, "ws") + "/ws";
const events = [];
const ws = new WebSocket(wsUrl);
await new Promise((resolve, reject) => {
  ws.onopen = () => ws.send(JSON.stringify({ type: "auth", token }));
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    events.push(msg);
    if (msg.type === "hello") resolve();
  };
  ws.onerror = reject;
  setTimeout(() => reject(new Error("no hello within 5s")), 5000);
});
ok("WebSocket authenticated (hello received)");

const badWs = new WebSocket(wsUrl);
const badClose = await new Promise((resolve) => {
  badWs.onopen = () => badWs.send(JSON.stringify({ type: "auth", token: "wrong" }));
  badWs.onclose = (e) => resolve(e.code);
});
assert(badClose === 4401, "WebSocket with a bad token is closed with 4401");

/* 5. Upload */
const image = readFileSync(join(here, "../src-tauri/icons/128x128@2x.png"));
const uploadId = randomUUID();
const upload = async (id, bytes = image) => {
  const form = new FormData();
  form.append("uploadId", id);
  form.append("note", "Parking receipt");
  form.append("capturedAt", new Date().toISOString());
  form.append("file", new Blob([bytes], { type: "image/png" }), "IMG_0042.png");
  const r = await fetch(`${base}/receipts/upload`, { method: "POST", headers: { ...auth, "idempotency-key": id }, body: form });
  return { status: r.status, body: await r.json() };
};
const first = await upload(uploadId);
assert(first.status === 201 && !first.body.duplicate, `upload acknowledged: receipt ${first.body.receipt?.id}`);
const receiptId = first.body.receipt.id;

/* 6. Follow stages over WebSocket */
const waitFor = (pred, label, ms = 15000) =>
  new Promise((resolve, reject) => {
    const check = () => {
      const hit = events.find(pred);
      if (hit) return resolve(hit);
    };
    check();
    const t = setInterval(check, 50);
    setTimeout(() => {
      clearInterval(t);
      reject(new Error(`timed out waiting for ${label}`));
    }, ms);
  });
const ready = await waitFor((e) => e.type === "receipt.status" && e.receipt.id === receiptId && e.receipt.stage === "ready_for_review", "ready_for_review");
const stages = events.filter((e) => e.type === "receipt.status" && e.receipt.id === receiptId).map((e) => e.receipt.stage);
ok(`stages over WebSocket: ${[...new Set(stages)].join(" → ")}`);
if (ready.receipt.stageDetail) console.log(`       detail: ${ready.receipt.stageDetail}`);

/* 7. Idempotent retry */
const retry = await upload(uploadId);
assert(retry.status === 200 && retry.body.duplicate && retry.body.receipt.id === receiptId, "retrying the same uploadId returns the same receipt (no duplicate)");

/* 8. Validation */
const html = await upload(randomUUID(), Buffer.from("<html>not an image</html>"));
assert(html.status === 415, "non-image upload rejected with 415");

/* 9. Quick expense */
const quick = {
  clientId: randomUUID(),
  amountMinor: 125050,
  currency: "LKR",
  date: new Date().toISOString().slice(0, 10),
  vendor: "Galle Road Café",
  categoryId: "cat-food",
  paymentMethod: "Card",
  note: "From fake phone",
};
const postQuick = () =>
  fetch(`${base}/expenses/quick`, { method: "POST", headers: { ...auth, "content-type": "application/json" }, body: JSON.stringify(quick) });
res = await postQuick();
const q1 = await res.json();
assert(res.status === 201 && q1.expense.status === "draft", "quick expense saved as a desktop draft");
res = await postQuick();
const q2 = await res.json();
assert(res.status === 200 && q2.duplicate && q2.expense.id === q1.expense.id, "quick expense retry is idempotent");

/* 10. Reference data and auth enforcement */
res = await fetch(`${base}/categories`, { headers: auth });
const cats = await res.json();
assert(cats.some((c) => c.id === "cat-food"), `categories: ${cats.length}`);
res = await fetch(`${base}/receipts`);
assert(res.status === 401, "requests without a token are rejected");

/* 11. Optional: desktop approves (example server with AUTO_APPROVE=1) */
if (expectApproval) {
  const approved = await waitFor((e) => e.type === "receipt.status" && e.receipt.id === receiptId && e.receipt.stage === "approved", "approved");
  ok(`desktop approved the receipt as ${approved.receipt.expenseNumber}; phone notified over WebSocket`);
}

ws.close();
console.log(`\nAll ${step} checks passed. deviceId=${deviceId} receiptId=${receiptId}`);
process.exit(0);
