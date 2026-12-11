import { useEffect, useId, useRef, useState } from "react";
import { Animated, Easing, Pressable, View } from "react-native";
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from "react-native-svg";
import { compactMoney, formatMoney } from "../lib/core";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/** 0 → 1 over the first render (and again when `key` changes), for growing charts. */
function useGrow(key: unknown) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [v, key]);
  return v;
}

/* ---------- Income vs expenses ---------- */

export interface DualPoint {
  label: string;
  income: number;
  expense: number;
}

/**
 * Paired columns per month: income (emerald) next to expenses (coral). Tap a month to read its
 * figures; a legend names both series, so colour is never the only cue.
 */
export function DualBars({ points, currency = "LKR", height = 150 }: { points: DualPoint[]; currency?: string; height?: number }) {
  const c = useColors();
  const [sel, setSel] = useState(points.length - 1);
  const grow = useGrow(points.map((p) => `${p.income}-${p.expense}`).join());
  const max = Math.max(1, ...points.flatMap((p) => [p.income, p.expense]));
  const p = points[sel] ?? points[points.length - 1];
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", gap: 16, alignItems: "center" }}>
        <Legend color={c.green} label="Income" />
        <Legend color={c.coral} label="Expenses" />
        {p && (
          <T size={12} color="textMuted" style={{ marginLeft: "auto" }}>
            {`${p.label}: net ${p.income - p.expense >= 0 ? "+" : "−"}${compactMoney(Math.abs(p.income - p.expense))}`}
          </T>
        )}
      </View>
      <View style={{ flexDirection: "row", alignItems: "flex-end", height, gap: 8 }}>
        {points.map((pt, i) => {
          const on = i === sel;
          return (
            <Pressable
              key={pt.label + i}
              accessibilityRole="button"
              accessibilityLabel={`${pt.label}: income ${formatMoney(pt.income, currency)}, expenses ${formatMoney(pt.expense, currency)}`}
              accessibilityState={{ selected: on }}
              onPress={() => setSel(i)}
              style={{ flex: 1, height, flexDirection: "row", alignItems: "flex-end", justifyContent: "center", gap: 3, opacity: on ? 1 : 0.55 }}
            >
              {[pt.income, pt.expense].map((v, j) => (
                <Animated.View
                  key={j}
                  style={{
                    width: "40%",
                    maxWidth: 14,
                    borderTopLeftRadius: 6,
                    borderTopRightRadius: 6,
                    backgroundColor: j === 0 ? c.green : c.coral,
                    height: grow.interpolate({ inputRange: [0, 1], outputRange: [2, v ? Math.max(4, (v / max) * (height - 4)) : 2] }),
                  }}
                />
              ))}
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {points.map((pt, i) => (
          <T key={pt.label + i} size={11} weight={i === sel ? "700" : "400"} color={i === sel ? "text" : "textMuted"} style={{ flex: 1, textAlign: "center" }}>
            {pt.label}
          </T>
        ))}
      </View>
    </View>
  );
}

export function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: color }} />
      <T size={12} color="textMuted">
        {label}
      </T>
    </View>
  );
}

/* ---------- Donut ---------- */

export interface Slice {
  key: string;
  label: string;
  value: number;
  color: string;
}

/** A donut of shares (e.g. spending by category) with the total in the middle. */
export function Donut({ slices, size = 150, centerLabel, centerValue }: { slices: Slice[]; size?: number; centerLabel: string; centerValue: string }) {
  const c = useColors();
  const stroke = 18;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const total = slices.reduce((s, x) => s + x.value, 0) || 1;
  const grow = useGrow(slices.map((s) => s.value).join());
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const id = grow.addListener(({ value }) => setProgress(value));
    return () => grow.removeListener(id);
  }, [grow]);
  const gap = slices.length > 1 ? 3 : 0;
  let offset = 0;
  return (
    <View
      accessible
      accessibilityLabel={`${centerLabel} ${centerValue}. ${slices.map((s) => `${s.label} ${Math.round((s.value / total) * 100)}%`).join(", ")}`}
      style={{ width: size, height: size }}
    >
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.muted} strokeWidth={stroke} fill="none" />
        {slices.map((s) => {
          const len = (s.value / total) * circ * progress;
          const dash = Math.max(0, len - gap);
          const el = (
            <Circle
              key={s.key}
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={s.color}
              strokeWidth={stroke}
              fill="none"
              strokeLinecap="butt"
              strokeDasharray={`${dash} ${circ}`}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
          offset += (s.value / total) * circ * progress;
          return el;
        })}
      </Svg>
      <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", padding: stroke + 4 }}>
        <T size={11} color="textMuted">
          {centerLabel}
        </T>
        <T size={15} weight="700" numberOfLines={1} style={{ fontVariant: [] }}>
          {centerValue}
        </T>
      </View>
    </View>
  );
}

/* ---------- Trend line ---------- */

/** A smooth area line for a trend (e.g. monthly savings), with dots on each point. */
export function TrendArea({ values, labels, color, height = 120 }: { values: number[]; labels: string[]; color: string; height?: number }) {
  const c = useColors();
  const id = useId().replace(/:/g, "");
  const [w, setW] = useState(0);
  const min = Math.min(0, ...values);
  const max = Math.max(1, ...values);
  const pad = 8;
  const x = (i: number) => pad + (i * (w - pad * 2)) / Math.max(1, values.length - 1);
  const y = (v: number) => pad + (1 - (v - min) / (max - min || 1)) * (height - pad * 2);
  const pts = values.map((v, i) => [x(i), y(v)] as const);
  const line = pts.map(([px, py], i) => {
    if (i === 0) return `M ${px} ${py}`;
    const [qx, qy] = pts[i - 1];
    const mx = (qx + px) / 2;
    return `C ${mx} ${qy} ${mx} ${py} ${px} ${py}`;
  }).join(" ");
  const area = w ? `${line} L ${x(values.length - 1)} ${height} L ${x(0)} ${height} Z` : "";
  return (
    <View style={{ gap: 6 }}>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ height }}>
        {w > 0 && (
          <Svg width={w} height={height}>
            <Defs>
              <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={color} stopOpacity={0.28} />
                <Stop offset="1" stopColor={color} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {min < 0 && <Path d={`M ${pad} ${y(0)} L ${w - pad} ${y(0)}`} stroke={c.border} strokeDasharray="4 4" />}
            <Path d={area} fill={`url(#${id})`} />
            <Path d={line} stroke={color} strokeWidth={2.5} fill="none" />
            {pts.map(([px, py], i) => (
              <Circle key={i} cx={px} cy={py} r={i === pts.length - 1 ? 5 : 3.5} fill={c.card} stroke={color} strokeWidth={2} />
            ))}
          </Svg>
        )}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        {labels.map((l, i) => (
          <T key={l + i} size={11} color={i === labels.length - 1 ? "text" : "textMuted"}>
            {l}
          </T>
        ))}
      </View>
    </View>
  );
}

/* ---------- Period columns ---------- */

/** Columns for recent days / weeks / months; the selected one is drawn in the accent colour. */
export function Columns({
  points,
  labels,
  selected,
  onSelect,
  color,
  currency = "LKR",
  height = 140,
  describe,
}: {
  points: number[];
  labels: string[];
  selected: number;
  onSelect: (i: number) => void;
  color: string;
  currency?: string;
  height?: number;
  describe: (i: number) => string;
}) {
  const c = useColors();
  const grow = useGrow(points.join());
  const max = Math.max(1, ...points);
  const dense = points.length > 10;
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", height: height + 18, gap: dense ? 3 : 8 }}>
        {points.map((v, i) => {
          const on = i === selected;
          return (
            <Pressable
              key={i}
              accessibilityRole="button"
              accessibilityLabel={`${describe(i)}: ${formatMoney(v, currency)}`}
              accessibilityState={{ selected: on }}
              onPress={() => onSelect(i)}
              hitSlop={4}
              style={{ flex: 1, height: height + 18, justifyContent: "flex-end", alignItems: "center" }}
            >
              {on && v > 0 && (
                <T size={10} weight="700" numberOfLines={1} style={{ marginBottom: 3 }}>
                  {compactMoney(v)}
                </T>
              )}
              <Animated.View
                style={{
                  width: "100%",
                  maxWidth: dense ? 16 : 26,
                  borderRadius: 7,
                  backgroundColor: v ? (on ? color : `${color}40`) : c.muted,
                  height: grow.interpolate({ inputRange: [0, 1], outputRange: [2, v ? Math.max(4, (v / max) * height) : 3] }),
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", gap: dense ? 3 : 8 }}>
        {labels.map((l, i) => (
          <T key={i} size={10} weight={i === selected ? "700" : "400"} color={i === selected ? "text" : "textMuted"} numberOfLines={1} style={{ flex: 1, textAlign: "center" }}>
            {l}
          </T>
        ))}
      </View>
    </View>
  );
}
