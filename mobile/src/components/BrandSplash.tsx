import * as SplashScreen from "expo-splash-screen";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, StyleSheet, View } from "react-native";
import { isDarkScheme, useColors } from "../lib/theme";

// Keep the native splash (the wallet mark) up until this screen has drawn, so there's no blank frame.
void SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ fade: true, duration: 200 });

export const SPLASH_BG = { light: "#FFFFFF", dark: "#141417" } as const;
const LOGO = { light: require("../../assets/logo.png"), dark: require("../../assets/logo-dark.png") };
const LOGO_RATIO = 782 / 240;
const MIN_VISIBLE_MS = 900;

/**
 * Full-screen brand splash drawn over the app while it loads. Takes over from the native splash
 * (the mark alone, since Android 12+ only allows an icon there), shows the full logo, then fades
 * out once `ready` is true and it has been visible briefly.
 */
export function BrandSplash({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const c = useColors();
  const dark = isDarkScheme(c);
  const shownAt = useRef(Date.now());
  const logo = useRef(new Animated.Value(0)).current;
  const screen = useRef(new Animated.Value(1)).current;
  const bar = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
  }, []);

  useEffect(() => {
    Animated.timing(logo, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
    const loop = Animated.loop(Animated.timing(bar, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [logo, bar]);

  useEffect(() => {
    if (!ready) return;
    const wait = Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt.current));
    const t = setTimeout(() => {
      Animated.timing(screen, { toValue: 0, duration: 260, useNativeDriver: true }).start(({ finished }) => finished && onDone());
    }, wait);
    return () => clearTimeout(t);
  }, [ready, screen, onDone]);

  const width = 230;
  return (
    <Animated.View
      accessibilityRole="progressbar"
      accessibilityLabel="Loading Spendly"
      style={[StyleSheet.absoluteFill, styles.center, { backgroundColor: dark ? SPLASH_BG.dark : SPLASH_BG.light, opacity: screen }]}
      onLayout={() => void SplashScreen.hideAsync().catch(() => {})}
    >
      <Animated.View
        style={{
          opacity: logo,
          transform: reduceMotion ? [] : [{ translateY: logo.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }, { scale: logo.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) }],
        }}
      >
        <Image source={dark ? LOGO.dark : LOGO.light} style={{ width, height: width / LOGO_RATIO }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
      <View style={[styles.track, { backgroundColor: dark ? "rgba(138,164,255,0.16)" : "rgba(23,94,232,0.12)" }]}>
        <Animated.View
          style={[
            styles.thumb,
            { backgroundColor: dark ? "#8AA4FF" : "#1A6CF2" },
            reduceMotion ? { left: "30%" } : { transform: [{ translateX: bar.interpolate({ inputRange: [0, 1], outputRange: [-48, 120] }) }] },
          ]}
        />
      </View>
    </Animated.View>
  );
}

/** The full logo for use inside screens. */
export function Logo({ width = 180 }: { width?: number }) {
  const dark = isDarkScheme(useColors());
  return (
    <Image
      source={dark ? LOGO.dark : LOGO.light}
      style={{ width, height: width / LOGO_RATIO }}
      resizeMode="contain"
      accessibilityRole="image"
      accessibilityLabel="Spendly"
    />
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center", gap: 32, zIndex: 100 },
  track: { width: 120, height: 3, borderRadius: 3, overflow: "hidden" },
  thumb: { width: 48, height: 3, borderRadius: 3 },
});
