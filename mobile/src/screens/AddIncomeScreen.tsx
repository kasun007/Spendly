import * as Haptics from "expo-haptics";
import { useToast } from "../components/Toast";
import { useCustomIncomeCategories } from "../lib/customCategories";
import { useLayoutEffect, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AmountInput, CategoryPicker, DateField } from "../components/form";
import { GradientButton, Segmented } from "../components/premium";
import { Chip, Field, Notice } from "../components/ui";
import { formatAmount, formatMoney, parseMoney, todayIso } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { gradients, space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Record money coming in. It becomes an income draft on the desktop, approved in Income. */
export function AddIncomeScreen({
  navigation,
  route,
}: RootScreen<"AddIncome">) {
  const toast = useToast();
  const c = useColors();
  const conn = useConnection();
  const { items, enqueueIncome, editItem } = useQueue();
  const editId = route.params?.editId;
  const queued = editId
    ? items.find((i) => i.uploadId === editId && i.kind === "income")
    : undefined;
  const editing = queued?.kind === "income" ? queued.body : undefined;

  useLayoutEffect(
    () =>
      navigation.setOptions({ title: editing ? "Edit income" : "Add income" }),
    [navigation, editing],
  );

  const desktopIncomeCategories = useMemo(
    () => conn.allCategories.filter((x) => x.kind === "income" && !x.archived),
    [conn.allCategories],
  );
  // Plus any typed on this phone, reusable until the desktop has them.
  const custom = useCustomIncomeCategories(desktopIncomeCategories, c.violet);
  const incomeCategories = custom.categories;
  const [amount, setAmount] = useState(
    editing ? formatAmount(editing.amountMinor).replace(/,/g, "") : (route.params?.amount ?? ""),
  );
  const [source, setSource] = useState(editing?.source ?? "");
  const [date, setDate] = useState(editing?.date ?? todayIso());
  const [categoryId, setCategoryId] = useState(
    editing?.categoryId ?? incomeCategories[0]?.id ?? "cat-client",
  );
  const [note, setNote] = useState(editing?.note ?? "");
  const [touched, setTouched] = useState(false);

  const amountMinor = parseMoney(amount);
  const errors = {
    amount:
      amountMinor === null || amountMinor <= 0
        ? "Enter an amount greater than 0, with up to 2 decimals."
        : null,
    source: source.trim() ? null : "Enter who paid you.",
  };

  const usage = useMemo(() => {
    const u: Record<string, number> = {};
    for (const i of Object.values(conn.income))
      u[i.categoryId] = (u[i.categoryId] ?? 0) + 1;
    return u;
  }, [conn.income]);
  const previousSources = useMemo(() => {
    const q = source.trim().toLowerCase();
    const all = [...new Set(Object.values(conn.income).map((i) => i.source))];
    return (
      q.length < 1
        ? all
        : all.filter(
            (s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q,
          )
    ).slice(0, 4);
  }, [source, conn.income]);

  const submit = async () => {
    setTouched(true);
    if (errors.amount || errors.source) return;
    const fields = {
      amountMinor: amountMinor!,
      currency: "LKR",
      date,
      source: source.trim(),
      categoryId: custom.resolve(categoryId),
      note: note.trim() || undefined,
    };
    if (editing) {
      if (!editItem(editId!, fields))
        Alert.alert(
          "Already sent",
          "This income started sending before you saved, so the change wasn't applied.",
        );
    } else {
      await enqueueIncome(fields);
      toast({
        title:
          conn.phase === "online" ? "Sent for approval" : "Saved on this phone",
        body:
          conn.phase === "online"
            ? `${formatMoney(amountMinor!)} from ${source.trim()} is waiting for your approval in Income on the desktop.`
            : `${formatMoney(amountMinor!)} from ${source.trim()} will be sent automatically when your desktop is reachable.`,
        tone: conn.phase === "online" ? "success" : "info",
      });
    }
    void Haptics.notificationAsync(
      Haptics.NotificationFeedbackType.Success,
    ).catch(() => {});
    navigation.goBack();
  };

  return (
    <SafeAreaView
      edges={["bottom"]}
      style={{ flex: 1, backgroundColor: c.surface }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={{ padding: space.lg, gap: space.lg }}
          keyboardShouldPersistTaps="handled"
        >
          <Notice tone="info">
            {editing
              ? "You can change this until it's sent to your desktop."
              : "Income from the phone is approved on the desktop before it counts."}
          </Notice>
          {!editing && (
            <Segmented
              value="income"
              tone={c.green}
              onChange={(k) => {
                if (k === "expense") navigation.replace("QuickExpense", { amount });
              }}
              options={[
                { key: "expense", label: "Expense", icon: "arrow-up-right" },
                { key: "income", label: "Income", icon: "arrow-down-left" },
              ]}
            />
          )}
          <AmountInput value={amount} onChange={setAmount} kind="income" autoFocus={!editing} error={touched ? errors.amount : null} />
          <View style={{ gap: space.sm }}>
            <Field
              label="From"
              value={source}
              onChangeText={setSource}
              placeholder="Client, employer…"
              autoCapitalize="words"
              error={touched ? errors.source : null}
            />
            {previousSources.length > 0 && (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: space.sm,
                }}
              >
                {previousSources.map((s) => (
                  <Chip
                    key={s}
                    label={s}
                    selected={false}
                    onPress={() => setSource(s)}
                  />
                ))}
              </View>
            )}
          </View>
          <CategoryPicker
            categories={incomeCategories}
            value={categoryId}
            onChange={setCategoryId}
            usage={usage}
            onAdd={custom.add}
          />
          <DateField value={date} onChange={setDate} />
          <Field
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={500}
            placeholder="Invoice number, project…"
          />

        </ScrollView>
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, backgroundColor: c.surface }}>
          <GradientButton
            title={editing ? "Save changes" : conn.phase === "online" ? "Send for approval" : "Save and send later"}
            icon={editing ? "check" : "send"}
            colors={gradients(c).income}
            onPress={() => void submit()}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
