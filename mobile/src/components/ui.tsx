import { Feather } from "@expo/vector-icons";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ReceiptStage } from "../../../shared/src/mobile-api";
import type { QueueState } from "../lib/core";
import type { Phase } from "../lib/connection";
import { accentSoft, elevation, font, radius, space, useColors, type Accent, type Colors } from "../lib/theme";

export type IconName = ComponentProps<typeof Feather>["name"];

export function Screen({ children, scroll = true, padded = true }: { children: ReactNode; scroll?: boolean; padded?: boolean }) {
  const c = useColors();
  const inner = <View style={[padded && { padding: space.lg, gap: space.lg }]}>{children}</View>;
  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      {scroll ? <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }} keyboardShouldPersistTaps="handled">{inner}</ScrollView> : inner}
    </SafeAreaView>
  );
}

export function T({
  children,
  size = font.body,
  weight = "400",
  color,
  style,
  numberOfLines,
}: {
  children: ReactNode;
  size?: number;
  weight?: "400" | "500" | "600" | "700";
  color?: keyof Colors;
  style?: object;
  numberOfLines?: number;
}) {
  const c = useColors();
  return (
    <Text numberOfLines={numberOfLines} style={[{ fontSize: size, fontWeight: weight, color: c[color ?? "text"], fontVariant: ["tabular-nums"] }, style]}>
      {children}
    </Text>
  );
}

export function Card({ children, style, onPress, accessibilityLabel }: { children: ReactNode; style?: ViewStyle; onPress?: () => void; accessibilityLabel?: string }) {
  const c = useColors();
  const base: ViewStyle = { backgroundColor: c.card, borderColor: c.border, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space.lg, gap: space.sm, ...elevation(c, 1) };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel} onPress={onPress} style={({ pressed }) => [base, pressed && { opacity: 0.7 }, style]}>
      {children}
    </Pressable>
  );
}

type ButtonKind = "primary" | "brand" | "outline" | "ghost" | "danger";

export function Button({
  title,
  onPress,
  kind = "primary",
  icon,
  disabled,
  loading,
  style,
}: {
  title: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  style?: ViewStyle;
}) {
  const c = useColors();
  const bg: Record<ButtonKind, string> = { primary: c.primary, brand: c.brand, outline: c.card, ghost: "transparent", danger: c.card };
  const fg: Record<ButtonKind, string> = { primary: c.primaryText, brand: c.brandText, outline: c.text, ghost: c.brand, danger: c.destructive };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [
        {
          minHeight: 50,
          borderRadius: 999,
          paddingHorizontal: space.xl,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: space.sm,
          backgroundColor: bg[kind],
          borderWidth: kind === "outline" || kind === "danger" ? 1 : 0,
          borderColor: kind === "danger" ? c.destructive : c.border,
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg[kind]} /> : icon ? <Feather name={icon} size={18} color={fg[kind]} /> : null}
      <Text style={{ color: fg[kind], fontSize: font.body, fontWeight: "600" }}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, error, hint, ...props }: TextInputProps & { label: string; error?: string | null; hint?: string }) {
  const c = useColors();
  return (
    <View style={{ gap: space.xs + 2 }}>
      <T size={font.small} color="textMuted">
        {label}
      </T>
      <TextInput
        placeholderTextColor={c.textMuted}
        accessibilityLabel={label}
        {...props}
        style={[
          {
            minHeight: 48,
            borderWidth: 1,
            borderColor: error ? c.destructive : c.border,
            backgroundColor: c.card,
            borderRadius: radius.md,
            paddingHorizontal: space.lg,
            color: c.text,
            fontSize: 16,
          },
          props.multiline && { minHeight: 84, paddingTop: space.md, textAlignVertical: "top" },
          props.style,
        ]}
      />
      {error ? (
        <T size={font.small} color="destructive">
          {error}
        </T>
      ) : hint ? (
        <T size={font.small} color="textMuted">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

export function Chip({ label, selected, onPress, color }: { label: string; selected: boolean; onPress: () => void; color?: string }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: space.md,
        minHeight: 40,
        borderRadius: 999,
        borderWidth: 1.5,
        borderColor: selected ? c.brand : c.border,
        backgroundColor: selected ? c.brandSoft : c.card,
      }}
    >
      {color && <View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: color }} />}
      <T size={14} weight={selected ? "600" : "400"}>
        {label}
      </T>
    </Pressable>
  );
}

export function Row({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[{ flexDirection: "row", alignItems: "center", gap: space.sm }, style]}>{children}</View>;
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const c = useColors();
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      style={{ height: 4, borderRadius: 2, backgroundColor: c.muted, overflow: "hidden" }}
    >
      <View style={{ height: 4, width: `${Math.max(2, Math.min(100, value * 100))}%`, backgroundColor: color ?? c.brand }} />
    </View>
  );
}

export function Badge({ label, tone }: { label: string; tone: "neutral" | "brand" | "warning" | "success" | "danger" }) {
  const c = useColors();
  const map = {
    neutral: [c.muted, c.textMuted],
    brand: [c.brandSoft, c.brand],
    warning: [c.warningSoft, c.warning],
    success: [c.successSoft, c.success],
    danger: [c.destructiveSoft, c.destructive],
  } as const;
  const [bg, fg] = map[tone];
  return (
    <View style={{ backgroundColor: bg, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, alignSelf: "flex-start" }}>
      <Text style={{ color: fg, fontSize: font.micro, fontWeight: "600" }}>{label}</Text>
    </View>
  );
}

export const STAGE_LABEL: Record<ReceiptStage, string> = {
  received: "Received",
  enhancing: "Enhancing image",
  ocr: "Reading text",
  extracting: "Extracting details",
  ready_for_review: "Waiting for review on desktop",
  approved: "Saved on desktop",
  rejected: "Rejected on desktop",
  failed: "Processing failed",
};

export function StageBadge({ stage }: { stage: ReceiptStage }) {
  const tone =
    stage === "approved" ? "success" : stage === "ready_for_review" ? "warning" : stage === "failed" || stage === "rejected" ? "danger" : "brand";
  const short: Record<ReceiptStage, string> = { ...STAGE_LABEL, ready_for_review: "Needs review", approved: "Saved" };
  return <Badge label={short[stage]} tone={tone} />;
}

export function QueueBadge({ state }: { state: QueueState }) {
  const map: Record<QueueState, [string, "neutral" | "brand" | "warning" | "success" | "danger"]> = {
    pending_sync: ["Pending sync", "warning"],
    uploading: ["Uploading", "brand"],
    acknowledged: ["Sent", "success"],
    failed: ["Failed", "danger"],
  };
  const [label, tone] = map[state];
  return <Badge label={label} tone={tone} />;
}

export function ConnectionPill({ phase, name, onPress }: { phase: Phase; name?: string; onPress?: () => void }) {
  const c = useColors();
  const map: Record<Phase, [string, string]> = {
    loading: ["Starting…", c.textMuted],
    unpaired: ["Not paired", c.textMuted],
    connecting: ["Connecting…", c.warning],
    online: [`Connected to ${name ?? "desktop"}`, c.success],
    offline: ["Desktop unavailable · saving offline", c.warning],
    revoked: ["Disconnected by desktop", c.destructive],
  };
  const [label, color] = map[phase];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Connection: ${label}`} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color }} />
      <T size={font.small} color="textMuted" numberOfLines={1}>
        {label}
      </T>
    </Pressable>
  );
}

/** An icon in a tinted circle; the colour says what kind of thing it is at a glance. */
export function IconBubble({ icon, accent, color, size = 36 }: { icon: IconName; accent?: Accent; color?: string; size?: number }) {
  const c = useColors();
  const fg = color ?? (accent ? c[accent] : c.brand);
  const bg = color ? `${color}22` : accent ? accentSoft(c, accent) : c.brandSoft;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Feather name={icon} size={Math.round(size * 0.47)} color={fg} />
    </View>
  );
}

export function EmptyState({ icon, title, body, action, accent = "blue" }: { icon: IconName; title: string; body: string; action?: ReactNode; accent?: Accent }) {
  return (
    <View style={{ alignItems: "center", paddingVertical: 40, paddingHorizontal: space.xl, gap: space.sm }}>
      <IconBubble icon={icon} accent={accent} size={72} />
      <T size={17} weight="600" style={{ marginTop: space.sm, textAlign: "center" }}>
        {title}
      </T>
      <T size={14} color="textMuted" style={{ textAlign: "center" }}>
        {body}
      </T>
      {action && <View style={{ marginTop: space.md, alignSelf: "stretch" }}>{action}</View>}
    </View>
  );
}

export function Notice({ tone, children }: { tone: "warning" | "info" | "danger"; children: ReactNode }) {
  const c = useColors();
  const bg = tone === "warning" ? c.warningSoft : tone === "danger" ? c.muted : c.brandSoft;
  const fg = tone === "warning" ? c.warning : tone === "danger" ? c.destructive : c.brand;
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 10, backgroundColor: bg, borderRadius: radius.md, padding: space.md }}>
      <Feather name={tone === "info" ? "info" : "alert-triangle"} size={16} color={fg} style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>{typeof children === "string" ? <T size={14}>{children}</T> : children}</View>
    </View>
  );
}

/** Floating action button, bottom-right, for the screen's main "add" action. */
export function Fab({ label, onPress, icon = "plus" }: { label: string; onPress: () => void; icon?: IconName }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        position: "absolute",
        right: 20,
        bottom: 20,
        width: 56,
        height: 56,
        borderRadius: 28,
        backgroundColor: c.brand,
        alignItems: "center",
        justifyContent: "center",
        opacity: pressed ? 0.85 : 1,
        shadowColor: "#000",
        shadowOpacity: 0.2,
        shadowRadius: 6,
        shadowOffset: { width: 0, height: 3 },
        elevation: 5,
      })}
    >
      <Feather name={icon} size={24} color={c.brandText} />
    </Pressable>
  );
}
