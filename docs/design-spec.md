# Spendly: design spec for implementation

This is the written version of the [Spendly design layout](https://claude.ai/artifact/N6sqqf9p4KJVrQEqHUtgkB) prototype. It is meant to sit in the repo so Claude Code can build the UI from it.

Stack it assumes: Tauri v2, React, TypeScript, Vite, **Tailwind CSS v4**, shadcn/ui, Lucide icons, Recharts, React Hook Form and Zod. If the repo is on Tailwind v3, keep the same CSS variables and move the `@theme inline` mappings into `tailwind.config.ts` under `theme.extend.colors`.

---

## 1. Principles

1. **Quiet by default.** Neutral greys do almost all the work. There is one blue accent (`brand`). Amber (`warning`) appears only when something needs the user's attention. Red (`destructive`) is only for destructive actions and over-budget states.
2. **Keyboard first.** Every primary action has a single-key shortcut, and the command palette (Ctrl K) reaches everything.
3. **Made for checking money.** Numbers use tabular figures and are right-aligned. Every amount shows its currency. AI output is never saved without a person approving it.
4. **Dense but calm.** The base font size is 13px, the same density as Linear. Whitespace comes from consistent gaps, not from large type.
5. **Every state is designed.** Each view has a loading, empty and error state before it ships.

---

## 2. Tokens

The full stylesheet is in [`src/styles/globals.css`](../src/styles/globals.css). In short:

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | `#FFFFFF` | `#0F0F11` | Main content area |
| `sidebar` | `#F7F7F8` | `#141417` | Sidebar, table header row, document viewer |
| `card` | `#FFFFFF` | `#17171A` | Cards, dialogs, inputs |
| `muted` | `#F2F2F4` | `#1E1E22` | Segmented control track, neutral badges, skeletons |
| `border` | `#E6E6E9` | `#27272C` | Every 1px line |
| `foreground` | `#17171B` | `#ECECEF` | Body text |
| `muted-foreground` | `#5E5E68` | `#A3A3AD` | Labels, secondary text (passes 4.5:1 on both surfaces) |
| `primary` | `#17171B` | `#ECECEF` | Main action button (inverted near-black) |
| `brand` | `#3A5CCC` | `#8AA4FF` | Links, focus ring, chart highlight, Approve and save |
| `brand-soft` | `#EDF1FD` | `#1D2338` | Selected row, active filter chip, palette selection |
| `warning` / `warning-soft` | `#A1520A` / `#FDF3E7` | `#F0A458` / `#2A2015` | Unpaid, low confidence, near budget, duplicate |
| `success` | `#1D7344` | `#5BD08F` | Income amounts, passed checks |
| `destructive` | `#B4232C` | `#FF8A8F` | Delete, Reject, over budget |

**Dark mode** is a `.dark` class on `<html>`. Store the choice in `app_settings` (`theme: "light" | "dark" | "system"`) and follow `prefers-color-scheme` when it is set to system. The toggle is Ctrl Shift L.

**Category colours** are user data, not theme tokens. They show only as an 8×8px square with a 2px radius next to the category name, and never as fills or backgrounds. Default palette: Food `#C2410C`, Fuel `#2563EB`, Utilities `#7C3AED`, Transportation `#0E7490`, Office Supplies `#4D7C0F`, Rent `#9D174D`, Healthcare `#BE123C`, Entertainment `#A16207`, and `#71717A` for the rest.

### Typography

Use Inter, bundled locally with `@fontsource-variable/inter` because the app has to work offline. Turn on `tabular-nums` for every number.

| Role | Size / line height | Weight | Tailwind |
|---|---|---|---|
| Page title (H1) | 22 / 28 | 600, tracking −0.01em | `text-[22px] font-semibold tracking-tight` |
| Review panel title | 18 / 24 | 600 | `text-lg font-semibold` |
| Section title (H2, card titles) | 14 / 20 | 600 | `text-sm font-semibold` |
| Body, table cells, inputs | 13 / 19 | 400–500 | `text-[13px]` |
| Labels, meta, chart axes | 12 / 16 | 400–500 | `text-xs` |
| Micro (kbd, badges, hints) | 11 / 14 | 500 | `text-[11px]` |
| KPI value | 22 / 28 | 600 | `text-[22px] font-semibold num` with the currency code at 13px in `muted-foreground` |

### Spacing, radius and elevation

- **Spacing** follows a 4px grid. Use 4, 6, 8, 10, 12, 16, 20, 24 and 28.
  - Gap between cards: **12px** (`gap-3`).
  - Gap between page sections: **20px** (`gap-5`), or **16px** on table pages.
  - Card padding: **16–18px** (`p-4`, or `p-[18px]` for chart cards).
  - Page padding: **24px top, 28px sides** (`px-7 pt-6 pb-10`).
- **Control heights**: 32px for header and filter controls (`h-8`), 34px for page action buttons, 36px for palette rows, 44px for table rows, 38px for the table header, 28px for small buttons inside bars.
- **Radius**: chips and kbd 6px · buttons and inputs 8px · alerts and inner panels 10px · cards, dialogs and palette 12–14px.
- **Elevation**: cards have no shadow, only a 1px border. Shadows are for things that float: dialogs and palette use `0 24px 64px rgba(0,0,0,.28)`, and the selected segment uses `0 1px 2px rgba(0,0,0,.08)`. The overlay is `rgba(10,10,12,.42)`.
- **Icons**: Lucide, 16px in navigation and 14px inline, stroke width 1.8. Never use emoji.

---

## 3. App shell

```
┌──────────────┬──────────────────────────────────────────────────────────┐
│ Sidebar 232  │ Header 56: breadcrumb · [Search… Ctrl K] · theme toggle   │
│              ├──────────────────────────────────────────────────────────┤
│ Logo  [LKR]  │ Page (max-w 1360, px-7 pt-6 pb-10, flex-col gap-5)       │
│ nav × 9      │   Title row: H1 + summary line  ·  actions on the right  │
│              │   Toolbar: saved views / date range / filter chips       │
│ ───────────  │   Content: KPI grid, cards, table                        │
│ Budget meter │                                                          │
│ Offline note │                                                          │
└──────────────┴──────────────────────────────────────────────────────────┘
```

- **`AppShell`**: `flex h-screen`. The sidebar is `w-[232px] shrink-0 border-r bg-sidebar`. `main` is `flex-1 min-w-0 overflow-auto`. Below about 900px, collapse the sidebar to a 56px icon rail. You can use shadcn's `Sidebar` with `collapsible="icon"`.
- **Sidebar**
  - **Top:** a 26px rounded square logo, the word "Spendly", and a small currency badge on the right showing the default currency.
  - **Nav items:** each is `h-8 px-2.5 rounded-[7px] gap-2.5 text-sidebar-foreground`. The active item is `bg-sidebar-accent text-foreground font-medium ring-1 ring-border`. Hover uses `bg-muted`. Each item has its shortcut hint on the right (`G D` and so on). Receipt Scanner shows a count such as "3 new".
  - **Footer:** a "December budget" progress bar (6px, `bg-brand`) with "LKR 248,560 of 350,000" under it. Below that, a green dot and "Saved locally · Offline ready".
- **Header**: `h-14 px-7 border-b flex items-center gap-2.5`.
  - **Left:** a breadcrumb (parent in `muted-foreground`, current page in medium weight).
  - **Right:** a 280px search button that opens the palette and shows a `Ctrl K` kbd, then a 32px icon button for the theme.
  - Use `Ctrl` on Windows and Linux and `⌘` on macOS. Detect the platform with Tauri's `@tauri-apps/plugin-os`.
- **Page anatomy**, in this order on every page:
  1. Title row
  2. Toolbar
  3. Content

  Actions sit on the right of the title row. The main action uses the `primary` button, the secondary actions use `outline`, and each shows its shortcut in a faded 11px span.

Routes: `/` Dashboard, `/expenses`, `/income`, `/scanner` (with `/scanner/review/:receiptId`), `/budgets`, `/vendors`, `/categories`, `/reports`, `/settings`. Use React Router or TanStack Router.

---

## 4. Screens

### 4.1 Dashboard

1. **Title row**
   - **H1:** "Good afternoon, {name}".
   - **Summary line:** "Monday, 07/12/2026 · 3 receipts waiting for review".
   - **Actions:** `Scan receipt (S)` as outline and `New expense (N)` as primary.
2. **Date range**: a segmented control with Today · This week · This month · Last month · This year · Custom range…. Build it with shadcn `ToggleGroup` (type single) on a `bg-muted p-[3px] rounded-[9px]` track. The selected item is `bg-card shadow-sm font-medium`. Custom range opens a `Popover` with a `Calendar` in range mode.
3. **KPI grid**: `grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3`. There are four `KpiCard`s:
   - Expenses this month
   - Income this month
   - Net balance
   - Outstanding payments

   Each card has a label (12px muted), a value (22px semibold with an "LKR" prefix in muted), and a delta line. The delta uses `destructive` when spending rose, `success` when income rose and `warning` for outstanding, followed by "vs November".
4. **Cards grid**: `grid grid-cols-[repeat(auto-fit,minmax(360px,1fr))] gap-3`.
   - **Monthly expenses** (spans 2 columns). A Recharts `BarChart` with 12 months, bar radius `[4,4,0,0]` and `maxBarSize` 34. Past months use `chart-2` and the current month uses `chart-1`. Add a dashed average `ReferenceLine` and a value label on top of each bar in 11px muted. There is no y-axis, only a baseline. The tooltip shows "Dec 2026: LKR 249,000".
   - **Budget utilization**. Rows of name, an optional flag ("Near limit" in warning at 90% or more, "Over by X" in destructive), the used and limit amounts, and a 6px bar. The bar is brand below 90%, warning from 90% to 100% and destructive above 100%.
   - **Top categories**. Six rows in a `grid-cols-[130px_1fr_92px]` layout: name, an 8px bar (brand at 85% opacity, width relative to the largest), and the amount and share ("55.2k · 22%").
   - **Recent transactions** (spans 2 columns). Six rows with date (muted), vendor (medium weight), category (muted), status, and amount on the right. Income shows as `+410,000.00` in success colour. "View all expenses" links to `/expenses`.

### 4.2 Expenses

1. **Title row**
   - **H1:** "Expenses".
   - **Summary line:** "142 expenses this month · LKR 248,560.00 total · LKR 36,900.00 unpaid".
   - **Actions:** `Export` and `Scan receipt` as outline, and `Add expense (N)` as primary. Add expense opens a `Sheet` on the right with the form.
2. **Saved views**: underline tabs with All 142 · Unpaid 4 · Recurring 9 · Drafts 3 · Needs review 3. The active tab is `border-b-2 border-foreground font-medium`. The tab bar keeps its `-mb-px` bottom border.
3. **Filter bar**
   - **Search:** an input with a `/` kbd hint.
   - **Filter chips:** Date, Category, Payment, Vendor and Status. Inactive chips have a dashed border and show "Any". Active chips have a `border-brand bg-brand-soft` style. Each chip opens a `Popover` with a `Command` multi-select, the shadcn "faceted filter" pattern.
   - **Other controls:** "Clear filters" as a brand link, and "Group by" on the right.
4. **Bulk bar** appears when one or more rows are selected. It is a full-width bar with the colours inverted (`bg-foreground text-background`). It shows "2 selected · LKR 14,540.00", then Mark as paid · Change category · Export, then Delete… on the right, and Esc to clear the selection. Work out the selected total in integer cents.
5. **Table**: TanStack Table with shadcn `Table`, in a bordered card that can scroll sideways (minimum width 1000px).
   - **Columns:** checkbox 36 · Date 96 (sortable, default descending) · Vendor (flexible) · Description (flexible, truncated) · Category 150 (colour square and name) · Payment 110 · Status 84 · Receipt 36 · Amount 130 (right-aligned, `num`).
   - **Status badge:** Paid uses `bg-muted text-muted-foreground`. Unpaid uses `bg-warning-soft text-warning`. Both are `text-[11px] font-medium px-2 py-0.5 rounded-full`.
   - **Selected rows** use `bg-brand-soft`, and hovered rows use `bg-muted`.
   - **Footer:** "Showing 1 to 10 of 142", a keyboard hint ("J and K to move · X to select · Enter to open · E to edit"), and Previous and Next buttons.
   - Use virtualisation (`@tanstack/react-virtual`) once there are more than about 200 rows.

### 4.3 Receipt review (`/scanner/review/:id`)

Under the header, a **pipeline bar** (`h-12 border-b px-7`) holds:

- **Step pills on the left:** Upload ✓ 0.1s · Enhance ✓ 0.6s · OCR ✓ 1.1s · AI extraction ✓ 0.6s · Review ●. Finished steps use `bg-muted` and the current step uses `bg-brand-soft text-brand`.
- **On the right:** "Tesseract 5 · English + Sinhala · AI assist on", then a queue pager with ‹ "1 of 3 in queue" ›.

Below the bar is the split view. Use shadcn `ResizablePanelGroup` with a default split of 47 to 53.

**Left: the document viewer** (`bg-sidebar`)
- **Toolbar:**
  - A segmented control to switch between Original and Enhanced. Both images are stored, as the spec asks.
  - Zoom: − / 100% / + in steps of 25, from 50% to 200%.
  - Rotate 90°.
  - "Page 1 of N", with arrows for PDFs.
- **Canvas:** the image is centred and pans when it is larger than the panel. Use `react-zoom-pan-pinch` or a CSS transform.
- **Highlights:** draw OCR bounding boxes as absolutely positioned overlays. When a field on the right is hovered or focused, its box gets `bg-brand/15 ring-[1.5px] ring-brand`. This needs the OCR word boxes (`hocr` or TSV output from Tesseract) stored with `receipt_processing`.

**Right: the extracted data panel** (`bg-background`)

The body scrolls (`p-5 px-6 flex-col gap-4`) and the footer stays fixed at the bottom.

1. **Header**
   - **Title:** "Review extracted data".
   - **Subline:** "Check highlighted fields before saving. Nothing is saved until you approve."
   - **On the right:** overall confidence, "86%" in 18px semibold with a micro label under it.
2. **Duplicate alert** (shown only when one is found). Built with shadcn `Alert` in the warning variant (`bg-warning-soft`, warning icon). The text reads "Possible duplicate. EXP-1187 has the same vendor, date and total", with a Compare link and a "Not a duplicate" ghost button.
3. **Field grid**: `grid-cols-2 gap-x-3.5 gap-y-3`, built with React Hook Form and Zod. Each field has:
   - **Label row:** a label in muted text, and `ConfidenceMeter` on the right.
   - **Input:** 34px high. Low and Not found fields use `bg-warning-soft border-warning`. The focused field gets `ring-[3px] ring-brand-soft`.
   - **Hint (optional):** 11px. It is warning-coloured for uncertain fields, for example "Read as VISA ****4821. Confirm the method.", and muted otherwise, for example "Matches a saved vendor · 14 earlier receipts".
   - **Fields, in this order:** Vendor (a combobox that suggests existing vendors), Receipt number, Date, Time, Category (a combobox; the AI suggestion is marked), Payment method (select), Currency (select, LKR first), VAT.
4. **Items table**: a bordered card with the columns Item · Qty · Unit · Total.
   - Hovering a row highlights its line on the receipt.
   - An OCR flag sits inline after the name in 11px warning text, for example `OCR read "COCON.T"`.
   - Rows can be edited inline, and new rows can be added.
5. **Totals block**
   - Subtotal, then Discount (shown negative), then VAT. A missing VAT shows "Not found on receipt · add rate in Settings" in warning text.
   - Grand total is 14px semibold above a top border.
   - Below it is a **validation line**: a green check with "Items add up to the subtotal, and subtotal minus discount equals the total". When the numbers don't add up, show it in warning colour with the difference.
6. **Footer** (`border-t bg-card px-6 py-3`). On the left: `Reject` (outline, destructive text) and `Process again` (outline). In the middle, a muted hint: "Tab to next uncertain field". On the right: `Save as draft` (outline) and `Approve and save  Ctrl Enter` (filled `bg-brand`).
   - Approve shows a toast: "Expense EXP-1203 created from this receipt", with Open and Undo.
   - Reject opens an `AlertDialog`: "Reject this receipt?" The body says the extracted data is discarded and the original file stays in Receipt history for 30 days. The buttons are Cancel and Reject receipt (destructive).

**`ConfidenceMeter`**: three bars, each 4×10px with a 1px radius and 2px gaps, followed by a word. High fills 3 bars, Medium 2, Low 1 and Not found 0. The filled bars are `foreground`, or `warning` for Low and Not found, and the empty bars are `border`. Always show the word, so the meaning never depends on colour alone. Suggested thresholds: High at 0.85 or more, Medium from 0.6 to 0.85, Low below 0.6.

---

## 5. Component map (shadcn/ui → Spendly)

| Spendly piece | Build from | Notes |
|---|---|---|
| AppShell, Sidebar | `sidebar` | `collapsible="icon"`, custom active style above |
| Command palette | `command` + `dialog` (cmdk) | `CommandDialog`, groups: Actions, Go to, Recent, plus parsed filter chips |
| Date range | `toggle-group`, `popover`, `calendar` | Range mode, DD/MM/YYYY display |
| KpiCard, ChartCard | `card` | No shadow, `rounded-xl border p-4` |
| Charts | `chart` (shadcn Recharts wrapper) | Colours from `--chart-*` |
| Filter chips | `popover` + `command` + `badge` | Faceted filter pattern |
| Data table | `table` + TanStack Table | Row selection, sorting, keyboard nav |
| Status badge | `badge` | Two custom variants: `neutral`, `warning` |
| Bulk bar | Custom div | Inverted colours |
| Expense form | `sheet` + `form` (RHF + Zod) | Opens from the right, 480px wide |
| Receipt split | `resizable` | Panels can be resized |
| Upload dropzone | `react-dropzone` + Tauri file dialog | Accept jpg, jpeg, png, webp, pdf; Ctrl V to paste |
| Confidence | Custom `ConfidenceMeter` | See 4.3 |
| Alerts | `alert` | Add a `warning` variant |
| Confirm | `alert-dialog` | Only for destructive or bulk actions |
| Toasts | `sonner` | Undo action for reversible changes |
| Loading | `skeleton` (or the `.skeleton` shimmer class) | Same shape as the final layout |
| Shortcuts sheet | `dialog` | Opens with `?` |

---

## 6. Interaction patterns

### Keyboard shortcuts
Register all shortcuts in one `useHotkeys` hook (`react-hotkeys-hook`). Turn off the single-key shortcuts while an input has focus.

| Keys | Action |
|---|---|
| Ctrl/⌘ K | Command palette |
| N | New expense |
| S | Scan a receipt |
| I | Record income |
| G then D / E / I / R / B / V / C / P | Go to Dashboard / Expenses / Income / Receipt Scanner / Budgets / Vendors / Categories / Reports |
| Ctrl/⌘ , | Settings |
| / | Focus the table search |
| J / K | Next or previous row |
| X | Select the row |
| Enter / E | Open or edit the row |
| Delete | Delete the selection (asks first) |
| Ctrl/⌘ Enter | Approve and save (receipt review) |
| Tab | Next uncertain field (receipt review) |
| Ctrl/⌘ Shift L | Toggle the theme |
| ? | Show all shortcuts |
| Esc | Close the overlay or clear the selection |

### Command palette
- It is 620px wide and opens 120px from the top.
- The input is 15px. Rows are 36px with the shortcut on the right. The selected row uses `bg-brand-soft`.
- The footer hint reads "↑↓ move · Enter open · Tab add filter · Esc close".
- Parse plain queries such as "fuel last month" or "> 10,000" into filter chips, then offer "Show N fuel expenses" with the total as the first result.

### States
- **Loading**: show skeletons with the same shape as the final layout, and no spinners on full pages. OCR progress is shown per file: "Reading text · 62%" with a 4px progress bar.
- **Empty**: a 44px Lucide icon in muted colour, a 15px semibold title, one sentence, a primary and a secondary action, and the shortcut hint ("Press N or S"). Example: "No expenses yet. Add one by hand, or drop a bill or receipt here and Spendly will read it for you."
- **Error**: shown inline as an `Alert` that says what happened, why, and what to do next, with action links. Example: "Couldn't read IMG_2231.webp. The photo is too dark. Retake it in better light, or enter the details by hand. [Process again] [Enter manually]".
- **Confirmation**: use an `AlertDialog` only for delete, bulk changes and reject. State what will be lost with real numbers, for example "LKR 14,540.00 and 3 attached receipts". Everything else uses an undo toast that lasts 10 seconds.
- **Drag and drop**: dropping files anywhere in the app opens the scanner upload queue. Hook into Tauri's `onDragDropEvent`.

---

## 7. Money, dates and locale

- Store amounts as integer minor units (cents), and do arithmetic on them in the UI as well. Format only when displaying, with `Intl.NumberFormat("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 })`.
- Show the currency as the ISO code ("LKR 7,842.50") rather than "Rs", so mixed currencies are clear. The default currency is set in Settings.
- Dates show as `DD/MM/YYYY` and times as 24-hour `HH:mm`. Use `date-fns` with the `format(d, "dd/MM/yyyy")` pattern.
- Negative values use a true minus sign "−232.50". Income is prefixed with "+" and shown in `success`.
- Right-align every amount column and add `tabular-nums`.
- For OCR, load the `eng+sin` Tesseract language models when Sinhala is turned on. For Sinhala UI text, fall back to `"Noto Sans Sinhala"`.

---

## 8. Accessibility

- Text contrast is at least 4.5:1 in both themes. The token pairs above pass.
- Never use colour alone. Status has a label, confidence has a word, and categories have a name next to their colour square.
- Use real `<button>`, `<a>` and `<label>` elements. Icon-only buttons get `aria-label`. Focus rings are visible (`ring-2 ring-ring/50`).
- Dialogs trap focus, which Radix does already. Toasts use `role="status"` and alerts use `role="alert"`.
- Respect `prefers-reduced-motion` by turning off the shimmer and transitions.

---

## 9. Prompt to give Claude Code

> Read `docs/design-spec.md` and `src/styles/globals.css`. Set up the theme and the AppShell (sidebar, header, routing for the 9 modules, light and dark toggle persisted to app_settings, global hotkeys, command palette). Then build the Dashboard, Expenses and Receipt review screens exactly as specced in section 4, using shadcn/ui components from section 5. Use sample data from a typed mock module until the Tauri commands exist. Give every view a skeleton, an empty state and an error state.
