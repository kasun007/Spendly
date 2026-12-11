import { Feather } from "@expo/vector-icons";
import { useCallback, useMemo, useState } from "react";
import { RefreshControl, SectionList, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Card, Chip, EmptyState, IconBubble, Row, StageBadge, T } from "../components/ui";
import { formatDate, formatMoney, isEditable, payeeLabel, todayIso } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

type Filter = "all" | "receipt" | "expense" | "income";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "expense", label: "Expenses" },
  { key: "receipt", label: "Receipts" },
  { key: "income", label: "Income" },
];

/** How a typed-in item's status reads on the phone, from "not sent yet" to "approved". */
const STATUS: Record<string, { label: string; tone: "success" | "danger" | "warning" | "neutral" }> = {
  unsent: { label: "Waiting to send", tone: "neutral" },
  sending: { label: "Sending…", tone: "neutral" },
  failed: { label: "Not sent, tap to fix", tone: "danger" },
  draft: { label: "Waiting for approval", tone: "warning" },
  accepted: { label: "Approved", tone: "success" },
  discarded: { label: "Discarded on desktop", tone: "danger" },
  removed: { label: "Removed on desktop", tone: "danger" },
};

type Entry =
  | { kind: "receipt"; key: string; id: string; at: string; title: string; amount: number | null; currency: string; stage: Parameters<typeof StageBadge>[0]["stage"]; number: string | null; removed?: boolean }
  | { kind: "expense" | "income"; key: string; id: string; at: string; title: string; amount: number; currency: string; status: string; number: string | null; day: string; editId: string | null; project: boolean; photo: boolean; edited?: boolean };

/** Screen 9: everything this phone has sent, grouped by day, with its status on the desktop. */
export function HistoryScreen({ navigation }: RootScreen<"PhoneHistory">) {
  const c = useColors();
  const conn = useConnection();
  const { items: queued } = useQueue();
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [];
    // The desktop's current version of things this phone sent (edited or deleted there).
    const linked = new Map((conn.desktop?.linked ?? []).map((l) => [`${l.kind}:${l.sourceId}`, l]));
    const numbers = conn.desktop ? new Set(conn.desktop.numbers) : null;
    const removed = (status: string, number: string | null) => status === "accepted" && !!number && !!numbers && !numbers.has(number);
    for (const r of Object.values(conn.receipts)) {
      if (r.attachedTo) continue; // shown with its expense
      const l = linked.get(`receipt:${r.id}`);
      out.push({
        kind: "receipt",
        key: `r:${r.id}`,
        id: r.id,
        at: r.receivedAt,
        title: l?.title ?? r.extracted?.vendor ?? r.note ?? r.fileName,
        amount: l?.amountMinor ?? r.extracted?.totalMinor ?? null,
        currency: l?.currency ?? r.extracted?.currency ?? "LKR",
        stage: r.stage,
        number: l?.number ?? r.expenseNumber,
        removed: r.stage === "approved" && removed("accepted", r.expenseNumber),
      });
    }
    for (const q of Object.values(conn.quick)) {
      const l = linked.get(`quick:${q.id}`);
      out.push({
        kind: "expense",
        key: `q:${q.id}`,
        id: q.id,
        at: q.createdAt,
        title: l?.title ?? payeeLabel(q.vendor, q.note, conn.allCategories.find((x) => x.id === q.categoryId)?.name),
        amount: l?.amountMinor ?? q.amountMinor,
        currency: l?.currency ?? q.currency,
        status: removed(q.status, q.expenseNumber) ? "removed" : q.status,
        number: l?.number ?? q.expenseNumber,
        day: l?.date ?? q.date,
        editId: null,
        project: !!q.projectId,
        photo: !!q.photoId,
        edited: !!l && (l.amountMinor !== q.amountMinor || l.title !== q.vendor || l.date !== q.date),
      });
    }
    for (const i of Object.values(conn.income)) {
      const l = linked.get(`income:${i.id}`);
      out.push({
        kind: "income",
        key: `i:${i.id}`,
        id: i.id,
        at: i.createdAt,
        title: l?.title ?? i.source,
        amount: l?.amountMinor ?? i.amountMinor,
        currency: l?.currency ?? i.currency,
        status: i.status,
        number: null,
        day: l?.date ?? i.date,
        editId: null,
        project: false,
        photo: false,
        edited: !!l && (l.amountMinor !== i.amountMinor || l.title !== i.source || l.date !== i.date),
      });
    }
    // Not on the desktop yet (e.g. added offline).
    for (const i of queued) {
      if (i.state === "acknowledged" || (i.kind !== "quick" && i.kind !== "income")) continue;
      const status = i.state === "uploading" ? "sending" : i.state === "failed" ? "failed" : "unsent";
      const editId = isEditable(i) ? i.uploadId : null;
      if (i.kind === "quick")
        out.push({ kind: "expense", key: `u:${i.uploadId}`, id: i.uploadId, at: i.capturedAt, title: payeeLabel(i.body.vendor, i.body.note, conn.allCategories.find((x) => x.id === i.body.categoryId)?.name), amount: i.body.amountMinor, currency: i.body.currency, status, number: null, day: i.body.date, editId, project: !!i.body.projectId, photo: false });
      else
        out.push({ kind: "income", key: `u:${i.uploadId}`, id: i.uploadId, at: i.capturedAt, title: i.body.source, amount: i.body.amountMinor, currency: i.body.currency, status, number: null, day: i.body.date, editId, project: false, photo: false });
    }
    return out.filter((e) => filter === "all" || e.kind === filter).sort((a, b) => b.at.localeCompare(a.at));
  }, [conn.receipts, conn.quick, conn.income, conn.desktop, queued, filter]);

  // Group by the day it was recorded on this phone.
  const sections = useMemo(() => {
    const today = todayIso();
    const yesterday = todayIso(new Date(Date.now() - 86_400_000));
    const groups = new Map<string, Entry[]>();
    for (const e of entries) {
      const d = todayIso(new Date(e.at));
      groups.set(d, [...(groups.get(d) ?? []), e]);
    }
    return [...groups.entries()].map(([d, data]) => ({ title: d === today ? "Today" : d === yesterday ? "Yesterday" : formatDate(d), data }));
  }, [entries]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await conn.refresh();
    setRefreshing(false);
  }, [conn]);

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <SectionList
        sections={sections}
        keyExtractor={(e) => e.key}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
        ListHeaderComponent={
          <View style={{ gap: space.sm, marginBottom: space.sm }}>
            <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {FILTERS.map((f) => (
                <Chip key={f.key} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />
              ))}
            </View>
            {conn.phase !== "online" && (
              <T size={12} color="textMuted">
                Showing the last known status. Pull to refresh when your desktop is reachable.
              </T>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <T size={13} weight="600" color="textMuted" style={{ marginTop: space.md }}>
            {section.title.toUpperCase()}
          </T>
        )}
        ListEmptyComponent={
          <EmptyState icon="clock" accent="violet" title={filter === "all" ? "No history yet" : "Nothing here yet"} body="Receipts, expenses and income you send to your desktop show up here with their status." />
        }
        renderItem={({ item }) => (
          <Card
            onPress={
              item.kind === "receipt"
                ? () => navigation.navigate("ProcessingStatus", { receiptId: item.id })
                : item.editId
                  ? () => (item.kind === "income" ? navigation.navigate("AddIncome", { editId: item.editId! }) : navigation.navigate("QuickExpense", { editId: item.editId! }))
                  : undefined
            }
            accessibilityLabel={`${item.title}${item.amount != null ? `, ${formatMoney(item.amount, item.currency)}` : ""}`}
          >
            <Row style={{ gap: space.md, alignItems: "flex-start" }}>
              <IconBubble
                icon={item.kind === "receipt" ? "file-text" : item.kind === "income" ? "trending-up" : item.project ? "folder" : "edit-3"}
                accent={item.kind === "receipt" ? "blue" : item.kind === "income" ? "green" : item.project ? "violet" : "orange"}
              />
              <View style={{ flex: 1, gap: space.sm }}>
            <Row style={{ justifyContent: "space-between" }}>
              <Row style={{ flex: 1 }}>
                <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
                  {item.title}
                </T>
                {item.kind !== "receipt" && item.photo && <Feather name="image" size={14} color={c.textMuted} accessibilityLabel="with photo" />}
              </Row>
              <T weight="600" color={item.kind === "income" ? "success" : "text"}>
                {item.amount != null ? `${item.kind === "income" ? "+" : ""}${formatMoney(item.amount, item.currency)}` : "—"}
              </T>
            </Row>
            <Row style={{ justifyContent: "space-between" }}>
              <Row>
                {item.kind === "receipt" ? (
                  item.removed ? <Badge label="Removed on desktop" tone="danger" /> : <StageBadge stage={item.stage} />
                ) : (
                  <Badge label={STATUS[item.status]?.label ?? "Waiting for approval"} tone={STATUS[item.status]?.tone ?? "warning"} />
                )}
                {item.kind !== "receipt" && item.edited && (
                  <T size={11} color="textMuted">
                    edited on desktop
                  </T>
                )}
              </Row>
              <T size={12} color="textMuted">
                {item.number ?? (item.kind === "receipt" ? "Receipt" : `${item.kind === "income" ? "Income" : "Expense"} · ${formatDate(item.day)}`)}
              </T>
            </Row>
              </View>
            </Row>
          </Card>
        )}
      />
    </SafeAreaView>
  );
}
