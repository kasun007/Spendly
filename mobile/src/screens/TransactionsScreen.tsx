import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Alert, RefreshControl, SectionList, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BottomSheet, CategoryIcon, DetailRow, GradientButton, GradientFab, PressScale, TransactionRow } from "../components/premium";
import { Badge, Button, Chip, T } from "../components/ui";
import { compactMoney, formatDate, formatMoney } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { elevation, gradients, radius, space, useColors } from "../lib/theme";
import { dayHeading, TX_STATUS, useTransactions, type Tx } from "../lib/transactions";
import type { TabScreen } from "../navigation";

type Filter = "all" | "expense" | "income" | "pending";

/** All transactions: search, filter, grouped by day, with details and actions in a sheet. */
export function TransactionsScreen({ navigation }: TabScreen<"Transactions">) {
  const c = useColors();
  const conn = useConnection();
  const { discard } = useQueue();
  const { list, categoryOf } = useTransactions();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState<Tx | null>(null);
  const [adding, setAdding] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return list.filter((t) => {
      if (filter === "expense" && t.kind !== "expense") return false;
      if (filter === "income" && t.kind !== "income") return false;
      if (filter === "pending" && t.status === "saved") return false;
      if (!q) return true;
      const cat = categoryOf(t.categoryId)?.name ?? "";
      return [t.title, cat, t.number ?? "", t.projectName ?? "", String((t.amountMinor ?? 0) / 100)].some((s) => s.toLowerCase().includes(q));
    });
  }, [list, filter, query, categoryOf]);

  const sections = useMemo(() => {
    const m = new Map<string, Tx[]>();
    for (const t of filtered) m.set(t.date, [...(m.get(t.date) ?? []), t]);
    return [...m.entries()].map(([date, data]) => ({
      title: dayHeading(date),
      date,
      out: data.filter((t) => t.kind === "expense").reduce((s, t) => s + (t.amountMinor ?? 0), 0),
      in: data.filter((t) => t.kind === "income").reduce((s, t) => s + (t.amountMinor ?? 0), 0),
      data,
    }));
  }, [filtered]);

  const totals = useMemo(
    () => ({
      out: filtered.filter((t) => t.kind === "expense").reduce((s, t) => s + (t.amountMinor ?? 0), 0),
      in: filtered.filter((t) => t.kind === "income").reduce((s, t) => s + (t.amountMinor ?? 0), 0),
      pending: list.filter((t) => t.status !== "saved").length,
    }),
    [filtered, list],
  );

  const refresh = async () => {
    setRefreshing(true);
    await conn.refresh();
    setRefreshing(false);
  };

  const edit = (t: Tx) => {
    if (t.source.type !== "queue") return;
    setOpen(null);
    if (t.kind === "income") navigation.navigate("AddIncome", { editId: t.source.uploadId });
    else navigation.navigate("QuickExpense", { editId: t.source.uploadId });
  };
  const remove = (t: Tx) => {
    if (t.source.type !== "queue") return;
    const id = t.source.uploadId;
    Alert.alert("Delete this?", `${t.title} hasn't been sent to your desktop yet. Deleting removes it from this phone.`, [
      { text: "Keep", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          discard(id);
          setOpen(null);
        },
      },
    ]);
  };

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <SectionList
        sections={sections}
        keyExtractor={(t) => t.key}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: 110, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={c.brand} />}
        ListHeaderComponent={
          <View style={{ gap: space.md, paddingTop: space.sm, paddingBottom: space.sm }}>
            {/* Search */}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.card, borderRadius: 999, paddingHorizontal: space.lg, minHeight: 50, ...elevation(c, 1) }}>
              <Feather name="search" size={18} color={c.textMuted} />
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder="Search by name, category or number"
                placeholderTextColor={c.textMuted}
                accessibilityLabel="Search transactions"
                returnKeyType="search"
                style={{ flex: 1, color: c.text, fontSize: 15, paddingVertical: 12 }}
              />
              {query.length > 0 && (
                <Feather name="x-circle" size={18} color={c.textMuted} onPress={() => setQuery("")} accessibilityLabel="Clear search" />
              )}
            </View>
            {/* Filters */}
            <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {(
                [
                  ["all", "All"],
                  ["expense", "Expenses"],
                  ["income", "Income"],
                  ["pending", `Pending${totals.pending ? ` · ${totals.pending}` : ""}`],
                ] as const
              ).map(([k, label]) => (
                <Chip key={k} label={label} selected={filter === k} onPress={() => setFilter(k)} />
              ))}
            </View>
            {/* Totals for what's shown */}
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <TotalPill label="Money in" value={totals.in} icon="arrow-down-left" color={c.green} soft={c.greenSoft} />
              <TotalPill label="Money out" value={totals.out} icon="arrow-up-right" color={c.coral} soft={c.coralSoft} />
            </View>
            <PressScale onPress={() => navigation.navigate("PhoneHistory")} accessibilityLabel="Everything sent from this phone" style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
              <Feather name="smartphone" size={15} color={c.brand} />
              <T size={13} weight="600" color="brand" style={{ flex: 1 }}>
                Everything sent from this phone, with its status
              </T>
              <Feather name="chevron-right" size={16} color={c.brand} />
            </PressScale>
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: space.lg, marginBottom: space.xs }}>
            <T size={13} weight="700" color="textMuted">
              {section.title}
            </T>
            <T size={12} color="textMuted">
              {[section.in ? `+${formatMoney(section.in)}` : null, section.out ? `−${formatMoney(section.out)}` : null].filter(Boolean).join("  ")}
            </T>
          </View>
        )}
        renderItem={({ item: t, index, section }) => {
          const cat = categoryOf(t.categoryId);
          return (
            <View
              style={{
                backgroundColor: c.card,
                paddingHorizontal: space.md,
                borderTopLeftRadius: index === 0 ? radius.lg : 0,
                borderTopRightRadius: index === 0 ? radius.lg : 0,
                borderBottomLeftRadius: index === section.data.length - 1 ? radius.lg : 0,
                borderBottomRightRadius: index === section.data.length - 1 ? radius.lg : 0,
                borderBottomWidth: index === section.data.length - 1 ? 0 : 1,
                borderBottomColor: c.muted,
              }}
            >
              <TransactionRow
                title={t.title}
                subtitle={[cat?.name ?? (t.receipt ? "Receipt" : t.kind === "income" ? "Income" : "Expense"), t.projectName, t.number].filter(Boolean).join(" · ")}
                amountMinor={t.amountMinor}
                currency={t.currency}
                kind={t.kind}
                categoryName={cat?.name}
                categoryColor={cat?.color}
                icon={t.receipt ? "file-text" : !cat && t.kind === "income" ? "trending-up" : undefined}
                accent={t.receipt ? "blue" : "green"}
                badge={t.status !== "saved" ? <Badge label={TX_STATUS[t.status].label} tone={TX_STATUS[t.status].tone} /> : undefined}
                onPress={() => setOpen(t)}
              />
            </View>
          );
        }}
        ListEmptyComponent={
          <View style={{ alignItems: "center", paddingVertical: 48, gap: space.md }}>
            <View style={{ width: 80, height: 80, borderRadius: 28, backgroundColor: c.violetSoft, alignItems: "center", justifyContent: "center" }}>
              <Feather name={query ? "search" : "list"} size={34} color={c.violet} />
            </View>
            <T size={17} weight="700">
              {query ? "No matches" : filter === "pending" ? "Nothing pending" : "No transactions yet"}
            </T>
            <T size={14} color="textMuted" style={{ textAlign: "center", paddingHorizontal: space.xl }}>
              {query
                ? "Try another name, category or amount."
                : conn.desktop
                  ? "Expenses and income saved on your desktop, and what you add here, show up in this list."
                  : "Connect to your desktop to see what's saved there. What you add here shows up straight away."}
            </T>
          </View>
        }
      />

      <GradientFab label="Add a transaction" onPress={() => setAdding(true)} />

      {/* Choose what to add */}
      <BottomSheet visible={adding} onClose={() => setAdding(false)} title="Add a transaction">
        <View style={{ gap: space.sm }}>
          <AddOption icon="minus" title="Expense" body="Something you paid for" colors={gradients(c).expense} onPress={() => { setAdding(false); navigation.navigate("QuickExpense"); }} />
          <AddOption icon="plus" title="Income" body="Money you received" colors={gradients(c).income} onPress={() => { setAdding(false); navigation.navigate("AddIncome"); }} />
          <AddOption icon="camera" title="Scan a receipt" body="Your desktop reads the details" colors={[c.blue, c.teal]} onPress={() => { setAdding(false); navigation.navigate("Camera"); }} />
        </View>
      </BottomSheet>

      {/* Details */}
      <BottomSheet visible={!!open} onClose={() => setOpen(null)}>
        {open && <Details t={open} onEdit={() => edit(open)} onDelete={() => remove(open)} onReceipt={() => {
          const s = open.source;
          setOpen(null);
          if (s.type === "receipt") navigation.navigate("ProcessingStatus", s.receiptId ? { receiptId: s.receiptId } : { uploadId: s.uploadId });
        }} onQueue={() => { setOpen(null); navigation.navigate("Queue"); }} />}
      </BottomSheet>
    </SafeAreaView>
  );
}

function TotalPill({ label, value, icon, color, soft }: { label: string; value: number; icon: "arrow-down-left" | "arrow-up-right"; color: string; soft: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.card, borderRadius: radius.lg, padding: space.md, ...elevation(c, 1) }}>
      <View style={{ width: 34, height: 34, borderRadius: 12, backgroundColor: soft, alignItems: "center", justifyContent: "center" }}>
        <Feather name={icon} size={17} color={color} />
      </View>
      <View style={{ flex: 1 }}>
        <T size={11} color="textMuted">
          {label}
        </T>
        <T size={15} weight="700" numberOfLines={1}>
          {`LKR ${compactMoney(value)}`}
        </T>
      </View>
    </View>
  );
}

function AddOption({ icon, title, body, colors, onPress }: { icon: "minus" | "plus" | "camera"; title: string; body: string; colors: string[]; onPress: () => void }) {
  const c = useColors();
  return (
    <PressScale onPress={onPress} accessibilityLabel={title} style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.lg, backgroundColor: c.surface }}>
      <View style={{ width: 48, height: 48, borderRadius: 16, overflow: "hidden" }}>
        <View style={{ flex: 1, backgroundColor: colors[0], alignItems: "center", justifyContent: "center" }}>
          <Feather name={icon} size={22} color="#FFFFFF" />
        </View>
      </View>
      <View style={{ flex: 1 }}>
        <T weight="700">{title}</T>
        <T size={13} color="textMuted">
          {body}
        </T>
      </View>
      <Feather name="chevron-right" size={20} color={c.textMuted} />
    </PressScale>
  );
}

/** What's in the details sheet, and which actions apply to this transaction. */
function Details({ t, onEdit, onDelete, onReceipt, onQueue }: { t: Tx; onEdit: () => void; onDelete: () => void; onReceipt: () => void; onQueue: () => void }) {
  const c = useColors();
  const { categoryOf } = useTransactions();
  const cat = categoryOf(t.categoryId);
  const s = TX_STATUS[t.status];
  const editable = t.source.type === "queue" && t.source.editable;
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: "center", gap: space.sm }}>
        <CategoryIcon name={cat?.name ?? (t.kind === "income" ? "income" : undefined)} color={cat?.color ?? (t.kind === "income" ? c.green : c.blue)} size={60} />
        <T size={16} weight="600" style={{ textAlign: "center" }}>
          {t.title}
        </T>
        <T size={32} weight="700" color={t.kind === "income" ? "success" : "text"} style={{ fontVariant: [] }}>
          {t.amountMinor != null ? `${t.kind === "income" ? "+" : "−"}${formatMoney(t.amountMinor, t.currency)}` : "Amount not read yet"}
        </T>
        <View style={{ alignItems: "center" }}>
          <Badge label={s.label} tone={s.tone} />
        </View>
      </View>
      <View style={{ gap: 10, backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg }}>
        <DetailRow label="Type" value={t.receipt ? "Scanned receipt" : t.kind === "income" ? "Income" : "Expense"} />
        <DetailRow label="Date" value={formatDate(t.date)} />
        {cat && <DetailRow label="Category" value={cat.name} />}
        {t.projectName && <DetailRow label="Project" value={t.projectName} />}
        {t.number && <DetailRow label="Number" value={t.number} />}
      </View>
      {editable && (
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button title="Delete" kind="danger" icon="trash-2" onPress={onDelete} style={{ flex: 1 }} />
          <GradientButton title="Edit" icon="edit-2" onPress={onEdit} style={{ flex: 1 }} />
        </View>
      )}
      {t.source.type === "queue" && !editable && <Button title="Open upload queue" kind="outline" icon="upload-cloud" onPress={onQueue} />}
      {t.source.type === "receipt" && <GradientButton title="See receipt status" icon="file-text" onPress={onReceipt} />}
      {(t.source.type === "desktop" || t.source.type === "phone-draft") && (
        <T size={13} color="textMuted" style={{ textAlign: "center" }}>
          {t.source.type === "desktop" ? "Saved on your desktop. Change or delete it there; this phone updates automatically." : "Waiting for your approval in Spendly on the desktop. You can change it there before approving."}
        </T>
      )}
    </View>
  );
}
