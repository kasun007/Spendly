# Spendly desktop

The main Spendly app and the source of truth for financial records. It also runs the small local
server that the phone companion talks to over Wi-Fi.

**Installing the app?** See the [main README](../README.md#1-install-the-desktop-app-macos). This page is
for working on the code.

## Stack

- **UI:** React 19, TypeScript, Vite, Tailwind CSS v4, shadcn/ui, TanStack Query and Table, Recharts,
  React Hook Form + Zod, sonner. jsPDF is loaded only when exporting a PDF.
- **Shell:** Tauri v2 (Rust). Records are stored in SQLite.
- **Phone server:** axum (HTTP + WebSocket) inside the Tauri process, with its own SQLite database for
  phone uploads.

## Commands

```bash
npm install
npm run tauri dev     # the desktop app with hot reload
npm run dev           # the UI in a browser at http://localhost:1420 (sample data, no phone or file features)
npm run typecheck
npm test              # Vitest unit tests
cargo test --manifest-path src-tauri/Cargo.toml   # Rust tests (ledger, extraction, phone API)
npm run build:dmg     # universal macOS installer → src-tauri/target/universal-apple-darwin/release/bundle/dmg/
```

The first `build:dmg` needs both Rust targets: `rustup target add aarch64-apple-darwin x86_64-apple-darwin`.

## How the code is organised

```
src/
  app/            routing, layout state, keyboard shortcuts
  components/     shared UI (app shell, sidebar, common pieces, shadcn components)
  features/       one folder per page: dashboard, expenses, income, projects, scanner,
                  budgets, reports, vendors, categories, mobile, settings
  lib/
    api.ts        the API every page uses (implemented by api.mock.ts)
    api.mock.ts   records in memory, written through to the Rust ledger; sample data on top
    analytics.ts  pure calculations: budgets, reports, VAT, item price history (unit-tested)
    ledger.ts     typed calls to the Rust ledger commands
    mobile*.ts    phone inbox: receipts, quick expenses, income and projects from paired phones
    backup.ts     backups and restore
src-tauri/src/
  ledger.rs       SQLite record store (expenses, income, categories, vendors, budgets,
                  recurring, saved expenses), snapshots and restore
  exports.rs      files: CSV/PDF export, backups
  mobile/
    api.rs        the phone API (routes below)
    pairing.rs    QR pairing and device tokens
    pipeline.rs   receipt processing: enhance → Tesseract OCR → extraction → optional AI assist
    extract.rs    rules that read shop, date, totals, VAT and line items from OCR text
    ai.rs         optional Claude-based second pass (off unless the user adds a key)
    summary.rs    spending, income and budget figures for the phone
    store.rs      phone uploads database
```

## Phone API

Served on the local network (default port **47821**) only while **Mobile connectivity** is on. Every
route except `/pair` needs the device token from pairing.

| Route | Purpose |
|---|---|
| `POST /api/v1/pair` | Pair a phone with the one-time code from the QR |
| `GET /api/v1/status` | Desktop name, version, OCR availability, items waiting for review |
| `POST /api/v1/receipts/upload` · `GET /api/v1/receipts` · `GET …/{id}/status` | Receipt photos and their processing stage |
| `POST/GET /api/v1/expenses/quick` | Typed expenses (become drafts to approve) |
| `POST/GET /api/v1/income/quick` | Income (becomes a draft to approve) |
| `POST/GET /api/v1/projects` | Projects pushed from the phone |
| `GET /api/v1/summary` | Today / week / month spending, trends, income and balance |
| `GET /api/v1/budgets` | This month's budget use |
| `GET /api/v1/desktop-data` | Recent expenses and income, and the desktop's version of what the phone sent |
| `GET /api/v1/templates` | Saved (reusable) expenses |
| `GET /api/v1/categories` · `/vendors` | Reference data for the phone's pickers |
| `GET /api/v1/ws` | Live events (approvals, data changes) |

The request and response types are shared with the phone in [`../shared/src/mobile-api.ts`](../shared/src/mobile-api.ts).
Changes must be additive so an older phone keeps working with a newer desktop and vice versa.

## Data on disk

`~/Library/Application Support/com.spendly.app/`: `ledger.db` (records), `mobile/` (phone uploads and
receipt images), `backups/` (automatic daily backups, last 7 days).
