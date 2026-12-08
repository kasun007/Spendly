import { Feather } from "@expo/vector-icons";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as Haptics from "expo-haptics";
import * as ImagePicker from "expo-image-picker";
import { useRef, useState } from "react";
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, EmptyState, Screen, T } from "../components/ui";
import type { RootScreen } from "../navigation";

/** Screen 4: photograph a receipt, or pick one from the library. */
export function CameraScreen({ navigation }: RootScreen<"Camera">) {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const [flash, setFlash] = useState<"off" | "on" | "auto">("auto");
  const [taking, setTaking] = useState(false);
  const [ready, setReady] = useState(false);
  const insets = useSafeAreaInsets();

  if (!permission) return <Screen><ActivityIndicator /></Screen>;
  if (!permission.granted) {
    return (
      <Screen>
        <EmptyState
          icon="camera-off"
          title="Camera access needed"
          body="Allow camera access to photograph receipts. You can also pick a photo from your library."
          action={
            <View style={{ gap: 12 }}>
              {permission.canAskAgain ? (
                <Button title="Allow camera" onPress={requestPermission} />
              ) : (
                <Button title="Open Settings" kind="outline" onPress={() => Linking.openSettings()} />
              )}
              <Button title="Choose from library" kind="outline" icon="image" onPress={() => void pick()} />
            </View>
          }
        />
      </Screen>
    );
  }

  async function shoot() {
    if (!camera.current || taking) return;
    setTaking(true);
    try {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const photo = await camera.current.takePictureAsync({ quality: 0.9, skipProcessing: false });
      navigation.replace("Preview", { uri: photo.uri, width: photo.width, height: photo.height });
    } finally {
      setTaking(false);
    }
  }

  async function pick() {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    navigation.replace("Preview", { uri: a.uri, width: a.width, height: a.height });
  }

  const flashIcon = flash === "on" ? "zap" : flash === "off" ? "zap-off" : "zap";
  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" flash={flash} onCameraReady={() => setReady(true)} />
      <View pointerEvents="none" style={styles.guide}>
        <View style={styles.guideBox} />
        <T size={13} style={{ color: "#fff", marginTop: 12 }}>
          Fit the whole receipt inside the frame
        </T>
      </View>
      <View style={[styles.controls, { paddingBottom: insets.bottom + 24 }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Choose from library" onPress={() => void pick()} style={styles.side}>
          <Feather name="image" size={24} color="#fff" />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Take photo"
          disabled={!ready || taking}
          onPress={() => void shoot()}
          style={({ pressed }) => [styles.shutter, { opacity: !ready || taking ? 0.5 : pressed ? 0.8 : 1 }]}
        >
          {taking ? <ActivityIndicator color="#000" /> : <View style={styles.shutterInner} />}
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Flash ${flash}`}
          onPress={() => setFlash((f) => (f === "auto" ? "on" : f === "on" ? "off" : "auto"))}
          style={styles.side}
        >
          <Feather name={flashIcon} size={24} color="#fff" />
          <T size={10} style={{ color: "#fff" }}>
            {flash.toUpperCase()}
          </T>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  guide: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", paddingBottom: 120 },
  guideBox: { width: "78%", aspectRatio: 0.62, borderRadius: 16, borderWidth: 2, borderColor: "rgba(255,255,255,0.7)", borderStyle: "dashed" },
  controls: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingTop: 20, backgroundColor: "rgba(0,0,0,0.45)" },
  side: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  shutter: { width: 76, height: 76, borderRadius: 38, backgroundColor: "#fff", alignItems: "center", justifyContent: "center" },
  shutterInner: { width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: "#000" },
});
