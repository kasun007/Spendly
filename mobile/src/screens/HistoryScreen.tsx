import { useCallback, useMemo, useState } from "react";
import { FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, Card, EmptyState, Row, StageBadge, T } from "../components/ui";
import { formatDate, formatMoney, timeAgo } from "../lib/core";
import { useConnection } from "../lib/connection";
import { space, useColors } from "../lib/theme";
import type { TabScreen } from "../navigation";

type Entry =
  | { kind: "receipt"; id: string; at: string; title: string; amount: number | null; currency: string; stage: Parameters<typeof StageBadge>[0]["stage"]; number: string | null }
  | { kind: "quick"; id: string; at: string; title: string; amount: number; currency: string; status: string; number: string | null; date: string };

/** Screen 9: everything this phone has sent, with its current status on the desktop. */
export function HistoryScreen({ navigation }: TabScreen<"History">) {
  const c = useColors();
  const conn = useConnection();
  const [refreshing, setRefreshing] = useState(false);

  const entries = useMemo<Entry[]>(() => {
    const receipts: Entry[] = Object.values(conn.receipts).map((r) => ({
      kind: "receipt",
      id: r.id,
      at: r.receivedAt,
      title: r.extracted?.vendor ?? r.note ?? r.fileName,
      amount: r.extracted?.totalMinor ?? null,
      currency: r.extracted?.currency ?? "LKR",
      stage: r.stage,
      number: r.expenseNumber,
    }));
    const quick: Entry[] = Object.values(conn.quick).map((q) => ({
      kind: "quick",
      id: q.id,
      at: q.createdAt,
      title: q.vendor,
      amount: q.amountMinor,
      currency: q.currency,
      status: q.status,
      number: q.expenseNumber,
      date: q.date,
    }));
    return [...receipts, ...quick].sort((a, b) => b.at.localeCompare(a.at));
  }, [conn.receipts, conn.quick]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await conn.refresh();
    setRefreshing(false);
  }, [conn]);

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <FlatList
        data={entries}
        keyExtractor={(e) => `${e.kind}:${e.id}`}
        contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} />}
        ListHeaderComponent={
          conn.phase !== "online" ? (
            <T size={12} color="textMuted" style={{ marginBottom: space.sm }}>
              Showing the last known status. Pull to refresh when your desktop is reachable.
            </T>
          ) : undefined
        }
        ListEmptyComponent={
          <EmptyState icon="clock" title="No history yet" body="Receipts and quick expenses you send to your desktop show up here with their status." />
        }
        renderItem={({ item }) => (
          <Card
            onPress={item.kind === "receipt" ? () => navigation.navigate("ProcessingStatus", { receiptId: item.id }) : undefined}
            accessibilityLabel={item.title}
          >
            <Row style={{ justifyContent: "space-between" }}>
              <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
                {item.title}
              </T>
              <T weight="600">{item.amount != null ? formatMoney(item.amount, item.currency) : "—"}</T>
            </Row>
            <Row style={{ justifyContent: "space-between" }}>
              <Row>
                {item.kind === "receipt" ? (
                  <StageBadge stage={item.stage} />
                ) : (
                  <Badge
                    label={item.status === "accepted" ? "Saved" : item.status === "discarded" ? "Discarded" : "Draft on desktop"}
                    tone={item.status === "accepted" ? "success" : item.status === "discarded" ? "danger" : "warning"}
                  />
                )}
                <T size={12} color="textMuted">
                  {item.kind === "quick" ? `Quick · ${formatDate(item.date)}` : "Receipt"}
                </T>
              </Row>
              <T size={12} color="textMuted">
                {item.number ?? timeAgo(item.at)}
              </T>
            </Row>
          </Card>
        )}
        ItemSeparatorComponent={() => <View style={{ height: 0 }} />}
      />
    </SafeAreaView>
  );
}
