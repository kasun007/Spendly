import { Feather } from "@expo/vector-icons";
import { Pressable, View } from "react-native";
import { Card, ConnectionPill, EmptyState, IconBubble, Notice, ProgressBar, Row, Screen, StageBadge, T, type IconName } from "../components/ui";
import { formatMoney, timeAgo } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { useSummary } from "../lib/summary";
import { accentSoft, radius, space, useColors, type Accent } from "../lib/theme";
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
    .filter((r) => !r.attachedTo)
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, 5);

  return (
    <Screen>
      <View style={{ gap: 4 }}>
        <T size={24} weight="700">
          {greeting()}
        </T>
        <ConnectionPill phase={conn.phase} name={conn.connection?.desktopName} onPress={() => navigation.navigate("Connection")} />
      </View>

      {conn.phase === "offline" && (
        <Notice tone="warning">Your desktop isn’t reachable. Keep capturing; receipts are saved here and sent automatically when it’s back.</Notice>
      )}

      <MonthCard onPress={() => navigation.navigate("Tabs", { screen: "Spending" })} />

      {/* The ways to record something, each with its own colour so they're quick to tell apart. */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        <ActionTile icon="camera" accent="blue" label="Scan receipt" hint="Your desktop reads it" onPress={() => navigation.navigate("Camera")} />
        <ActionTile icon="edit-3" accent="orange" label="Add expense" hint="No receipt? Type it" onPress={() => navigation.navigate("QuickExpense")} />
        <ActionTile icon="trending-up" accent="green" label="Add income" hint="Payments you received" onPress={() => navigation.navigate("AddIncome")} />
        <ActionTile icon="folder" accent="violet" label="Projects" hint="Group a trip or job" onPress={() => navigation.navigate("Tabs", { screen: "Projects" })} />
      </View>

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
          RECENT RECEIPTS
        </T>
        {recent.length === 0 ? (
          <Card>
            <EmptyState icon="inbox" accent="blue" title="Nothing sent yet" body="Receipts you send appear here with their status on the desktop." />
          </Card>
        ) : (
          recent.map((r) => (
            <Card key={r.id} onPress={() => navigation.navigate("ProcessingStatus", { receiptId: r.id })} accessibilityLabel={`Receipt ${r.fileName}`}>
              <Row style={{ gap: space.md }}>
                <IconBubble icon="file-text" accent="blue" />
                <View style={{ flex: 1, gap: 6 }}>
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
                </View>
              </Row>
            </Card>
          ))
        )}
      </View>
    </Screen>
  );
}

/** This month's spending at a glance, on a brand-coloured card; opens the Spending tab. */
function MonthCard({ onPress }: { onPress: () => void }) {
  const c = useColors();
  const { summary } = useSummary();
  if (!summary || summary.expenseCount === 0) return null;
  const fg = c.brandText;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Spent this month: ${formatMoney(summary.month.totalMinor, summary.currency)}. Open spending.`}
      onPress={onPress}
      style={({ pressed }) => ({ backgroundColor: c.brand, borderRadius: radius.lg + 4, padding: space.xl, gap: space.md, opacity: pressed ? 0.9 : 1 })}
    >
      <Row style={{ justifyContent: "space-between" }}>
        <T size={13} weight="500" style={{ color: fg, opacity: 0.85 }}>
          Spent this month
        </T>
        <Feather name="arrow-up-right" size={18} color={fg} />
      </Row>
      <T size={32} weight="700" style={{ color: fg }}>
        {formatMoney(summary.month.totalMinor, summary.currency)}
      </T>
      <Row style={{ gap: space.sm }}>
        <HeroStat label="Today" value={formatMoney(summary.today.totalMinor, summary.currency)} />
        <HeroStat label="This week" value={formatMoney(summary.week.totalMinor, summary.currency)} />
      </Row>
    </Pressable>
  );
}

function HeroStat({ label, value }: { label: string; value: string }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: "rgba(255,255,255,0.16)", borderRadius: radius.md, paddingVertical: space.sm, paddingHorizontal: space.md, gap: 2 }}>
      <T size={12} style={{ color: c.brandText, opacity: 0.85 }}>
        {label}
      </T>
      <T size={15} weight="600" style={{ color: c.brandText }}>
        {value}
      </T>
    </View>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** A tappable tile for a main action, tinted in its own colour. */
function ActionTile({ icon, accent, label, hint, onPress }: { icon: IconName; accent: Accent; label: string; hint: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      onPress={onPress}
      style={({ pressed }) => ({
        width: "48.8%",
        flexGrow: 1,
        minHeight: 112,
        backgroundColor: accentSoft(c, accent),
        borderRadius: radius.lg,
        padding: space.lg,
        gap: space.sm,
        justifyContent: "space-between",
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: c[accent], alignItems: "center", justifyContent: "center" }}>
        <Feather name={icon} size={20} color="#FFFFFF" />
      </View>
      <View style={{ gap: 2 }}>
        <T size={16} weight="600">
          {label}
        </T>
        <T size={12} color="textMuted">
          {hint}
        </T>
      </View>
    </Pressable>
  );
}
