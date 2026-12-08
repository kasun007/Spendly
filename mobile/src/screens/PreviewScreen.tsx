import { Feather } from "@expo/vector-icons";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, View, type LayoutChangeEvent } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Field, Row, T, type IconName } from "../components/ui";
import { useQueue } from "../lib/queue";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Longest side sent to the desktop: plenty for OCR, keeps uploads small. */
const MAX_SIDE = 2400;
const MIN_CROP = 60;

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
type Corner = "tl" | "tr" | "bl" | "br";

/** Screen 5: preview, rotate, crop (drag the corners) and add a note before queueing. */
export function PreviewScreen({ navigation, route }: RootScreen<"Preview">) {
  const c = useColors();
  const { enqueueReceipt } = useQueue();
  const [image, setImage] = useState(route.params);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [crop, setCrop] = useState<Rect | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<null | "rotate" | "save">(null);

  // Fit the image inside the measured area.
  const fit = useMemo(() => {
    if (!box.w || !box.h) return null;
    const scale = Math.min(box.w / image.width, box.h / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    return { scale, w, h, ox: (box.w - w) / 2, oy: (box.h - h) / 2 };
  }, [box, image]);

  const rect = crop ?? (fit ? { x: 0, y: 0, w: fit.w, h: fit.h } : null);
  const rectRef = useRef<Rect | null>(null);
  rectRef.current = rect;
  const fitRef = useRef(fit);
  fitRef.current = fit;

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setBox({ w: width, h: height });
    setCrop(null);
  };

  const rotate = async (deg: 90 | -90) => {
    setBusy("rotate");
    try {
      const ref = await ImageManipulator.manipulate(image.uri).rotate(deg).renderAsync();
      const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
      setImage({ uri: out.uri, width: out.width, height: out.height });
      setCrop(null);
    } catch {
      Alert.alert("Couldn't rotate", "Try again, or retake the photo.");
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!fit || !rect) return;
    setBusy("save");
    try {
      const s = 1 / fit.scale;
      const px = {
        originX: Math.max(0, Math.round(rect.x * s)),
        originY: Math.max(0, Math.round(rect.y * s)),
        width: Math.min(image.width, Math.round(rect.w * s)),
        height: Math.min(image.height, Math.round(rect.h * s)),
      };
      px.width = Math.min(px.width, image.width - px.originX);
      px.height = Math.min(px.height, image.height - px.originY);
      let ctx = ImageManipulator.manipulate(image.uri);
      const cropped = px.originX > 0 || px.originY > 0 || px.width < image.width || px.height < image.height;
      if (cropped) ctx = ctx.crop(px);
      const longest = Math.max(px.width, px.height);
      if (longest > MAX_SIDE) ctx = px.width >= px.height ? ctx.resize({ width: MAX_SIDE }) : ctx.resize({ height: MAX_SIDE });
      const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
      const uploadId = await enqueueReceipt({ uri: out.uri, width: out.width, height: out.height, note });
      navigation.reset({ index: 1, routes: [{ name: "Tabs" }, { name: "ProcessingStatus", params: { uploadId } }] });
    } catch {
      setBusy(null);
      Alert.alert("Couldn't save the photo", "There may not be enough space on this phone. Free some space and try again.");
    }
  };

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <View style={{ flex: 1, margin: space.lg, backgroundColor: "#111", borderRadius: 14, overflow: "hidden" }} onLayout={onLayout}>
          {fit && rect && (
            <View style={{ position: "absolute", left: fit.ox, top: fit.oy, width: fit.w, height: fit.h }}>
              <Image source={{ uri: image.uri }} style={{ width: fit.w, height: fit.h }} resizeMode="stretch" accessibilityLabel="Receipt photo" />
              <Shade rect={rect} w={fit.w} h={fit.h} />
              <View pointerEvents="none" style={{ position: "absolute", left: rect.x, top: rect.y, width: rect.w, height: rect.h, borderWidth: 2, borderColor: c.brand }} />
              {(["tl", "tr", "bl", "br"] as Corner[]).map((k) => (
                <Handle key={k} corner={k} rect={rect} rectRef={rectRef} fitRef={fitRef} onChange={setCrop} color={c.brand} />
              ))}
            </View>
          )}
          {busy === "rotate" && (
            <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.4)" }}>
              <ActivityIndicator color="#fff" />
            </View>
          )}
        </View>

        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md, paddingBottom: space.md }} keyboardShouldPersistTaps="handled">
          <Row style={{ justifyContent: "center", gap: space.lg }}>
            <ToolButton icon="rotate-ccw" label="Rotate left" onPress={() => void rotate(-90)} disabled={!!busy} />
            <ToolButton icon="rotate-cw" label="Rotate right" onPress={() => void rotate(90)} disabled={!!busy} />
            <ToolButton icon="maximize" label="Reset crop" onPress={() => setCrop(null)} disabled={!!busy} />
            <ToolButton icon="camera" label="Retake" onPress={() => navigation.replace("Camera")} disabled={!!busy} />
          </Row>
          <T size={12} color="textMuted" style={{ textAlign: "center" }}>
            Drag the corners to crop to the receipt.
          </T>
          <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Client lunch, Galle trip" maxLength={500} />
          <Button title="Send to desktop" icon="upload" kind="brand" loading={busy === "save"} disabled={!!busy} onPress={() => void save()} />
          <T size={12} color="textMuted" style={{ textAlign: "center" }}>
            If your desktop is offline, it’s saved here and sent automatically later.
          </T>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function ToolButton({ icon, label, onPress, disabled }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={disabled} style={({ pressed }) => ({ alignItems: "center", gap: 4, opacity: disabled ? 0.4 : pressed ? 0.6 : 1, minWidth: 64 })}>
      <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: c.card, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" }}>
        <Feather name={icon} size={20} color={c.text} />
      </View>
      <T size={11} color="textMuted">
        {label}
      </T>
    </Pressable>
  );
}

/** Darken everything outside the crop rectangle. */
function Shade({ rect, w, h }: { rect: Rect; w: number; h: number }) {
  const bg = "rgba(0,0,0,0.5)";
  return (
    <>
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: 0, width: w, height: rect.y, backgroundColor: bg }} />
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: rect.y + rect.h, width: w, height: h - rect.y - rect.h, backgroundColor: bg }} />
      <View pointerEvents="none" style={{ position: "absolute", left: 0, top: rect.y, width: rect.x, height: rect.h, backgroundColor: bg }} />
      <View pointerEvents="none" style={{ position: "absolute", left: rect.x + rect.w, top: rect.y, width: w - rect.x - rect.w, height: rect.h, backgroundColor: bg }} />
    </>
  );
}

function Handle({
  corner,
  rect,
  rectRef,
  fitRef,
  onChange,
  color,
}: {
  corner: Corner;
  rect: Rect;
  rectRef: React.RefObject<Rect | null>;
  fitRef: React.RefObject<{ w: number; h: number } | null>;
  onChange: (r: Rect) => void;
  color: string;
}) {
  const start = useRef<Rect | null>(null);
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          start.current = rectRef.current;
        },
        onPanResponderMove: (_e, g) => {
          const s = start.current;
          const f = fitRef.current;
          if (!s || !f) return;
          let { x, y, w, h } = s;
          const right = s.x + s.w;
          const bottom = s.y + s.h;
          if (corner === "tl" || corner === "bl") {
            x = Math.min(Math.max(0, s.x + g.dx), right - MIN_CROP);
            w = right - x;
          } else {
            w = Math.min(Math.max(MIN_CROP, s.w + g.dx), f.w - s.x);
          }
          if (corner === "tl" || corner === "tr") {
            y = Math.min(Math.max(0, s.y + g.dy), bottom - MIN_CROP);
            h = bottom - y;
          } else {
            h = Math.min(Math.max(MIN_CROP, s.h + g.dy), f.h - s.y);
          }
          onChange({ x, y, w, h });
        },
      }),
    [corner, rectRef, fitRef, onChange],
  );
  const size = 36;
  const left = corner === "tl" || corner === "bl" ? rect.x - size / 2 : rect.x + rect.w - size / 2;
  const top = corner === "tl" || corner === "tr" ? rect.y - size / 2 : rect.y + rect.h - size / 2;
  return (
    <View
      {...responder.panHandlers}
      accessibilityLabel={`Crop corner ${corner}`}
      hitSlop={12}
      style={{ position: "absolute", left, top, width: size, height: size, alignItems: "center", justifyContent: "center" }}
    >
      <View style={{ width: 18, height: 18, borderRadius: 9, backgroundColor: "#fff", borderWidth: 3, borderColor: color }} />
    </View>
  );
}
