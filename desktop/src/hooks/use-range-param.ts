import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import { rangeFor } from "@/lib/dates";
import type { DateRange, RangePreset } from "@/lib/types";

const PRESETS: Exclude<RangePreset, "custom">[] = ["today", "week", "month", "lastMonth", "year"];
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date range kept in the URL (?range=year, or ?range=custom&from=…&to=…) so it survives
 * navigation and can be linked to. Other search params are left alone.
 */
export function useRangeParam(fallback: Exclude<RangePreset, "custom">): [DateRange, (r: DateRange) => void] {
  const [params, setParams] = useSearchParams();
  const raw = params.get("range");
  const from = params.get("from");
  const to = params.get("to");

  const range = useMemo<DateRange>(() => {
    if (raw === "custom" && from && to && ISO.test(from) && ISO.test(to) && from <= to) return { preset: "custom", from, to };
    return rangeFor((PRESETS as string[]).includes(raw ?? "") ? (raw as Exclude<RangePreset, "custom">) : fallback);
  }, [raw, from, to, fallback]);

  const setRange = useCallback(
    (r: DateRange) =>
      setParams(
        (p) => {
          const next = new URLSearchParams(p);
          next.set("range", r.preset);
          if (r.preset === "custom") {
            next.set("from", r.from);
            next.set("to", r.to);
          } else {
            next.delete("from");
            next.delete("to");
          }
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  return [range, setRange];
}
