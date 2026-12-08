import { Feather } from "@expo/vector-icons";
import { Pressable, View } from "react-native";
import { Card, ConnectionPill, EmptyState, Notice, ProgressBar, Row, Screen, StageBadge, T } from "../components/ui";
import { formatMoney, timeAgo } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { useSummary } from "../lib/summary";
import { radius, space, useColors } from "../lib/theme";
import type { TabScreen } from "../navigation";

/** Screen 3: capture actions, queue summary and recent uploads. */
export function HomeScreen({ navigation }: TabScreen<"Home">) {
  const c = useColors();
  const conn = useConnection();
  const { items, progress } = useQueue();
  const pending = items.filter((i) => i.state === "pending_sync").length;
  const uploading = items.find((i) => i.state === "uploading");
  const failed = items.filter((i) => i.state === "failed").length;
  const recent = Object.values(conn.receipts)
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, 5);

  return (
    <Screen>
      <ConnectionPill phase={conn.phase} name={conn.connection?.desktopName} onPress={() => navigation.navigate("Connection")} />

      {conn.phase === "offline" && (
        <Notice tone="warning">Your desktop isn’t reachable. Keep capturing; receipts are saved here and sent automatically when it’s back.</Notice>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Scan a receipt"
        onPress={() => navigation.navigate("Camera")}
        style={({ pressed }) => ({
          backgroundColor: c.brand,
          borderRadius: radius.lg,
          padding: space.xl,
          gap: space.sm,
          opacity: pressed ? 0.85 : 1,
        })}
      >
        <Feather name="camera" size={28} color={c.brandText} />
        <T size={22} weight="600" style={{ color: c.brandText }}>
          Scan receipt
        </T>
        <T size={14} style={{ color: c.brandText, opacity: 0.85 }}>
          Photograph a bill or receipt. Your desktop reads it for you.
        </T>
      </Pressable>

      <MonthCard onPress={() => navigation.navigate("Tabs", { screen: "Spending" })} />

      <Card onPress={() => navigation.navigate("QuickExpense")} accessibilityLabel="Add an expense">
        <Row>
          <Feather name="plus-circle" size={20} color={c.text} />
          <View style={{ flex: 1 }}>
            <T weight="600">Add expense</T>
            <T size={13} color="textMuted">
              No receipt? Type it in. It’s sent to your desktop for approval, even if you’re offline now.
            </T>
          </View>
          <Feather name="chevron-right" size={18} color={c.textMuted} />
        </Row>
      </Card>

      {(pending > 0 || uploading || failed > 0) && (
        <Card onPress={() => navigation.navigate("Queue")} accessibilityLabel="Open upload queue">
          <Row style={{ justifyContent: "space-between" }}>
            <T weight="600">Upload queue</T>
            <Feather name="chevron-right" size={18} color={c.textMuted} />
          </Row>
          {uploading && <ProgressBar value={progress[uploading.uploadId] ?? 0.02} />}
          <T size={13} color="textMuted">
            {[uploading && "1 uploading", pending && `${pending} pending sync`, failed && `${failed} failed`].filter(Boolean).join(" · ")}
          </T>
        </Card>
      )}

      <View style={{ gap: space.sm }}>
        <T size={13} weight="600" color="textMuted">
          RECENT UPLOADS
        </T>
        {recent.length === 0 ? (
          <Card>
            <EmptyState icon="inbox" title="Nothing sent yet" body="Receipts you send appear here with their status on the desktop." />
          </Card>
        ) : (
          recent.map((r) => (
            <Card key={r.id} onPress={() => navigation.navigate("ProcessingStatus", { receiptId: r.id })} accessibilityLabel={`Receipt ${r.fileName}`}>
              <Row style={{ justifyContent: "space-between" }}>
                <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
                  {r.extracted?.vendor ?? r.note ?? "Receipt"}
                </T>
                <T weight="600">{r.extracted?.totalMinor != null ? formatMoney(r.extracted.totalMinor, r.extracted.currency) : ""}</T>
              </Row>
              <Row style={{ justifyContent: "space-between" }}>
                <StageBadge stage={r.stage} />
                <T size={12} color="textMuted">
                  {r.expenseNumber ?? timeAgo(r.receivedAt)}
                </T>
              </Row>
            </Card>
          ))
        )}
      </View>
    </Screen>
  );
}

/** This month's spending at a glance; opens the Spending tab. */
function MonthCard({ onPress }: { onPress: () => void }) {
  const c = useColors();
  const { summary } = useSummary();
  if (!summary || summary.expenseCount === 0) return null;
  return (
    <Card onPress={onPress} accessibilityLabel={`Spent this month: ${formatMoney(summary.month.totalMinor, summary.currency)}. Open spending.`}>
      <Row style={{ justifyContent: "space-between" }}>
        <View style={{ gap: 2 }}>
          <T size={13} color="textMuted">
            Spent this month
          </T>
          <T size={20} weight="600">
            {formatMoney(summary.month.totalMinor, summary.currency)}
          </T>
          <T size={12} color="textMuted">
            {`Today ${formatMoney(summary.today.totalMinor, summary.currency)} · this week ${formatMoney(summary.week.totalMinor, summary.currency)}`}
          </T>
        </View>
        <Feather name="bar-chart-2" size={20} color={c.textMuted} />
      </Row>
    </Card>
  );
}
