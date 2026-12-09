import Svg, { Circle } from "react-native-svg";
import { View } from "react-native";
import { useColors } from "../lib/theme";
import { T } from "./ui";

/** A progress ring for budget use; the percentage is written in the middle (never colour alone). */
export function Ring({ value, size = 76, label }: { value: number; size?: number; label: string }) {
  const c = useColors();
  const stroke = 8;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const shown = Math.max(0, Math.min(1, value));
  const color = value > 1 ? c.destructive : value >= 0.9 ? c.warning : c.brand;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={{ width: size, height: size }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.muted} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circ * shown} ${circ}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </Svg>
      <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }}>
        <T size={15} weight="600" style={{ fontVariant: [] }}>
          {`${Math.round(value * 100)}%`}
        </T>
      </View>
    </View>
  );
}
