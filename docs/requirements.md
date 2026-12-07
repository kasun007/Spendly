# Spendly — Requirements Document

| | |
|---|---|
| **Status** | Draft v0.2 |
| **Date** | 2026-12-07 |
| **Owner** | Kasun Wickramanayake |
| **Related** | [Technical Design](./design.md) · [UI Design Spec](./design-spec.md) |

---

## 1. Overview

Spendly is an **offline-first desktop app** (Windows, macOS, Linux) for tracking expenses and income. Its standout feature is a **receipt scanner**: drop in a photo or PDF of a bill, and Spendly reads it with OCR. Optional AI assistance then pulls out the vendor, date, items and totals. The user checks the result before anything is saved.

All data is stored locally on the user's computer. No account or internet connection is needed.

### 1.1 Problem

Small business owners, freelancers and households in Sri Lanka collect paper receipts and bills that rarely get recorded. Typing each one into a spreadsheet takes too long, and most apps only work online, use USD, or can't read local receipts, some of which are partly in Sinhala.

### 1.2 Goals

- **G1:** Recording a receipt takes under 30 seconds from drop to approved expense. Manual entry takes under 10 seconds.
- **G2:** Nothing extracted by OCR or AI is saved without the user approving it.
- **G3:** The user can see this month's spending, income, budgets and unpaid bills at a glance.
- **G4:** The app works fully offline, and the user owns their data, which they can export and back up.
- **G5:** Every action can be done from the keyboard.

### 1.3 Non-Goals (v1)

- Cloud sync, multi-device use, or user accounts
- Bank or card feed integrations
- Multi-user or shared ledgers
- A standalone mobile app. The mobile **companion** only captures and sends data to the desktop; see FR-70+.
- Payroll, invoicing, or full double-entry accounting

---

## 2. Users & Personas

| Persona | Description | Primary need |
|---|---|---|
| **Small shop owner** | Many supplier bills, some paid later | Track unpaid bills and vendor spending |
| **Freelancer** | Mixes personal and work spending, needs records for tax | Categorise, attach receipts, export with VAT |
| **Household manager** | Groceries, utilities, fuel | Monthly budgets and trends |

---

## 3. Modules

| # | Module | Summary |
|---|---|---|
| 1 | Dashboard | KPIs, monthly chart, budget use, top categories, recent transactions |
| 2 | Expenses | Table with saved views, filters, bulk actions, add/edit sheet |
| 3 | Income | Same table pattern, for income entries |
| 4 | Receipt Scanner | Upload queue, OCR + AI pipeline, review and approve |
| 5 | Budgets | Monthly limits, overall and per category |
| 6 | Vendors | Vendor list with total spend and receipt counts; merge duplicates |
| 7 | Categories | Expense/income categories with colours |
| 8 | Reports | Trends, category and vendor breakdowns, CSV/PDF export |
| 9 | Settings | Currency, theme, OCR languages, AI assist, VAT rate, backup |
| 10 | Mobile Devices | Pair the mobile companion over Wi-Fi, manage devices, see uploads ([design](./mobile-companion.md)) |

---

## 4. Functional Requirements

Priority uses MoSCoW: **M**ust / **S**hould / **C**ould.

### 4.1 Expenses & Income
| ID | Requirement | Priority |
|---|---|---|
| FR-01 | Create an expense with: date, vendor, description, category, payment method, status (paid/unpaid), amount, currency, an optional VAT amount, a note, and an optional receipt attachment. | M |
| FR-02 | Edit, delete (with confirmation) and undo the latest change through a toast. | M |
| FR-03 | List expenses with sorting, pagination and search, plus filters for date, category, payment method, vendor and status. | M |
| FR-04 | Saved views: All, Unpaid, Recurring, Drafts, Needs review. | M |
| FR-05 | Bulk actions on selected rows: mark as paid, change category, export, delete. | S |
| FR-06 | Record income with date, source, category, amount and a note. | M |
| FR-07 | Recurring expenses (weekly or monthly) that create a draft when due. | C |
| FR-08 | Expense IDs are human-readable and sequential (`EXP-1203`). | S |

### 4.2 Receipt Scanner
| ID | Requirement | Priority |
|---|---|---|
| FR-20 | Import receipts by drag and drop anywhere in the app, by file dialog, or by pasting (Ctrl/⌘ V). Accepts jpg, jpeg, png, webp and pdf. | M |
| FR-21 | Keep the original file and an enhanced copy (deskewed, contrast-adjusted). | M |
| FR-22 | Run OCR (Tesseract 5) in English, and in English + Sinhala when that is turned on. Store the word bounding boxes. | M |
| FR-23 | Extract fields (vendor, receipt number, date, time, category, payment method, currency, VAT, line items, subtotal, discount, total), each with a confidence score. | M |
| FR-24 | Optional AI assist improves extraction. It is off by default. When it is on, only the OCR text is sent, and only with the user's consent. | S |
| FR-25 | Review screen: original/enhanced viewer with zoom and rotate, matching boxes highlighted, editable fields, and editable line items. | M |
| FR-26 | Check that the items add up to the subtotal, and that the subtotal minus the discount plus VAT equals the total. Show any difference. | M |
| FR-27 | Detect possible duplicates (same vendor, date and total). | S |
| FR-28 | Approve and save (creates the expense), Save as draft, Process again, or Reject. Rejected files are kept for 30 days. | M |
| FR-29 | Match vendors to existing ones and suggest a category from that vendor's history. | S |

### 4.3 Budgets, Vendors, Categories
| ID | Requirement | Priority |
|---|---|---|
| FR-40 | Monthly budgets, overall and per category, showing used, remaining and status (ok < 90%, near limit ≥ 90%, over > 100%). | M |
| FR-41 | Vendors: list, edit, merge duplicates, see total spend and receipt count. | S |
| FR-42 | Categories: create, rename, recolour, archive. Archived categories stay attached to past records. Seed the default set from the design spec. | M |

### 4.4 Dashboard & Reports
| ID | Requirement | Priority |
|---|---|---|
| FR-50 | Dashboard with a date range picker; KPIs for expenses, income, net balance and outstanding amount, each with a comparison to the previous period; a 12-month bar chart; budget use; top categories; recent transactions. | M |
| FR-51 | Reports by category, vendor and month, for any date range. | S |
| FR-52 | Export CSV (all fields) and a PDF summary. | S |

### 4.5 App-wide
| ID | Requirement | Priority |
|---|---|---|
| FR-60 | Command palette (Ctrl/⌘ K) with navigation, actions and plain-language filters ("fuel last month"). | M |
| FR-61 | The global keyboard shortcuts listed in design-spec §6. | M |
| FR-62 | Light, dark and system theme, saved between sessions. | M |
| FR-63 | Settings: default currency (LKR), VAT rate, OCR languages, AI assist on/off and API key, data folder location. | M |
| FR-64 | Back up and restore the database to or from a file. | S |

### 4.6 Mobile companion ([design](./mobile-companion.md))
| ID | Requirement | Priority |
|---|---|---|
| FR-70 | The desktop runs an authenticated local HTTP + WebSocket server that is off by default and only listens on private LAN interfaces. | M |
| FR-71 | Pair a phone by scanning a QR code with a single-use pairing code valid for 5 minutes. Each device gets a revocable token. | M |
| FR-72 | The phone captures a receipt (camera or library), crops and rotates it, adds a note, and uploads it with progress shown. | M |
| FR-73 | The desktop acknowledges the upload, processes it (enhance, OCR when available, extract) and pushes stage updates to the phone. | M |
| FR-74 | Uploads go into a persistent offline queue with idempotent retries. A local file is deleted only after the desktop acknowledges it. | M |
| FR-75 | Quick expenses from the phone become desktop drafts. The phone never creates final records. | M |
| FR-76 | A Mobile Devices page shows server status, LAN address, pairing QR code, devices, last sync, upload history and revoke. | M |
| FR-77 | The desktop advertises itself over mDNS as `_spendly._tcp`. | S |

---

## 5. Non-Functional Requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Offline | Every feature except AI assist works with no network. Fonts and OCR models are bundled. |
| NFR-02 | Performance | App ready within 2 s of launch. Table interactions take under 100 ms with 50k rows (virtualised). |
| NFR-03 | Performance | OCR plus extraction for a typical phone photo takes under 5 s on a mid-range laptop. |
| NFR-04 | Data integrity | Money is stored as integer minor units. All arithmetic uses integers. Database writes are transactional. |
| NFR-05 | Privacy | Data stays local. The AI API key is stored in the OS keychain. No telemetry without opt-in. |
| NFR-06 | Security | Tauri capabilities are restricted to the APIs the app needs. A strict CSP is applied. File access is limited to the app data folder and files the user picks. |
| NFR-07 | Accessibility | Contrast of at least 4.5:1, colour never used as the only signal, full keyboard operation, respects reduced motion. |
| NFR-08 | Locale | Dates show as DD/MM/YYYY, times as 24-hour, currency as ISO codes (LKR). Sinhala text renders correctly. |
| NFR-09 | Reliability | SQLite in WAL mode. Automatic daily backup with 7 copies kept. |
| NFR-10 | Quality | Unit tests cover money and date helpers, the extraction parser and totals validation. CI runs lint, type-check and tests. |

---

## 6. Acceptance Criteria (selected)

- **Receipt → expense:** Given a clear receipt photo, when I drop it on the app, the review screen opens with the vendor, date and total filled in. When I press Ctrl/⌘ Enter, an expense `EXP-####` appears in Expenses with the receipt attached, and the Undo toast removes it.
- **Uncertain field:** When a field's confidence is below 0.6, it is highlighted in warning colour, Tab moves focus to it, and its label shows "Low".
- **Totals mismatch:** When the items add up to 1,000.00 but the total is 1,050.00, the validation line warns "Off by LKR 50.00".
- **Duplicate:** When an expense already exists with the same vendor, date and total, the review screen shows the duplicate alert.
- **Budget:** With a Food budget of 20,000.00 and 18,500.00 spent, Food shows "Near limit" in warning colour.
- **Offline:** With the network disabled, every module except AI assist works.

---

## 7. Release Plan

| Milestone | Scope |
|---|---|
| **M1: Shell & UI** | Theme, app shell, routing, hotkeys, command palette; Dashboard, Expenses and Receipt review using mock data |
| **M2: Local data** | SQLite schema and migrations, Tauri commands, expenses/income/categories/vendors CRUD backed by real data |
| **M3: Scanner** | Import, enhancement, Tesseract OCR, rules-based extraction, review → approve flow |
| **M4: Budgets & reports** | Budgets, reports, CSV/PDF export, backup and restore |
| **M4.5: Mobile companion** | Desktop LAN server, pairing, receipt upload pipeline, Expo app with offline queue |
| **M5: AI & polish** | Optional AI assist, duplicate detection, recurring expenses, installers and auto-update |

---

## 8. Open Questions

1. Which AI provider should AI assist use (Claude API is the default assumption), and should a local model also be supported?
2. Do we need separate business and personal "books"?
3. Should VAT be tracked per item or only per receipt?
4. What code-signing and distribution route will we use (direct download, Microsoft Store, Mac App Store)?
