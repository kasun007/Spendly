# Spendly — Mobile Companion (Wi-Fi)

| | |
|---|---|
| **Status** | Draft v0.1 |
| **Date** | 2026-12-07 |
| **Related** | [Requirements](./requirements.md) · [Technical Design](./design.md) · [UI Spec](./design-spec.md) |

---

## 1. Summary

The mobile companion is a separate **React Native + Expo** app. It photographs receipts and records quick expenses, then sends them to the paired **desktop app** over the local Wi-Fi network.

The desktop runs a small authenticated HTTP + WebSocket server inside its Rust core. The **desktop stays the single source of truth**:

- An uploaded receipt becomes an item in the desktop's **review queue**.
- A quick expense becomes a **draft** on the desktop.
- Nothing becomes a final expense until the user approves it on the desktop. The phone never creates expenses on its own, so the two devices can't end up with conflicting records.

```
┌──────────── Phone (Expo) ────────────┐        same Wi-Fi         ┌──────────── Desktop (Tauri) ─────────────┐
│ Camera → crop/rotate → note          │                           │ Rust core                                 │
│ Persistent upload queue (files+JSON) │ ── HTTP (Bearer token) ─▶ │  axum server on private LAN interfaces    │
│ SecureStore: device token            │ ◀─ WebSocket events ───── │  SQLite: devices, receipts, quick drafts  │
│ Status, history, quick expense       │                           │  Pipeline: validate → enhance → OCR →     │
└──────────────────────────────────────┘                           │            extract → ready for review     │
                                                                   │  mDNS: _spendly._tcp                       │
                                                                   │ React UI: Mobile Devices page, review     │
                                                                   └───────────────────────────────────────────┘
```

---

## 2. Monorepo

```
/desktop   Tauri v2 + React + Rust (server lives in src-tauri/src/mobile/)
/mobile    Expo app
/shared    TypeScript API contract (src/mobile-api.ts) + seed data (data/*.json)
/docs      This document and the other specs
```

Both apps import `shared/` as source. The desktop uses a Vite and TypeScript path alias; the phone uses Metro `watchFolders` with a TypeScript path alias. The Rust server embeds `shared/data/*.json` with `include_str!`, so categories are the same everywhere.

---

## 3. Pairing

1. On the desktop, the user opens **Mobile Devices → Turn on**. The server starts and the page shows a QR code.
2. The QR code encodes JSON:
   ```json
   { "v": 1, "app": "spendly", "desktopId": "…", "name": "Kasun's MacBook", "hosts": ["192.168.1.24"], "port": 47821, "code": "<pairing code>" }
   ```
   The pairing code is 32 random bytes (base64url), **single use**, and valid for **5 minutes**. Generating a new QR code invalidates the previous one.
3. The phone scans the code and calls `POST /api/v1/pair` with `{ code, deviceId, deviceName, platform }`. It tries each host in turn until one answers.
4. The desktop checks the code and returns a **device token** (32 random bytes). The desktop stores only the **SHA-256 hash** of the token. The phone stores the token in **SecureStore** (Keychain / Keystore).
5. Every later request sends `Authorization: Bearer <token>`. Revoking a device on the desktop deletes its token hash. Its next request gets `401`, and any open WebSocket receives `device.revoked` and then closes.

---

## 4. API (v1)

Base: `http://<host>:<port>/api/v1`. All bodies are JSON except the upload. Errors have the shape `{ "error": { "code": "...", "message": "..." } }`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/pair` | pairing code | Exchange a pairing code for a device token |
| GET | `/status` | token | Desktop name and version, server time, this device, pending review count |
| POST | `/receipts/upload` | token | Multipart upload: `file`, `uploadId`, `note?`, `capturedAt?`. The `Idempotency-Key` header must equal `uploadId` |
| GET | `/receipts` | token | This device's receipts, newest first |
| GET | `/receipts/{id}/status` | token | One receipt's stage, details and extracted summary |
| POST | `/expenses/quick` | token | Create a **draft** on the desktop. `clientId` is the idempotency key |
| GET | `/expenses/quick` | token | This device's quick expenses with their desktop status |
| POST | `/projects` | token | Create or update a phone project (`clientId` is the key). Quick expenses may carry `projectId` |
| GET | `/projects` | token | This device's projects |
| GET | `/summary` | token | Spending today / this week / this month (like-for-like comparison, top categories) and the last 14 days, 8 weeks and 6 months, from the desktop's saved expenses |
| GET | `/categories` | token | Expense categories |
| GET | `/vendors` | token | Known vendors |
| GET | `/ws` | first message | WebSocket. The client must send `{"type":"auth","token":"…"}` within 5 seconds |

**WebSocket events** (sent from the desktop to the phone):
- `hello`
- `receipt.status`, with the full receipt summary
- `quick.status`
- `device.revoked`

### Receipt stages

`received → enhancing → ocr → extracting → ready_for_review → approved | rejected`, or `failed` (with a reason).

- When no `tesseract` binary is installed, the `ocr` stage records `ocrAvailable: false`, and the receipt goes to review for manual entry.
- `approved` includes the desktop expense number, for example `EXP-1432`.

### Idempotency and duplicates

- Uploads are unique per `(device, uploadId)`. Re-sending the same upload returns the original receipt with `duplicate: true` and doesn't process it again.
- Quick expenses are unique per `(device, clientId)`.
- The SHA-256 hash of each uploaded file is stored. An identical file from the same device is reported as a duplicate even when it has a new `uploadId`.

---

## 5. Security

| Concern | Control |
|---|---|
| Exposure | The server is **off by default** and only starts from the Mobile Devices page. It binds only to **private IPv4 interface addresses** (10/8, 172.16/12, 192.168/16), never `0.0.0.0`, and never to public addresses. Requests from non-private, non-loopback peers are rejected. |
| Authentication | Single-use, 5-minute pairing code from the QR code, then a per-device bearer token. Tokens are hashed at rest and revocable. Pairing attempts are rate-limited (10 per minute). |
| Transport | Plain HTTP on the LAN. **Anyone on the same network who can capture traffic could read receipts.** Only pair on trusted networks such as home or office Wi-Fi, never public hotspots. Certificate pinning (HTTPS with the certificate fingerprint carried in the QR code) is planned for a dev-client build, because Expo Go can't pin certificates. |
| Uploads | Limited to 15 MB per file (`413` if larger). Other request bodies are limited to 64 KB. The server checks the file's magic bytes (JPEG, PNG, WEBP or PDF) and decodes images to reject corrupt files or files over 12,000 px per side. The client-supplied file name is never used on disk; files are saved as `<uuid>.<ext>`. |
| Phone storage | The token is kept in SecureStore. Queued images are kept in the app's private document directory. |
| AI | Uploaded receipts are never sent to an external AI service unless AI assist is turned on in desktop Settings. That option is off by default and isn't part of this feature. |
| Firewall | On first start, macOS or Windows may ask whether to allow incoming connections. Allow them for **private networks only**. On Windows, choose "Private networks" and leave "Public networks" unchecked. |

---

## 6. Phone app

| # | Screen | Purpose |
|---|---|---|
| 1 | Connection | Paired desktop and online/offline status, or a prompt to pair |
| 2 | QR scanner | Scan the desktop pairing code and call `/pair` |
| 3 | Home | Capture button, quick expense, queue summary, recent uploads |
| 4 | Camera | Take a photo, or pick one from the library |
| 5 | Preview and crop | Rotate, crop with drag handles, add a note, save to the queue |
| 6 | Upload queue | Pending, uploading (with progress), failed (with retry); "Pending Sync" while offline |
| 7 | Processing status | Live stage timeline over WebSocket, plus the extracted vendor, date and total |
| 8 | Quick expense | Amount, vendor, category, payment, note. Saved as a desktop draft, and queued if offline |
| 9 | History | Receipts and quick expenses sent from this phone, with their desktop status |
| 10 | Settings | Desktop details, auto-upload on/off, retry now, disconnect (forget token) |

### Spending and projects

- **Spending** tab: daily, weekly and monthly totals from `GET /summary`, cached on the phone for offline viewing. Expenses still waiting to be sent or approved are listed separately, never mixed into the totals.
- **Projects** tab: projects (name, optional budget, note) and their expenses live on the phone and work offline. **Push to desktop** queues the project, then its unsent expenses (each with its own `clientId`, so pushing again never duplicates). The desktop's **Projects** page approves them one by one or all at once; approved expenses keep the project name.

### Offline queue

- Each capture is copied into the app's document directory and recorded in `queue.json` as `{ uploadId, fileUri, note, capturedAt, state, attempts, lastError, receiptId? }`. `uploadId` is a UUID created at capture time and reused on every retry.
- A capture is in one of these states:
  - `pending_sync`: the desktop isn't reachable
  - `uploading`
  - `acknowledged`: the desktop returned a receipt ID
  - `failed`: rejected with a 4xx error other than 408 or 429; not retried automatically
- Retries happen when the app starts, when it returns to the foreground, when the WebSocket connects, and on a back-off timer (5 s, 15 s, 1 min, then every 5 min).
- **The local file is deleted only after acknowledgement.** An acknowledged entry is kept for history.

### Discovery

The desktop advertises `_spendly._tcp.local.` over mDNS. Expo Go can't browse mDNS because that needs a native module, so the phone uses the addresses in the QR code. A dev-client build can add mDNS browsing to re-discover the desktop when its IP address changes. Until then, re-scanning the QR code updates the address.

---

## 7. Desktop UI: Mobile Devices

The page shows:
- A toggle to turn mobile connectivity on or off, with the server state.
- The LAN addresses and port.
- The pairing QR code, with a countdown and a Regenerate button.
- Paired devices, with platform, paired time, last seen, last sync and upload count, and a **Revoke** action that asks for confirmation.
- Upload history across all devices, with stage and file details.
- Firewall and network guidance.

Receipts uploaded from a phone join the **Receipt Scanner queue**, and quick expenses appear under **Expenses → Drafts**. Approving or rejecting either one on the desktop sends the result back to the phone.

---

## 8. Testing

- **Rust:** `cargo test` drives the axum router in memory. It covers pairing (valid, reused, expired), authentication, revocation, upload validation (type, size, corrupt image), idempotency, quick expense drafts, and the processing stages.
- **End-to-end without a phone:** run `cargo run --example mobile_server` to start the server against a temporary data folder. Then `node desktop/scripts/fake-phone.mjs` pairs, uploads a receipt image, follows the WebSocket stages to `ready_for_review`, posts a quick expense, and checks that retries are idempotent.
- **Real device:** run the desktop app and `npx expo start` in `mobile/`, open the app in Expo Go on a phone on the same Wi-Fi, pair, photograph a receipt, turn the desktop server off and on to test the offline queue, then approve the receipt on the desktop and watch the phone update.
