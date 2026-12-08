import { useLayoutEffect, useMemo, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { PAYMENT_METHODS, type PaymentMethod } from "../../../shared/src/mobile-api";
import { Button, Chip, Field, Notice, T } from "../components/ui";
import { formatDate, formatMoney, parseDate, parseMoney, todayIso } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useProjects } from "../lib/projects";
import { useQueue } from "../lib/queue";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Screen 8: record an expense without a receipt. It becomes a draft on the desktop. */
export function QuickExpenseScreen({ navigation, route }: RootScreen<"QuickExpense">) {
  const c = useColors();
  const conn = useConnection();
  const { enqueueQuick } = useQueue();
  const { projects, addExpense } = useProjects();
  const project = route.params?.projectId ? projects.find((p) => p.clientId === route.params?.projectId) : undefined;

  useLayoutEffect(() => {
    if (project) navigation.setOptions({ title: `Add to ${project.name}` });
  }, [navigation, project]);
  const [amount, setAmount] = useState("");
  const [vendor, setVendor] = useState("");
  const [date, setDate] = useState(formatDate(todayIso()));
  const [categoryId, setCategoryId] = useState("cat-food");
  const [payment, setPayment] = useState<PaymentMethod>("Card");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const amountMinor = parseMoney(amount);
  const isoDate = parseDate(date);
  const errors = {
    amount: amountMinor === null || amountMinor <= 0 ? "Enter an amount greater than 0, with up to 2 decimals." : null,
    vendor: vendor.trim() ? null : "Enter who you paid.",
    date: isoDate ? null : "Use DD/MM/YYYY.",
  };
  const valid = !errors.amount && !errors.vendor && !errors.date;

  const suggestions = useMemo(() => {
    const q = vendor.trim().toLowerCase();
    if (q.length < 2) return [];
    return conn.vendors.filter((v) => v.name.toLowerCase().includes(q) && v.name.toLowerCase() !== q).slice(0, 4);
  }, [vendor, conn.vendors]);

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    setSaving(true);
    if (project) {
      // Project expenses stay on this phone until the project is pushed.
      addExpense(project.clientId, {
        amountMinor: amountMinor!,
        currency: "LKR",
        date: isoDate!,
        vendor: vendor.trim(),
        categoryId,
        paymentMethod: payment,
        note: note.trim() || undefined,
      });
      setSaving(false);
      navigation.goBack();
      return;
    }
    await enqueueQuick({
      amountMinor: amountMinor!,
      currency: "LKR",
      date: isoDate!,
      vendor: vendor.trim(),
      categoryId,
      paymentMethod: payment,
      note: note.trim() || undefined,
    });
    setSaving(false);
    Alert.alert(
      conn.phase === "online" ? "Sent for approval" : "Saved on this phone",
      conn.phase === "online"
        ? `${formatMoney(amountMinor!)} at ${vendor.trim()} is waiting for your approval in Expenses › Drafts on the desktop.`
        : `${formatMoney(amountMinor!)} at ${vendor.trim()} will be sent to your desktop automatically when it's reachable. Track it in History.`,
    );
    navigation.goBack();
  };

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
          <Notice tone="info">
            {project
              ? `Added to ${project.name} on this phone. Push the project when you're ready to send it to your desktop.`
              : conn.phase === "online"
              ? "This goes to your desktop for approval. It appears in your expenses once you approve it there."
              : "Your desktop isn’t reachable right now. The expense is kept on this phone and sent automatically when it is, then you approve it on the desktop."}
          </Notice>

          <Field
            label="Amount (LKR)"
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="0.00"
            autoFocus
            error={touched ? errors.amount : null}
            style={{ fontSize: 26, fontWeight: "600", textAlign: "right", minHeight: 60 }}
          />

          <View style={{ gap: space.sm }}>
            <Field label="Vendor" value={vendor} onChangeText={setVendor} placeholder="Who did you pay?" autoCapitalize="words" error={touched ? errors.vendor : null} />
            {suggestions.length > 0 && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {suggestions.map((v) => (
                  <Chip
                    key={v.id}
                    label={v.name}
                    selected={false}
                    onPress={() => {
                      setVendor(v.name);
                      if (v.defaultCategoryId) setCategoryId(v.defaultCategoryId);
                    }}
                  />
                ))}
              </View>
            )}
          </View>

          <View style={{ gap: space.sm }}>
            <T size={12} color="textMuted">
              Category
            </T>
            <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {conn.categories.map((cat) => (
                <Chip key={cat.id} label={cat.name} color={cat.color} selected={categoryId === cat.id} onPress={() => setCategoryId(cat.id)} />
              ))}
            </View>
          </View>

          <View style={{ gap: space.sm }}>
            <T size={12} color="textMuted">
              Payment
            </T>
            <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {PAYMENT_METHODS.map((m) => (
                <Chip key={m} label={m} selected={payment === m} onPress={() => setPayment(m)} />
              ))}
            </View>
          </View>

          <Field label="Date" value={date} onChangeText={setDate} placeholder="DD/MM/YYYY" keyboardType="numbers-and-punctuation" error={touched ? errors.date : null} />
          <Field label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={500} />

          <Button
            title={project ? "Add to project" : conn.phase === "online" ? "Send for approval" : "Save and send later"}
            icon={project ? "folder-plus" : "send"}
            kind="brand"
            loading={saving}
            onPress={() => void submit()}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
