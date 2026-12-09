import * as LocalAuthentication from "expo-local-authentication";
import { Feather } from "@expo/vector-icons";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { storage } from "../lib/storage";
import { space, useColors } from "../lib/theme";
import { Logo } from "./BrandSplash";
import { Button, T } from "./ui";

/** Ask again after the app has been in the background this long. */
const RELOCK_AFTER_MS = 60_000;

/**
 * Optional app lock (Settings › Security): fingerprint, face or the device PIN when Spendly
 * opens, and again after a minute in the background. Content stays mounted underneath so the
 * upload queue keeps working; the cover hides it.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const c = useColors();
  const [locked, setLocked] = useState(false);
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const backgroundAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    setError(null);
    const res = await LocalAuthentication.authenticateAsync({ promptMessage: "Unlock Spendly", disableDeviceFallback: false });
    if (res.success) setLocked(false);
    else if (res.error !== "user_cancel" && res.error !== "system_cancel") setError("Couldn't confirm it's you. Try again.");
  }, []);

  useEffect(() => {
    void storage.getPrefs().then((p) => {
      setChecked(true);
      if (p.appLock) {
        setLocked(true);
        void unlock();
      }
    });
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") backgroundAt.current = Date.now();
      if (state === "active" && backgroundAt.current && Date.now() - backgroundAt.current > RELOCK_AFTER_MS) {
        backgroundAt.current = null;
        void storage.getPrefs().then((p) => {
          if (!p.appLock) return;
          setLocked(true);
          void unlock();
        });
      }
    });
    return () => sub.remove();
  }, [unlock]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {(locked || !checked) && (
        <View
          accessibilityViewIsModal
          style={[StyleSheet.absoluteFill, { backgroundColor: c.surface, alignItems: "center", justifyContent: "center", gap: space.xl, padding: space.xl, zIndex: 200 }]}
        >
          {checked && (
            <>
              <Logo width={180} />
              <Feather name="lock" size={28} color={c.textMuted} />
              <T color="textMuted" style={{ textAlign: "center" }}>
                Spendly is locked.
              </T>
              {error && (
                <T color="destructive" style={{ textAlign: "center" }}>
                  {error}
                </T>
              )}
              <Button title="Unlock" icon="unlock" kind="brand" onPress={() => void unlock()} />
            </>
          )}
        </View>
      )}
    </View>
  );
}

/** Whether this phone can lock the app (has biometrics or at least a device PIN). */
export async function canUseAppLock(): Promise<boolean> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  return level !== LocalAuthentication.SecurityLevel.NONE;
}
