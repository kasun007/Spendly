import DateTimePicker from "@react-native-community/datetimepicker";
import * as Haptics from "expo-haptics";
import { categoryIcon } from "../lib/categoryIcon";
import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Image, Platform, Pressable, TextInput, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import type { Category } from "../../../shared/src/mobile-api";
import { formatDate, todayIso } from "../lib/core";
import { radius, space, useColors } from "../lib/theme";
import { Button, Chip, T } from "./ui";

const iso = (d: Date) => todayIso(d);
const fromIso = (s: string) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));

/** Today / Yesterday shortcuts plus the system date picker. Value is YYYY-MM-DD. */
export function DateField({ label = "Date", value, onChange }: { label?: string; value: string; onChange: (iso: string) => void }) {
  const [picking, setPicking] = useState(false);
  const today = iso(new Date());
  const yesterday = iso(new Date(Date.now() - 86_400_000));
  const other = value !== today && value !== yesterday;
  return (
    <View style={{ gap: space.sm }}>
      <T size={12} color="textMuted">
        {label}
      </T>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <Chip label="Today" selected={value === today} onPress={() => onChange(today)} />
        <Chip label="Yesterday" selected={value === yesterday} onPress={() => onChange(yesterday)} />
        <Chip label={other ? formatDate(value) : "Pick a date…"} selected={other} onPress={() => setPicking(true)} />
      </View>
      {picking && (
        <DateTimePicker
          value={fromIso(value)}
          mode="date"
          maximumDate={new Date()}
          display={Platform.OS === "ios" ? "inline" : "default"}
          onChange={(event, date) => {
            // Close after any choice (Android shows a dialog; iOS shows an inline calendar).
            setPicking(false);
            if (event.type === "set" && date) onChange(iso(date));
          }}
        />
      )}
    </View>
  );
}

/** Category chips with the most-used first; the rest behind "More". */
export function CategoryPicker({
  categories,
  value,
  onChange,
  usage,
  onAdd,
  label = "Category",
}: {
  categories: Category[];
  value: string;
  onChange: (id: string) => void;
  /** How often each category was used on this phone, to put favourites first. */
  usage: Record<string, number>;
  label?: string;
  /** Lets the user type a new category; returns the id to select, or null if the name was empty. */
  onAdd?: (name: string) => string | null;
}) {
  const c = useColors();
  const [all, setAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const submitNew = () => {
    const id = onAdd?.(name);
    if (!id) return;
    onChange(id);
    setAll(true);
    setAdding(false);
    setName("");
  };
  const sorted = useMemo(() => [...categories].sort((a, b) => (usage[b.id] ?? 0) - (usage[a.id] ?? 0)), [categories, usage]);
  const top = sorted.slice(0, onAdd ? 6 : 7);
  const shown = all || sorted.length <= 8 ? sorted : top.some((c) => c.id === value) ? top : [...top, ...sorted.filter((c) => c.id === value)];
  return (
    <View style={{ gap: space.sm }}>
      <T size={12} color="textMuted">
        {label}
      </T>
      {/* Icon grid: four per row, each category in its own colour. */}
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {shown.map((cat) => {
          const on = value === cat.id;
          return (
            <Pressable
              key={cat.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={cat.name}
              onPress={() => {
                void Haptics.selectionAsync().catch(() => {});
                onChange(cat.id);
              }}
              style={({ pressed }) => ({
                width: "23%",
                flexGrow: 1,
                alignItems: "center",
                gap: 6,
                paddingVertical: 10,
                paddingHorizontal: 4,
                borderRadius: radius.lg,
                borderWidth: 2,
                borderColor: on ? cat.color : "transparent",
                backgroundColor: on ? `${cat.color}1A` : c.card,
                transform: [{ scale: pressed ? 0.96 : 1 }],
              })}
            >
              <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: on ? cat.color : `${cat.color}22`, alignItems: "center", justifyContent: "center" }}>
                <Feather name={categoryIcon(cat.name)} size={19} color={on ? "#FFFFFF" : cat.color} />
              </View>
              <T size={11} weight={on ? "700" : "500"} numberOfLines={1} style={{ textAlign: "center" }}>
                {cat.name}
              </T>
            </Pressable>
          );
        })}
        {!all && sorted.length > shown.length && <GridButton icon="more-horizontal" label={`More (${sorted.length - shown.length})`} onPress={() => setAll(true)} />}
        {onAdd && !adding && <GridButton icon="plus" label="New" onPress={() => setAdding(true)} dashed />}
      </View>
      {adding && (
        <View style={{ gap: space.md, padding: space.md, borderRadius: radius.lg, borderWidth: 1, borderColor: c.brand, backgroundColor: c.brandSoft }}>
          <T size={14} weight="600">
            New category
          </T>
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            onSubmitEditing={submitNew}
            returnKeyType="done"
            maxLength={40}
            placeholder="e.g. Rental income"
            placeholderTextColor={c.textMuted}
            accessibilityLabel="New category name"
            style={{ minHeight: 56, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, paddingHorizontal: space.lg, color: c.text, backgroundColor: c.card, fontSize: 18 }}
          />
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <Button title="Cancel" kind="outline" onPress={() => setAdding(false)} style={{ flex: 1 }} />
            <Button title="Add category" kind="brand" icon="plus" onPress={submitNew} disabled={!name.trim()} style={{ flex: 2 }} />
          </View>
        </View>
      )}
    </View>
  );
}

function GridButton({ icon, label, onPress, dashed }: { icon: "plus" | "more-horizontal"; label: string; onPress: () => void; dashed?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label === "New" ? "Add a new category" : label}
      onPress={onPress}
      style={{ width: "23%", flexGrow: 1, alignItems: "center", gap: 6, paddingVertical: 10, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: dashed ? "dashed" : "solid", borderColor: dashed ? c.brand : c.border }}
    >
      <View style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: c.brandSoft, alignItems: "center", justifyContent: "center" }}>
        <Feather name={icon} size={19} color={c.brand} />
      </View>
      <T size={11} weight="600" color="brand" numberOfLines={1}>
        {label}
      </T>
    </Pressable>
  );
}

/** The amount, large and centred on a tinted panel (coral for expenses, emerald for income). */
export function AmountInput({ value, onChange, error, kind, autoFocus }: { value: string; onChange: (v: string) => void; error?: string | null; kind: "expense" | "income"; autoFocus?: boolean }) {
  const c = useColors();
  const tint = kind === "income" ? c.green : c.coral;
  return (
    <View style={{ gap: space.xs }}>
      <View style={{ alignItems: "center", gap: 2, paddingVertical: space.lg, borderRadius: radius.xl, backgroundColor: kind === "income" ? c.greenSoft : c.coralSoft, borderWidth: error ? 1.5 : 0, borderColor: c.destructive }}>
        <T size={12} weight="600" color="textMuted">
          {kind === "income" ? "Amount received" : "Amount spent"} · LKR
        </T>
        <TextInput
          value={value}
          onChangeText={onChange}
          keyboardType="decimal-pad"
          placeholder="0.00"
          placeholderTextColor={`${tint}88`}
          autoFocus={autoFocus}
          accessibilityLabel="Amount in LKR"
          style={{ fontSize: 44, fontWeight: "700", color: c.text, textAlign: "center", minWidth: 180, paddingVertical: 4 }}
        />
      </View>
      {error && (
        <T size={12} color="destructive" style={{ textAlign: "center" }}>
          {error}
        </T>
      )}
    </View>
  );
}

/** Take or choose a receipt photo to attach; shows a thumbnail with a remove button. */
export function PhotoField({ uri, onChange }: { uri: string | null; onChange: (uri: string | null) => void }) {
  const c = useColors();
  const pick = async (camera: boolean) => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8, allowsEditing: false };
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return;
    }
    const res = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (!res.canceled && res.assets[0]) onChange(res.assets[0].uri);
  };
  return (
    <View style={{ gap: space.sm }}>
      <T size={12} color="textMuted">
        Receipt photo (optional)
      </T>
      {uri ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <Image source={{ uri }} style={{ width: 64, height: 84, borderRadius: radius.sm, backgroundColor: c.muted }} accessibilityIgnoresInvertColors />
          <Pressable accessibilityRole="button" accessibilityLabel="Remove photo" onPress={() => onChange(null)} hitSlop={8} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Feather name="x-circle" size={18} color={c.textMuted} />
            <T color="textMuted">Remove</T>
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Chip label="Take photo" selected={false} onPress={() => void pick(true)} />
          <Chip label="Choose from library" selected={false} onPress={() => void pick(false)} />
        </View>
      )}
    </View>
  );
}
