import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { ActivityIndicator, Animated, Easing, Modal, Pressable, StyleSheet, Text, View, type ViewStyle } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { categoryIcon } from "../lib/categoryIcon";
import { formatMoney } from "../lib/core";
import { elevation, gradients, radius, space, useColors, type Accent } from "../lib/theme";
import { T, type IconName } from "./ui";

/* ---------- Gradient surfaces ---------- */

/** A view with a diagonal gradient background (drawn with react-native-svg). */
export function Gradient({ colors, style, children, borderRadius = 0 }: { colors: string[]; style?: ViewStyle; children?: ReactNode; borderRadius?: number }) {
  const id = useId().replace(/:/g, "");
  return (
    <View style={[{ borderRadius, overflow: "hidden" }, style]}>
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" viewBox="0 0 100 100">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            {colors.map((col, i) => (
              <Stop key={i} offset={colors.length === 1 ? 0 : i / (colors.length - 1)} stopColor={col} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="100" fill={`url(#${id})`} />
      </Svg>
      {children}
    </View>
  );
}

/** Raised rounded card used across the app. */
export function Surface({ children, style, onPress, accessibilityLabel, level = 1 }: { children: ReactNode; style?: ViewStyle; onPress?: () => void; accessibilityLabel?: string; level?: 1 | 2 | 3 }) {
  const c = useColors();
  const base: ViewStyle = { backgroundColor: c.card, borderRadius: radius.lg, padding: space.lg, gap: space.md, ...elevation(c, level) };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <PressScale onPress={onPress} accessibilityLabel={accessibilityLabel} style={[base, style ?? {}]}>
      {children}
    </PressScale>
  );
}

/** A pressable that scales down slightly when pressed, with a light haptic tick. */
export function PressScale({
  children,
  onPress,
  style,
  accessibilityLabel,
  accessibilityHint,
  haptic = true,
  disabled,
  containerStyle,
}: {
  children: ReactNode;
  onPress: () => void;
  style?: ViewStyle | ViewStyle[];
  /** Layout for the touch target itself (e.g. flex: 1 in a row). */
  containerStyle?: ViewStyle;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  haptic?: boolean;
  disabled?: boolean;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={containerStyle}
      onPressIn={() => to(0.97)}
      onPressOut={() => to(1)}
      onPress={() => {
        if (haptic) void Haptics.selectionAsync().catch(() => {});
        onPress();
      }}
    >
      <Animated.View style={[...(Array.isArray(style) ? style : [style]), { transform: [{ scale }] }, disabled && { opacity: 0.5 }]}>{children}</Animated.View>
    </Pressable>
  );
}

/** Fades and slides its content in on mount; `delay` staggers sections. */
export function FadeIn({ children, delay = 0, style }: { children: ReactNode; delay?: number; style?: ViewStyle }) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(v, { toValue: 1, duration: 380, delay, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [v, delay]);
  return (
    <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>{children}</Animated.View>
  );
}

/* ---------- Progress ---------- */

/** A progress bar that animates to its value. */
export function AnimatedBar({ value, color, height = 8, track }: { value: number; color: string; height?: number; track?: string }) {
  const c = useColors();
  const v = useRef(new Animated.Value(0)).current;
  const pct = Math.max(0, Math.min(1, value));
  useEffect(() => {
    Animated.timing(v, { toValue: pct, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [v, pct]);
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      style={{ height, borderRadius: height / 2, backgroundColor: track ?? c.muted, overflow: "hidden" }}
    >
      <Animated.View style={{ height, borderRadius: height / 2, backgroundColor: color, width: v.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) }} />
    </View>
  );
}

/** Budget colour: on track, near the limit, or over. */
export function budgetTone(c: ReturnType<typeof useColors>, used: number) {
  return used > 1 ? c.coral : used >= 0.85 ? c.amber : c.green;
}

/* ---------- Text and layout ---------- */

export function SectionHeader({ title, action, onAction, subtitle }: { title: string; subtitle?: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: space.sm }}>
      <View style={{ flex: 1 }}>
        <T size={17} weight="700">
          {title}
        </T>
        {subtitle && (
          <T size={12} color="textMuted">
            {subtitle}
          </T>
        )}
      </View>
      {action && onAction && (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={10}>
          <T size={13} weight="600" color="brand">
            {action}
          </T>
        </Pressable>
      )}
    </View>
  );
}

/** Segmented control (Material 3 style), e.g. Daily / Weekly / Monthly. */
export function Segmented<K extends string>({ options, value, onChange, tone }: { options: { key: K; label: string; icon?: IconName }[]; value: K; onChange: (k: K) => void; tone?: string }) {
  const c = useColors();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: "row", backgroundColor: c.muted, borderRadius: 999, padding: 4 }}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              void Haptics.selectionAsync().catch(() => {});
              onChange(o.key);
            }}
            style={{
              flex: 1,
              flexDirection: "row",
              gap: 6,
              paddingVertical: 9,
              borderRadius: 999,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: on ? (tone ?? c.card) : "transparent",
              ...(on ? elevation(c, 1) : {}),
            }}
          >
            {o.icon && <Feather name={o.icon} size={15} color={on ? (tone ? "#FFFFFF" : c.text) : c.textMuted} />}
            <Text style={{ fontSize: 14, fontWeight: on ? "700" : "500", color: on ? (tone ? "#FFFFFF" : c.text) : c.textMuted }}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ---------- Category and transaction visuals ---------- */

/** A category's icon in a rounded square tinted with its colour. */
export function CategoryIcon({ name, color, size = 42 }: { name?: string; color?: string; size?: number }) {
  const c = useColors();
  const fg = color ?? c.textMuted;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: `${fg}22`, alignItems: "center", justifyContent: "center" }}>
      <Feather name={categoryIcon(name)} size={Math.round(size * 0.45)} color={fg} />
    </View>
  );
}

/** One transaction: category icon, title, subtitle, and the amount (+green for income). */
export function TransactionRow({
  title,
  subtitle,
  amountMinor,
  currency = "LKR",
  kind,
  categoryName,
  categoryColor,
  icon,
  accent,
  badge,
  onPress,
}: {
  title: string;
  subtitle: string;
  amountMinor: number | null;
  currency?: string;
  kind: "expense" | "income";
  categoryName?: string;
  categoryColor?: string;
  /** Overrides the category icon (e.g. a receipt). */
  icon?: IconName;
  accent?: Accent;
  badge?: ReactNode;
  onPress?: () => void;
}) {
  const c = useColors();
  const label = `${title}, ${amountMinor != null ? `${kind === "income" ? "plus " : "minus "}${formatMoney(amountMinor, currency)}` : "amount not read yet"}, ${subtitle}`;
  const body = (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 10 }}>
      {icon ? (
        <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: c[`${accent ?? "blue"}Soft`], alignItems: "center", justifyContent: "center" }}>
          <Feather name={icon} size={19} color={c[accent ?? "blue"]} />
        </View>
      ) : (
        <CategoryIcon name={categoryName} color={categoryColor} />
      )}
      <View style={{ flex: 1, gap: 3 }}>
        <T weight="600" numberOfLines={1}>
          {title}
        </T>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {badge}
          <T size={12} color="textMuted" numberOfLines={1} style={{ flexShrink: 1 }}>
            {subtitle}
          </T>
        </View>
      </View>
      <T size={15} weight="700" color={kind === "income" ? "success" : "text"}>
        {amountMinor != null ? `${kind === "income" ? "+" : "−"}${formatMoney(amountMinor, currency)}` : "—"}
      </T>
    </View>
  );
  if (!onPress) return <View accessible accessibilityLabel={label}>{body}</View>;
  return (
    <PressScale onPress={onPress} accessibilityLabel={label} haptic={false}>
      {body}
    </PressScale>
  );
}

/* ---------- Buttons ---------- */

/** The main call to action: a gradient pill with icon, loading and disabled states. */
export function GradientButton({ title, onPress, icon, loading, disabled, colors, style }: { title: string; onPress: () => void; icon?: IconName; loading?: boolean; disabled?: boolean; colors?: string[]; style?: ViewStyle }) {
  const c = useColors();
  return (
    <PressScale onPress={onPress} disabled={disabled || loading} accessibilityLabel={title} style={[{ borderRadius: 999, ...elevation(c, 2) }, style ?? {}]}>
      <Gradient colors={colors ?? gradients(c).brand} borderRadius={999} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingHorizontal: space.xl }}>
        {loading ? <ActivityIndicator color="#FFFFFF" /> : icon ? <Feather name={icon} size={19} color="#FFFFFF" /> : null}
        <Text style={{ color: "#FFFFFF", fontSize: 16, fontWeight: "700" }}>{title}</Text>
      </Gradient>
    </PressScale>
  );
}

/** A round icon button with a label underneath, for quick actions. */
export function QuickAction({ icon, label, colors, onPress, badge }: { icon: IconName; label: string; colors: string[]; onPress: () => void; badge?: number }) {
  const c = useColors();
  return (
    <PressScale onPress={onPress} accessibilityLabel={label} containerStyle={{ flex: 1 }} style={{ alignItems: "center", gap: 8 }}>
      <View>
        <Gradient colors={colors} borderRadius={20} style={{ width: 58, height: 58, alignItems: "center", justifyContent: "center", ...elevation(c, 2) }}>
          <Feather name={icon} size={24} color="#FFFFFF" />
        </Gradient>
        {!!badge && (
          <View style={{ position: "absolute", top: -4, right: -6, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: c.coral, alignItems: "center", justifyContent: "center", paddingHorizontal: 5, borderWidth: 2, borderColor: c.surface }}>
            <Text style={{ color: "#FFFFFF", fontSize: 10, fontWeight: "700" }}>{badge}</Text>
          </View>
        )}
      </View>
      <T size={12} weight="600" style={{ textAlign: "center" }}>
        {label}
      </T>
    </PressScale>
  );
}

/** Floating action button with the brand gradient. */
export function GradientFab({ label, onPress, icon = "plus" }: { label: string; onPress: () => void; icon?: IconName }) {
  const c = useColors();
  return (
    <View style={{ position: "absolute", right: 20, bottom: 20 }}>
      <PressScale onPress={onPress} accessibilityLabel={label} style={{ borderRadius: 30, ...elevation(c, 3) }}>
        <Gradient colors={gradients(c).brand} borderRadius={30} style={{ width: 60, height: 60, alignItems: "center", justifyContent: "center" }}>
          <Feather name={icon} size={26} color="#FFFFFF" />
        </Gradient>
      </PressScale>
    </View>
  );
}

/* ---------- Bottom sheet ---------- */

/** A modal sheet that slides up from the bottom, dimming the screen behind it. */
export function BottomSheet({ visible, onClose, children, title }: { visible: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable accessibilityLabel="Close" onPress={onClose} style={{ flex: 1, backgroundColor: "rgba(8,12,30,0.45)" }} />
      <View style={{ backgroundColor: c.card, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: insets.bottom + space.xl, gap: space.lg, ...elevation(c, 3) }}>
        <View style={{ alignSelf: "center", width: 40, height: 5, borderRadius: 3, backgroundColor: c.border }} />
        {title && (
          <T size={18} weight="700">
            {title}
          </T>
        )}
        {children}
      </View>
    </Modal>
  );
}

/** Label / value line for details. */
export function DetailRow({ label, value, valueColor }: { label: string; value: string; valueColor?: "success" | "destructive" | "warning" | "text" }) {
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", gap: space.lg }}>
      <T color="textMuted">{label}</T>
      <T weight="600" color={valueColor ?? "text"} style={{ flexShrink: 1, textAlign: "right" }}>
        {value}
      </T>
    </View>
  );
}
