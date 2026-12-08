import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import { useRef, useState } from "react";
import { ActivityIndicator, Linking, StyleSheet, View } from "react-native";
import { Button, EmptyState, Notice, Screen, T } from "../components/ui";
import { parsePairingPayload } from "../lib/core";
import { useConnection } from "../lib/connection";
import { space } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Screen 2: scan the desktop's pairing QR code and exchange it for a device token. */
export function QRScannerScreen({ navigation }: RootScreen<"QRScanner">) {
  const [permission, requestPermission] = useCameraPermissions();
  const { pairWith } = useConnection();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const handled = useRef(false);

  if (!permission) return <Screen><ActivityIndicator /></Screen>;
  if (!permission.granted) {
    return (
      <Screen>
        <EmptyState
          icon="camera-off"
          title="Camera access needed"
          body="Spendly uses the camera to scan the pairing code on your desktop."
          action={
            permission.canAskAgain ? (
              <Button title="Allow camera" onPress={requestPermission} />
            ) : (
              <Button title="Open Settings" kind="outline" onPress={() => Linking.openSettings()} />
            )
          }
        />
      </Screen>
    );
  }

  const onScan = async (data: string) => {
    if (handled.current || busy) return;
    const parsed = parsePairingPayload(data);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    handled.current = true;
    setBusy(true);
    setError(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    const res = await pairWith(parsed.payload);
    setBusy(false);
    if (res.ok) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      navigation.reset({ index: 0, routes: [{ name: "Tabs" }] });
    } else {
      setError(res.error);
      // Let the user scan again (e.g. after the desktop shows a fresh code).
      setTimeout(() => (handled.current = false), 1500);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
        onBarcodeScanned={({ data }) => void onScan(data)}
      />
      <View pointerEvents="none" style={styles.frameWrap}>
        <View style={styles.frame} />
      </View>
      <View style={styles.bottom}>
        {busy ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <ActivityIndicator color="#fff" />
            <T color="primaryText" style={{ color: "#fff" }}>
              Pairing with your desktop…
            </T>
          </View>
        ) : (
          <T style={{ color: "#fff", textAlign: "center" }}>Point at the QR code on the desktop’s Mobile Devices page.</T>
        )}
        {error && <Notice tone="warning">{error}</Notice>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frameWrap: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center" },
  frame: { width: 250, height: 250, borderRadius: 20, borderWidth: 3, borderColor: "rgba(255,255,255,0.9)" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, padding: space.xl, paddingBottom: 48, gap: space.md, backgroundColor: "rgba(0,0,0,0.55)" },
});
