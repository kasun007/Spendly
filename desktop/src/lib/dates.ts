import {
  addDays,
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subYears,
} from "date-fns";
import type { DateRange, ISODate, RangePreset } from "./types";

export const toISO = (d: Date): ISODate => format(d, "yyyy-MM-dd");
export const fromISO = (s: ISODate): Date => parseISO(s);

/** "07/12/2026" */
export const formatDate = (s: ISODate | Date): string =>
  format(typeof s === "string" ? fromISO(s) : s, "dd/MM/yyyy");

/** "07 Dec" for compact table and list cells */
export const formatShortDate = (s: ISODate): string => format(fromISO(s), "dd MMM");

/** "Dec 2026" */
export const formatMonth = (yyyyMm: string): string => format(parseISO(`${yyyyMm}-01`), "MMM yyyy");
export const formatMonthShort = (yyyyMm: string): string => format(parseISO(`${yyyyMm}-01`), "MMM");

/** "Monday, 07/12/2026" */
export const formatLongDay = (d: Date): string => format(d, "EEEE, dd/MM/yyyy");

export const RANGE_LABELS: Record<RangePreset, string> = {
  today: "Today",
  week: "This week",
  month: "This month",
  lastMonth: "Last month",
  year: "This year",
  custom: "Custom range…",
};

export function rangeFor(preset: Exclude<RangePreset, "custom">, now = new Date()): DateRange {
  switch (preset) {
    case "today":
      return { preset, from: toISO(now), to: toISO(now) };
    case "week":
      return { preset, from: toISO(startOfWeek(now, { weekStartsOn: 1 })), to: toISO(endOfWeek(now, { weekStartsOn: 1 })) };
    case "month":
      return { preset, from: toISO(startOfMonth(now)), to: toISO(endOfMonth(now)) };
    case "lastMonth": {
      const prev = subMonths(now, 1);
      return { preset, from: toISO(startOfMonth(prev)), to: toISO(endOfMonth(prev)) };
    }
    case "year":
      return { preset, from: toISO(startOfYear(now)), to: toISO(endOfYear(now)) };
  }
}

/**
 * The comparison period for KPI deltas. For "to date" presets (this month, this year…)
 * compare like-for-like: the same number of elapsed days in the previous period.
 */
export function previousRange(range: DateRange, now = new Date()): { from: ISODate; to: ISODate; label: string } {
  const from = fromISO(range.from);
  const to = fromISO(range.to);
  const effectiveTo = to > now ? now : to;
  switch (range.preset) {
    case "today":
      return { from: toISO(subDays(from, 1)), to: toISO(subDays(from, 1)), label: "yesterday" };
    case "week":
      return { from: toISO(subDays(from, 7)), to: toISO(subDays(effectiveTo, 7)), label: "last week" };
    case "month":
    case "lastMonth": {
      const pFrom = subMonths(from, 1);
      const elapsed = differenceInCalendarDays(effectiveTo, from);
      const pTo = range.preset === "month" ? addDays(pFrom, elapsed) : endOfMonth(pFrom);
      return { from: toISO(pFrom), to: toISO(pTo), label: `vs ${format(pFrom, "MMMM")}` };
    }
    case "year": {
      const pFrom = subYears(from, 1);
      return { from: toISO(pFrom), to: toISO(subYears(effectiveTo, 1)), label: `vs ${format(pFrom, "yyyy")}` };
    }
    case "custom": {
      const len = differenceInCalendarDays(to, from) + 1;
      return { from: toISO(subDays(from, len)), to: toISO(subDays(from, 1)), label: "vs previous period" };
    }
  }
}

export function inRange(date: ISODate, from?: ISODate, to?: ISODate): boolean {
  if (from && date < from) return false;
  if (to && date > to) return false;
  return true;
}

export function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}
