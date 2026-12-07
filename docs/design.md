# Spendly — Technical Design Document

| | |
|---|---|
| **Status** | Draft v0.2 |
| **Date** | 2026-12-07 |
| **Owner** | Kasun Wickramanayake |
| **Related** | [Requirements](./requirements.md) · [UI Design Spec](./design-spec.md) |

---

## 1. Summary

Spendly is a **Tauri v2** desktop app. The UI is **React + TypeScript + Vite**, styled with Tailwind v4 and shadcn/ui as described in the [design spec](./design-spec.md). The backend is **Rust**, which owns the **SQLite** database, file storage, image enhancement and OCR. The UI talks to the backend only through typed Tauri commands. Everything runs locally; the only network call is the optional AI assist.

---

## 2. Architecture

```
┌──────────────────────────── Tauri window (WebView) ────────────────────────────┐
│ React UI                                                                        │
│  routes/  ─ Dashboard · Expenses · Income · Scanner · Budgets · Vendors …       │
│  components/ (shadcn/ui + Spendly pieces)                                       │
│  TanStack Query  ←→  lib/api.ts  (interface)                                    │
│                         ├─ api.mock.ts   (M1: typed sample data)                │
│                         └─ api.tauri.ts  (M2+: invoke("…"))                     │
└───────────────────────────────┬─────────────────────────────────────────────────┘
                                │ IPC: invoke / events
┌───────────────────────────────▼─────────────────────────────────────────────────┐
│ Rust core (src-tauri)                                                           │
│  commands/   expenses · income · receipts · budgets · vendors · categories …    │
│  services/   money · extraction · validation · duplicates · reports             │
│  pipeline/   import → enhance (image crate) → OCR (Tesseract) → extract → review │
│  db/         sqlx + SQLite (WAL) · migrations                                   │
│  storage/    $APPDATA/Spendly/{spendly.db, receipts/, backups/}                 │
└───────────────────────────────┬─────────────────────────────────────────────────┘
                                │ (optional, opt-in)
                        ┌───────▼────────┐
                        │ AI assist API  │  OCR text only → structured JSON
                        └────────────────┘
```

### 2.1 Tech Stack

| Layer | Choice | Why |
|---|---|---|
| Shell | Tauri v2 | Small binaries, Rust backend, native file and OS access |
| UI | React 19, TypeScript (strict), Vite | Fast dev loop, typed throughout |
| Styling | Tailwind CSS v4, shadcn/ui, Lucide | Matches the design spec tokens |
| Routing | React Router | Simple, well known |
| Server state | TanStack Query | Caching, optimistic updates, invalidation |
| Tables | TanStack Table + react-virtual | Sorting, selection, 50k rows |
| Forms | React Hook Form + Zod | Shared validation schemas |
| Charts | Recharts (shadcn `chart`) | Token-driven colours |
| Hotkeys / palette | react-hotkeys-hook, cmdk | Keyboard-first design |
| Toasts | sonner | Undo pattern |
| DB | SQLite via `sqlx` (Rust) | Embedded, transactional, offline |
| OCR | Tesseract 5 (bundled as a sidecar, `eng` + `sin` traineddata) | Offline, supports Sinhala |
| Image | `image` + `imageproc` crates | Deskew, contrast, thresholding |
| PDF | `pdfium-render` | Renders PDF pages for OCR |
| Secrets | `keyring` crate | AI API key in the OS keychain |
| Tests | Vitest, Testing Library, `cargo test`, Playwright (later) | |

---

## 3. Data Model (SQLite)

Money is stored as **INTEGER minor units** (`*_minor`). IDs are UUIDv7 text (they sort by time). Dates are `TEXT` in ISO `YYYY-MM-DD` and timestamps are ISO-8601 UTC.

```
categories 1──* expenses *──1 vendors
expenses   1──* expense_items
expenses   0..1── receipts 1──1 receipt_processing
categories 1──* budgets (category_id NULL = overall)
categories 1──* income
recurring_rules 1──* expenses
```

| Table | Key columns |
|---|---|
| `app_settings` | `key` PK, `value` JSON. Holds theme, currency, vat_rate_bp, ocr_languages, ai_assist, user_name |
| `categories` | id, name UNIQUE, kind (`expense`/`income`), color, archived_at |
| `vendors` | id, name, normalized_name UNIQUE, default_category_id, created_at |
| `payment_methods` | id, name (Cash, Card, Bank transfer, Cheque…), last4 |
| `expenses` | id, number (`EXP-1203`, UNIQUE), date, vendor_id, description, category_id, payment_method_id, status (`paid`/`unpaid`/`draft`), amount_minor, currency, vat_minor, discount_minor, note, receipt_id, recurring_rule_id, needs_review, created_at, updated_at, deleted_at |
| `expense_items` | id, expense_id, position, name, qty_milli, unit_minor, total_minor |
| `income` | id, date, source, category_id, amount_minor, currency, note, created_at, updated_at, deleted_at |
| `budgets` | id, category_id NULL, month (`YYYY-MM` or NULL = every month), limit_minor |
| `receipts` | id, original_path, enhanced_path, mime, pages, sha256 UNIQUE, status (`queued`/`processing`/`review`/`approved`/`draft`/`rejected`), rejected_at, created_at |
| `receipt_processing` | receipt_id PK, timings JSON, ocr_text, ocr_words JSON (bbox + conf per word), extracted JSON (fields + confidence + bbox refs), ai_used, overall_confidence |
| `recurring_rules` | id, template JSON, frequency, next_run_on, active |

`deleted_at` makes deletes soft for the 10-second undo window. A cleanup task removes soft-deleted rows after 30 days, along with rejected receipts that are 30 days old.

Indexes: `expenses(date DESC)`, `expenses(category_id, date)`, `expenses(vendor_id, date)`, `expenses(status)`, an FTS5 table over `vendor name + description + note` for search, and `receipts(sha256)` to catch exact duplicate files.

---

## 4. Tauri Commands (IPC contract)

The `Api` interface in `src/lib/api.ts` lists every command. During M1 the UI runs against `api.mock.ts`; from M2 it switches to `api.tauri.ts`.

| Command | Input → Output |
|---|---|
| `dashboard_summary` | `{ range }` → KPIs, monthly series, budgets, top categories, recent |
| `list_expenses` | `{ view, filters, sort, page }` → `{ rows, total, sumMinor }` |
| `get_expense` / `create_expense` / `update_expense` | Expense DTO |
| `delete_expenses` / `restore_expenses` | `{ ids }` |
| `bulk_update_expenses` | `{ ids, patch }` |
| `list_income` / `create_income` / … | Income DTO |
| `import_receipts` | `{ paths }` → receipt ids (starts the pipeline) |
| `get_receipt_review` | `{ id }` → images, words, extracted fields, duplicates, queue position |
| `approve_receipt` | `{ id, fields, items }` → expense |
| `save_receipt_draft` / `reprocess_receipt` / `reject_receipt` | `{ id }` |
| `list_budgets` / `upsert_budget` / `delete_budget` | |
| `list_vendors` / `merge_vendors` / `list_categories` / `upsert_category` | |
| `report` | `{ kind, range, groupBy }` |
| `export_csv` / `export_pdf` | `{ filters, path }` |
| `get_settings` / `set_setting` | |
| `backup_now` / `restore_backup` | `{ path }` |

**Events** sent from Rust to the UI: `receipt://progress` `{ id, step, pct }` and `receipt://ready` `{ id }`.

**Errors** come back as `{ code, message, hint }`, with codes such as `NOT_FOUND`, `VALIDATION`, `OCR_FAILED`, `IO`, `AI_UNAVAILABLE`. The UI turns them into the "what happened, why, what to do" alerts from the spec.

---

## 5. Receipt Pipeline

1. **Import:** copy the file into `receipts/<yyyy>/<mm>/<uuid>.<ext>` and hash it with SHA-256. If the same file was imported before, flag it as an exact duplicate.
2. **Enhance:** convert to grayscale, deskew (Hough or projection profile), apply adaptive threshold and contrast, then save `enhanced.png`. PDFs are rendered page by page first.
3. **OCR:** run Tesseract with `-l eng` or `eng+sin` and `--psm 4`, and parse the TSV output into words with bounding boxes and confidence scores.
4. **Extract (rules first):**
   - Find the vendor in the top lines, fuzzy-matched against `vendors.normalized_name`.
   - Match dates with DD/MM/YYYY, DD-MM-YY and similar patterns, and times with HH:mm.
   - Find totals by keywords (TOTAL, SUB TOTAL, DISCOUNT, VAT, CASH, CARD, VISA ****1234).
   - Detect line items as `name qty × unit = total` rows.
   - Each field's confidence combines the OCR word confidence with how well the pattern matched.
5. **AI assist (optional):** send the OCR text plus a JSON schema, and merge the result field by field, keeping the higher confidence. Mark `ai_used`.
6. **Validate:** check that the items sum to the subtotal and that subtotal − discount + VAT equals the total, all in integer arithmetic. Look for duplicates with the same vendor and total within ±1 day of the date.
7. **Review:** set the status to `review` and emit `receipt://ready`. **Nothing becomes an expense until the user approves it.**

Confidence buckets: High ≥ 0.85, Medium 0.60–0.85, Low < 0.60, and Not found when the field is null.

---

## 6. Frontend Structure

```
src/
  main.tsx, App.tsx, router.tsx
  styles/globals.css            # tokens (design-spec appendix)
  components/
    ui/                         # shadcn primitives
    app-shell/                  # Sidebar, Header, CommandPalette, ShortcutsDialog
    common/                     # KpiCard, StatusBadge, CategoryDot, Money, ConfidenceMeter,
                                # EmptyState, ErrorState, Kbd, DateRangeControl
  features/
    dashboard/  expenses/  income/  scanner/  budgets/
    vendors/    categories/  reports/  settings/
  hooks/                        # useHotkeys registry, useTheme, usePlatform
  lib/
    money.ts  dates.ts  utils.ts
    api.ts  api.mock.ts  api.tauri.ts  types.ts
    mock-data.ts
src-tauri/
  src/{main.rs, lib.rs, commands/, db/, pipeline/, services/}
  migrations/
  capabilities/default.json
```

Rules:
- Components never call `invoke` directly. They always go through `api` and TanStack Query hooks.
- All money goes through `lib/money.ts` (`parseMoney`, `formatMoney`, `sumMinor`), which never uses floats.
- Every route has a skeleton, an empty state and an error state.

---

## 7. Security & Privacy

| Concern | Mitigation |
|---|---|
| Over-broad native access | Tauri v2 capabilities allow only fs (app data and user-picked files), dialog, os, and the shell sidecar for Tesseract |
| XSS in the WebView | Strict CSP, React escaping, no remote content |
| AI data exposure | Off by default; sends OCR text only (never images); consent screen; key stored in the keychain |
| Data loss | WAL mode, transactional writes, daily rolling backups, soft delete with undo |
| CSV injection | Escape cells that start with `= + - @` |

---

## 8. Testing

| Level | Tool | Focus |
|---|---|---|
| Unit (TS) | Vitest | money/dates helpers, filter parsing for the palette, totals validation |
| Component | Vitest + Testing Library | ConfidenceMeter, StatusBadge, table selection totals |
| Unit (Rust) | cargo test | extraction parser against a corpus of real receipt OCR text, duplicate detection, migrations |
| E2E | Playwright (or WebdriverIO with tauri-driver) | Drop receipt → review → approve → appears in Expenses |
| CI | GitHub Actions | lint, `tsc --noEmit`, vitest, `cargo clippy` + `cargo test`, tauri build on 3 operating systems |

---

## 9. Build & Distribution

- `npm run tauri dev` for development, and `npm run tauri build` to produce installers (`.msi`/`.exe`, `.dmg`, `.AppImage`/`.deb`).
- Tesseract binaries and traineddata ship as a Tauri sidecar and resources for each platform.
- Updates through the Tauri updater plugin with signed releases (M5).

---

## 10. Alternatives Considered

| Option | Why not |
|---|---|
| Electron | Larger binaries and memory use; Tauri's Rust side suits the OCR pipeline |
| Web app + server (Next.js/Postgres) | Breaks the offline and local-data goals |
| tesseract.js in the WebView | Slower, and blocks the UI; native Tesseract is faster and easier to bundle with Sinhala |
| Cloud OCR (Google Vision, Textract) | Breaks offline use and privacy; kept only as a possible opt-in later |
| IndexedDB in the frontend | Weaker querying and integrity than SQLite, and harder to back up |
