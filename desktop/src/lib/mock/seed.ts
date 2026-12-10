import { addDays, endOfMonth, format, getDaysInMonth, startOfMonth, subMonths } from "date-fns";
import { toISO } from "../dates";
import categoriesJson from "@shared/data/categories.json";
import vendorsJson from "@shared/data/vendors.json";
import type { Budget, Category, Expense, Income, PaymentMethod, Vendor } from "../types";

/** Deterministic PRNG so sample data is stable between reloads. */
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const CATEGORIES: Category[] = categoriesJson as Category[];

interface VendorProfile {
  vendor: Vendor;
  min: number; // whole LKR
  max: number;
  perMonth: number;
  fixedDay?: number; // recurring on this day
  method: PaymentMethod[];
  descriptions: string[];
}

const SHARED_VENDORS = vendorsJson as Vendor[];
/** Vendor identity comes from shared/data/vendors.json; the name argument documents intent and is checked in tests. */
const v = (id: string, name: string, cat: string): Vendor => {
  const shared = SHARED_VENDORS.find((x) => x.id === id);
  return shared ?? { id, name, defaultCategoryId: cat };
};

const PROFILES: VendorProfile[] = [
  { vendor: v("ven-grocers", "Colombo Fresh Grocers", "cat-food"), min: 1500, max: 9500, perMonth: 6, method: ["Card", "Cash"], descriptions: ["Weekly groceries", "Vegetables and rice", "Groceries", "Household groceries"] },
  { vendor: v("ven-cafe", "Galle Road Café", "cat-food"), min: 800, max: 3200, perMonth: 5, method: ["Card", "Cash"], descriptions: ["Lunch", "Coffee with client", "Team lunch", "Breakfast"] },
  { vendor: v("ven-spice", "Spice Garden Restaurant", "cat-food"), min: 2500, max: 7800, perMonth: 2, method: ["Card"], descriptions: ["Dinner", "Client dinner"] },
  { vendor: v("ven-fuel", "Lanka Fuel Mart", "cat-fuel"), min: 5000, max: 9000, perMonth: 4, method: ["Card", "Cash"], descriptions: ["Petrol 92", "Fuel top-up"] },
  { vendor: v("ven-power", "Ceylon Power Board", "cat-utilities"), min: 9000, max: 15000, perMonth: 1, fixedDay: 5, method: ["Bank transfer"], descriptions: ["Electricity bill"] },
  { vendor: v("ven-water", "Island Water Board", "cat-utilities"), min: 1800, max: 3200, perMonth: 1, fixedDay: 6, method: ["Bank transfer"], descriptions: ["Water bill"] },
  { vendor: v("ven-telecom", "Island Telecom", "cat-utilities"), min: 3990, max: 3990, perMonth: 1, fixedDay: 2, method: ["Card"], descriptions: ["Fibre broadband"] },
  { vendor: v("ven-ride", "PickRide Taxis", "cat-transport"), min: 450, max: 2400, perMonth: 5, method: ["Card", "Cash"], descriptions: ["Ride to office", "Airport ride", "Ride home"] },
  { vendor: v("ven-bus", "Metro Bus Card", "cat-transport"), min: 1000, max: 2000, perMonth: 1, method: ["Cash"], descriptions: ["Bus card reload"] },
  { vendor: v("ven-office", "Office Mart Colombo", "cat-office"), min: 1200, max: 14000, perMonth: 2, method: ["Card", "Cheque"], descriptions: ["Printer paper and pens", "Toner cartridge", "Stationery"] },
  { vendor: v("ven-rent", "Perera Properties", "cat-rent"), min: 85000, max: 85000, perMonth: 1, fixedDay: 1, method: ["Bank transfer"], descriptions: ["Office rent"] },
  { vendor: v("ven-pharmacy", "Kandy Pharmacy", "cat-health"), min: 600, max: 4500, perMonth: 1, method: ["Cash", "Card"], descriptions: ["Medicine", "Pharmacy"] },
  { vendor: v("ven-clinic", "Lakeside Medical Clinic", "cat-health"), min: 3500, max: 8000, perMonth: 0.4, method: ["Card"], descriptions: ["Doctor consultation"] },
  { vendor: v("ven-cinema", "City Cinema", "cat-fun"), min: 1800, max: 4500, perMonth: 1.5, method: ["Card"], descriptions: ["Movie night", "Cinema tickets"] },
  { vendor: v("ven-stream", "StreamBox", "cat-fun"), min: 1490, max: 1490, perMonth: 1, fixedDay: 12, method: ["Card"], descriptions: ["Streaming subscription"] },
  { vendor: v("ven-online", "Island Online Store", "cat-other"), min: 2000, max: 12000, perMonth: 1, method: ["Card"], descriptions: ["Online order", "Home items"] },
];

export const VENDORS: Vendor[] = PROFILES.map((p) => p.vendor);

export interface SeedData {
  expenses: Expense[];
  income: Income[];
  budgets: Budget[];
}

export function buildSeed(now = new Date()): SeedData {
  const rand = mulberry32(20261207);
  const between = (min: number, max: number) => min + Math.floor(rand() * (max - min + 1));
  const pick = <T,>(arr: T[]) => arr[Math.floor(rand() * arr.length)];
  const today = toISO(now);

  type Draft = Omit<Expense, "id" | "number">;
  const drafts: Draft[] = [];

  for (let m = 12; m >= 0; m--) {
    const monthStart = startOfMonth(subMonths(now, m));
    const days = getDaysInMonth(monthStart);
    for (const p of PROFILES) {
      const count = Math.floor(p.perMonth + rand() * 0.99);
      for (let i = 0; i < count; i++) {
        const day = p.fixedDay ?? between(1, days);
        const date = toISO(addDays(monthStart, day - 1));
        if (date > today) continue;
        const whole = p.min === p.max ? p.min : between(p.min, p.max);
        const cents = p.min === p.max ? 0 : pick([0, 0, 0, 50, 25, 75]);
        drafts.push({
          date,
          vendorId: p.vendor.id,
          vendorName: p.vendor.name,
          description: pick(p.descriptions),
          categoryId: p.vendor.defaultCategoryId!,
          paymentMethod: pick(p.method),
          status: "paid",
          amountMinor: whole * 100 + cents,
          currency: "LKR",
          recurring: p.fixedDay !== undefined,
          needsReview: false,
          receiptId: rand() < 0.45 ? `rcpt-${drafts.length}` : undefined,
        });
      }
    }
  }

  // A known expense that receipt #1 in the scanner queue duplicates.
  drafts.push({
    date: toISO(addDays(now, -2)),
    vendorId: "ven-grocers",
    vendorName: "Colombo Fresh Grocers",
    description: "Groceries",
    categoryId: "cat-food",
    paymentMethod: "Card",
    status: "paid",
    amountMinor: 619500,
    currency: "LKR",
    recurring: false,
    needsReview: false,
    receiptId: "rcpt-dup",
  });

  // Unpaid bills: this month's utilities and the latest office supplies order.
  const monthFrom = toISO(startOfMonth(now));
  for (const d of drafts) {
    if (d.date >= monthFrom && (d.vendorId === "ven-power" || d.vendorId === "ven-water")) d.status = "unpaid";
  }
  const lastOffice = [...drafts].filter((d) => d.vendorId === "ven-office").sort((a, b) => b.date.localeCompare(a.date))[0];
  if (lastOffice) lastOffice.status = "unpaid";
  drafts.push({
    date: toISO(addDays(now, -1)),
    vendorId: "ven-office",
    vendorName: "Office Mart Colombo",
    description: "Ergonomic office chair",
    categoryId: "cat-office",
    paymentMethod: "Cheque",
    status: "unpaid",
    amountMinor: 2450000,
    currency: "LKR",
    recurring: false,
    needsReview: false,
  });

  // Drafts saved from the scanner that still need review.
  const draftSpecs: [string, string, string, number, number][] = [
    ["ven-cafe", "Galle Road Café", "cat-food", 186000, -3],
    ["ven-ride", "PickRide Taxis", "cat-transport", 92000, -4],
    ["ven-pharmacy", "Kandy Pharmacy", "cat-health", 247500, -5],
  ];
  for (const [vendorId, vendorName, categoryId, amountMinor, offset] of draftSpecs) {
    const date = toISO(addDays(now, offset));
    drafts.push({
      date,
      vendorId,
      vendorName,
      description: "From scanned receipt",
      categoryId,
      paymentMethod: "Card",
      status: "draft",
      amountMinor,
      currency: "LKR",
      recurring: false,
      needsReview: true,
      receiptId: `rcpt-draft-${offset}`,
    });
  }

  drafts.sort((a, b) => a.date.localeCompare(b.date) || a.vendorName.localeCompare(b.vendorName));
  const expenses: Expense[] = drafts.map((d, i) => ({ ...d, id: `exp-${1001 + i}`, number: `EXP-${1001 + i}` }));
  addGroceryItems(expenses, now);

  const income: Income[] = [];
  for (let m = 12; m >= 0; m--) {
    const monthStart = startOfMonth(subMonths(now, m));
    const retainer = toISO(addDays(monthStart, 2));
    if (retainer <= today) {
      income.push({
        id: `inc-${income.length + 1}`,
        date: retainer,
        source: "Northwind Lanka (Pvt) Ltd",
        categoryId: "cat-client",
        amountMinor: 41000000,
        currency: "LKR",
        note: `Retainer ${format(monthStart, "MMMM yyyy")}`,
      });
    }
    const freelanceDay = toISO(addDays(monthStart, between(8, 26)));
    if (freelanceDay <= today && freelanceDay <= toISO(endOfMonth(monthStart))) {
      income.push({
        id: `inc-${income.length + 1}`,
        date: freelanceDay,
        source: pick(["Bluefin Studio", "Harbour Apparel", "Sunrise Tea Co."]),
        categoryId: "cat-freelance",
        amountMinor: between(25, 90) * 1000 * 100,
        currency: "LKR",
        note: "Design project",
      });
    }
  }

  const budgets: Budget[] = [
    { id: "bud-overall", categoryId: null, limitMinor: 35000000 },
    { id: "bud-food", categoryId: "cat-food", limitMinor: 6000000 },
    { id: "bud-fuel", categoryId: "cat-fuel", limitMinor: 3500000 },
    { id: "bud-utilities", categoryId: "cat-utilities", limitMinor: 2500000 },
    { id: "bud-transport", categoryId: "cat-transport", limitMinor: 1200000 },
    { id: "bud-office", categoryId: "cat-office", limitMinor: 2000000 },
    { id: "bud-fun", categoryId: "cat-fun", limitMinor: 800000 },
  ];

  return { expenses, income, budgets };
}

/** Staples with a starting price (LKR) and a monthly price drift, so sample mode shows price trends. */
const STAPLES: { name: string; unit: number; drift: number; qty: number[] }[] = [
  { name: "Samba rice 5kg", unit: 1350, drift: 0.018, qty: [1000] },
  { name: "Eggs (10)", unit: 520, drift: 0.025, qty: [1000, 2000] },
  { name: "Fresh milk 1L", unit: 480, drift: 0.008, qty: [1000, 2000, 3000] },
  { name: "Coconut oil 750ml", unit: 890, drift: -0.012, qty: [1000] },
  { name: "Red dhal 1kg", unit: 410, drift: 0.011, qty: [1000, 2000] },
  { name: "Sugar 1kg", unit: 290, drift: 0.004, qty: [1000] },
  { name: "Tea 400g", unit: 1150, drift: 0.015, qty: [1000] },
  { name: "Bread loaf", unit: 160, drift: 0.02, qty: [1000, 2000] },
];

/**
 * Line items for the sample grocery expenses. Uses its own random stream so the rest of the sample
 * data stays the same. Items fit inside the total; whatever is left is simply not itemised.
 */
function addGroceryItems(expenses: Expense[], now: Date) {
  const rand = mulberry32(777);
  const today = toISO(now);
  const monthIndex = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));
  const latest = monthIndex(today);
  for (const e of expenses) {
    if (e.vendorId !== "ven-grocers") continue;
    const monthsAgo = latest - monthIndex(e.date);
    const pool = [...STAPLES].sort(() => rand() - 0.5).slice(0, 3 + Math.floor(rand() * 3));
    const items: NonNullable<Expense["items"]> = [];
    let left = e.amountMinor;
    for (const st of pool) {
      const noise = 1 + (rand() - 0.5) * 0.04;
      const unitMinor = Math.round(st.unit * Math.pow(1 + st.drift, 12 - monthsAgo) * noise) * 100;
      const qtyMilli = st.qty[Math.floor(rand() * st.qty.length)];
      const totalMinor = Math.round((unitMinor * qtyMilli) / 1000);
      if (totalMinor > left) continue;
      left -= totalMinor;
      items.push({ name: st.name, qtyMilli, unitMinor, totalMinor });
    }
    if (items.length) e.items = items;
  }
}
