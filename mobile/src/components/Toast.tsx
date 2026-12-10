import { Feather } from "@expo/vector-icons";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { radius, space, useColors } from "../lib/theme";
import { T, type IconName } from "./ui";

type Tone = "success" | "info" | "warning";
type ToastMsg = { id: number; title: string; body?: string; tone: Tone };

const Ctx = createContext<(t: Omit<ToastMsg, "id" | "tone"> & { tone?: Tone }) => void>(() => {});

/** Non-blocking confirmation at the bottom of the screen; tap to dismiss, gone after a few seconds. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [msg, setMsg] = useState<ToastMsg | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hide = useCallback(() => {
    Animated.timing(anim, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setMsg(null));
  }, [anim]);

  const show = useCallback(
    (t: Omit<ToastMsg, "id" | "tone"> & { tone?: Tone }) => {
      setMsg({ ...t, tone: t.tone ?? "success", id: Date.now() });
      AccessibilityInfo.announceForAccessibility(t.body ? `${t.title}. ${t.body}` : t.title);
    },
    [],
  );

  useEffect(() => {
    if (!msg) return;
    anim.setValue(0);
    Animated.spring(anim, { toValue: 1, useNativeDriver: true, friction: 8 }).start();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(hide, msg.body ? 4500 : 3000);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [msg, anim, hide]);

  const accent = msg?.tone === "warning" ? c.warning : msg?.tone === "info" ? c.blue : c.green;
  const icon: IconName = msg?.tone === "warning" ? "alert-triangle" : msg?.tone === "info" ? "info" : "check";

  return (
    <Ctx.Provider value={show}>
      {children}
      {msg && (
        <Animated.View
          pointerEvents="box-none"
          style={{
            position: "absolute",
            left: space.lg,
            right: space.lg,
            bottom: insets.bottom + 72,
            opacity: anim,
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) }],
          }}
        >
          <Pressable
            accessibilityRole="alert"
            onPress={hide}
            style={{
              flexDirection: "row",
              gap: space.md,
              alignItems: "center",
              backgroundColor: c.card,
              borderRadius: radius.lg,
              borderLeftWidth: 4,
              borderLeftColor: accent,
              padding: space.md,
              shadowColor: "#000",
              shadowOpacity: 0.18,
              shadowRadius: 12,
              shadowOffset: { width: 0, height: 4 },
              elevation: 8,
            }}
          >
            <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: accent, alignItems: "center", justifyContent: "center" }}>
              <Feather name={icon} size={16} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <T weight="600">{msg.title}</T>
              {msg.body && (
                <T size={13} color="textMuted">
                  {msg.body}
                </T>
              )}
            </View>
          </Pressable>
        </Animated.View>
      )}
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
