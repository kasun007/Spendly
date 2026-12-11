import { Feather } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { useToast } from "../components/Toast";
import { useLayoutEffect, useMemo, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import {
  PAYMENT_METHODS,
  type PaymentMethod,
} from "../../../shared/src/mobile-api";
import { AmountInput, CategoryPicker, DateField, PhotoField } from "../components/form";
import { GradientButton, Segmented } from "../components/premium";
import { Chip, Field, Notice, T } from "../components/ui";
import { formatAmount, formatMoney, parseMoney, payeeLabel, todayIso } from "../lib/core";
import { useConnection } from "../lib/connection";
import { persistPhoto } from "../lib/photos";
import { useProjects } from "../lib/projects";
import { useQueue } from "../lib/queue";
import { useBudgets, useTemplates } from "../lib/summary";
import { gradients, space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/**
 * Add an expense (sent to the desktop for approval), add one to a project (kept on the phone
 * until the project is pushed), or edit either before it has been sent.
 */
export function QuickExpenseScreen({
  navigation,
  route,
}: RootScreen<"QuickExpense">) {
  const toast = useToast();
  const c = useColors();
  const templates = useTemplates();
  const conn = useConnection();
  const { items, enqueueQuick, enqueueReceipt, editItem } = useQueue();
  const { projects, addExpense, updateExpense, allExpenses } = useProjects();
  const budgets = useBudgets();

  // What are we editing, if anything?
  const editId = route.params?.editId;
  const queued = editId
    ? items.find((i) => i.uploadId === editId && i.kind === "quick")
    : undefined;
  const queuedBody = queued?.kind === "quick" ? queued.body : undefined;
  const projectExpense = editId
    ? allExpenses.find((e) => e.clientId === editId && !e.pushed)
    : undefined;
  const editing = queuedBody ?? projectExpense;
  const projectId =
    route.params?.projectId ??
    projectExpense?.projectId ??
    queuedBody?.projectId ??
    undefined;
  const project = projectId
    ? projects.find((p) => p.clientId === projectId)
    : undefined;

  useLayoutEffect(() => {
    navigation.setOptions({
      title: editing
        ? "Edit expense"
        : project
          ? `Add to ${project.name}`
          : "Add expense",
    });
  }, [navigation, project, editing]);

  const [amount, setAmount] = useState(
    editing
      ? formatAmount(editing.amountMinor).replace(/,/g, "")
      : (route.params?.amount ?? ""),
  );
  const [vendor, setVendor] = useState(editing?.vendor ?? "");
  const [date, setDate] = useState(editing?.date ?? todayIso());
  const [categoryId, setCategoryId] = useState(
    editing?.categoryId ?? conn.categories[0]?.id ?? "cat-food",
  );
  const [payment, setPayment] = useState<PaymentMethod>(
    editing?.paymentMethod ?? "Card",
  );
  const [note, setNote] = useState(editing?.note ?? "");
  const [photo, setPhoto] = useState<string | null>(
    projectExpense?.photoUri ?? null,
  );
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);

  const amountMinor = parseMoney(amount);
  const errors = {
    amount:
      amountMinor === null || amountMinor <= 0
        ? "Enter an amount greater than 0, with up to 2 decimals."
        : null,
    vendor: null as string | null, // optional: rent, fees…
  };
  const valid = !errors.amount && !errors.vendor;

  const suggestions = useMemo(() => {
    const q = vendor.trim().toLowerCase();
    if (q.length < 2) return [];
    return conn.vendors
      .filter(
        (v) => v.name.toLowerCase().includes(q) && v.name.toLowerCase() !== q,
      )
      .slice(0, 4);
  }, [vendor, conn.vendors]);

  // Favourite categories: how often each was used from this phone.
  const usage = useMemo(() => {
    const u: Record<string, number> = {};
    for (const q of Object.values(conn.quick))
      u[q.categoryId] = (u[q.categoryId] ?? 0) + 1;
    for (const e of allExpenses) u[e.categoryId] = (u[e.categoryId] ?? 0) + 1;
    return u;
  }, [conn.quick, allExpenses]);

  const budget = budgets.find((b) => b.categoryId === categoryId);
  const budgetHint = budget
    ? budget.spentMinor > budget.limitMinor
      ? `${budget.name} is over its monthly budget by ${formatMoney(budget.spentMinor - budget.limitMinor)}.`
      : `${formatMoney(budget.limitMinor - budget.spentMinor)} left of the ${budget.name} budget this month.`
    : null;

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    setSaving(true);
    const fields = {
      amountMinor: amountMinor!,
      currency: "LKR",
      date,
      vendor: vendor.trim(),
      categoryId,
      paymentMethod: payment,
      note: note.trim() || undefined,
    };
    try {
      if (projectExpense) {
        let photoUri = projectExpense.photoUri ?? null;
        if (photo !== photoUri)
          photoUri = photo ? await persistPhoto(photo) : null;
        updateExpense(projectExpense.clientId, { ...fields, photoUri });
      } else if (queuedBody) {
        if (!editItem(editId!, fields))
          Alert.alert(
            "Already sent",
            "This expense started sending before you saved, so the change wasn't applied.",
          );
      } else if (project) {
        // Project expenses stay on this phone until the project is pushed.
        addExpense(project.clientId, {
          ...fields,
          photoUri: photo ? await persistPhoto(photo) : null,
        });
      } else {
        const clientId = await enqueueQuick({ ...fields, clientId: undefined });
        if (photo)
          await enqueueReceipt({
            uri: photo,
            width: 0,
            height: 0,
            note: null,
            attachTo: clientId,
          });
        toast({
          title:
            conn.phase === "online"
              ? "Sent for approval"
              : "Saved on this phone",
          body:
            conn.phase === "online"
              ? `${formatMoney(amountMinor!)} for ${payeeLabel(vendor, note, conn.categories.find((x) => x.id === categoryId)?.name)} is waiting for your approval in Expenses › Drafts on the desktop.`
              : `${formatMoney(amountMinor!)} for ${payeeLabel(vendor, note, conn.categories.find((x) => x.id === categoryId)?.name)} will be sent to your desktop automatically when it's reachable. Track it in History.`,
          tone: conn.phase === "online" ? "success" : "info",
        });
      }
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      navigation.goBack();
    } finally {
      setSaving(false);
    }
  };

  const notice = editing
    ? "You can change this until it's sent to your desktop."
    : project
      ? `Added to ${project.name} on this phone. Push the project when you're ready to send it to your desktop.`
      : conn.phase === "online"
        ? "This goes to your desktop for approval. It appears in your expenses once you approve it there."
        : "Your desktop isn’t reachable right now. The expense is kept on this phone and sent automatically when it is, then you approve it on the desktop.";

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
          <Notice tone="info">{notice}</Notice>

          {!editing && templates.length > 0 && (
            <View style={{ gap: space.sm }}>
              <T size={12} color="textMuted">
                Saved expenses · tap to fill in
              </T>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                {templates.map((t) => (
                  <Pressable
                    key={t.id}
                    accessibilityRole="button"
                    accessibilityLabel={`Fill in ${t.name}, ${formatMoney(t.amountMinor, t.currency)}`}
                    onPress={() => {
                      setAmount(formatAmount(t.amountMinor).replace(/,/g, ""));
                      setVendor(t.vendorName);
                      if (conn.categories.some((x) => x.id === t.categoryId)) setCategoryId(t.categoryId);
                      if ((PAYMENT_METHODS as readonly string[]).includes(t.paymentMethod)) setPayment(t.paymentMethod as PaymentMethod);
                      setNote(t.note ?? t.description ?? "");
                      void Haptics.selectionAsync().catch(() => {});
                    }}
                    style={({ pressed }) => ({
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      paddingHorizontal: space.md,
                      minHeight: 44,
                      borderRadius: 999,
                      backgroundColor: c.violetSoft,
                      opacity: pressed ? 0.7 : 1,
                    })}
                  >
                    <Feather name="bookmark" size={14} color={c.violet} />
                    <T size={14} weight="600">
                      {t.name}
                    </T>
                    <T size={13} color="textMuted">
                      {formatMoney(t.amountMinor, t.currency)}
                    </T>
                  </Pressable>
                ))}
              </View>
            </View>
          )}

          {!editing && !project && (
            <Segmented
              value="expense"
              tone={c.coral}
              onChange={(k) => {
                if (k === "income") navigation.replace("AddIncome", { amount });
              }}
              options={[
                { key: "expense", label: "Expense", icon: "arrow-up-right" },
                { key: "income", label: "Income", icon: "arrow-down-left" },
              ]}
            />
          )}

          <AmountInput
            value={amount}
            onChange={setAmount}
            kind="expense"
            autoFocus={!editing}
            error={touched ? errors.amount : null}
          />

          <View style={{ gap: space.sm }}>
            <Field
              label="Vendor (optional)"
              value={vendor}
              onChangeText={setVendor}
              placeholder="Leave empty for rent, fees…"
              autoCapitalize="words"
              error={touched ? errors.vendor : null}
            />
            {suggestions.length > 0 && (
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  gap: space.sm,
                }}
              >
                {suggestions.map((v) => (
                  <Chip
                    key={v.id}
                    label={v.name}
                    selected={false}
                    onPress={() => {
                      setVendor(v.name);
                      if (
                        v.defaultCategoryId &&
                        conn.categories.some(
                          (x) => x.id === v.defaultCategoryId,
                        )
                      )
                        setCategoryId(v.defaultCategoryId);
                    }}
                  />
                ))}
              </View>
            )}
          </View>

          <View style={{ gap: space.xs }}>
            <CategoryPicker
              categories={conn.categories}
              value={categoryId}
              onChange={setCategoryId}
              usage={usage}
            />
            {budgetHint && (
              <T
                size={12}
                color={
                  budget!.status === "over"
                    ? "destructive"
                    : budget!.status === "near"
                      ? "warning"
                      : "textMuted"
                }
              >
                {budgetHint}
              </T>
            )}
          </View>

          <View style={{ gap: space.sm }}>
            <T size={12} color="textMuted">
              Payment
            </T>
            <View
              accessibilityRole="radiogroup"
              style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}
            >
              {PAYMENT_METHODS.map((m) => (
                <Chip
                  key={m}
                  label={m}
                  selected={payment === m}
                  onPress={() => setPayment(m)}
                />
              ))}
            </View>
          </View>

          <DateField value={date} onChange={setDate} />
          {/* Photos can't be added to an already queued expense (the photo would need its own upload). */}
          {!queuedBody && <PhotoField uri={photo} onChange={setPhoto} />}
          <Field
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={500}
          />


        </ScrollView>
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.md, backgroundColor: c.surface }}>
          <GradientButton
            title={
              editing
                ? "Save changes"
                : project
                  ? "Add to project"
                  : conn.phase === "online"
                    ? "Send for approval"
                    : "Save and send later"
            }
            icon={editing ? "check" : project ? "folder-plus" : "send"}
            colors={gradients(c).expense}
            loading={saving}
            onPress={() => void submit()}
          />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
