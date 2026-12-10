import { useEffect, useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import type { PeriodTotal, SummaryPoint } from "../../../shared/src/mobile-api";
import { Card, EmptyState, Fab, IconBubble, Notice, Row, T } from "../components/ui";
import { categoryIcon } from "../lib/categoryIcon";
import {
  bucketLabel,
  changePct,
  compactMoney,
  formatDate,
  formatMoney,
  timeAgo,
} from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { useBudgets, useSummary } from "../lib/summary";
import { radius, space, useColors } from "../lib/theme";
import type { TabScreen } from "../navigation";

type Mode = "day" | "week" | "month";
const MODES: {
  key: Mode;
  label: string;
  period: string;
  previous: string;
  series: string;
}[] = [
  {
    key: "day",
    label: "Daily",
    period: "Today",
    previous: "yesterday",
    series: "Last 14 days",
  },
  {
    key: "week",
    label: "Weekly",
    period: "This week",
    previous: "the same days last week",
    series: "Last 8 weeks",
  },
  {
    key: "month",
    label: "Monthly",
    period: "This month",
    previous: "the same days last month",
    series: "Last 6 months",
  },
];

/** Daily, weekly and monthly spending from the desktop's saved expenses. */
export function SpendingScreen({ navigation }: TabScreen<"Spending">) {
  const c = useColors();
  const conn = useConnection();
  const { items } = useQueue();
  const { summary, loading, error, refresh } = useSummary();
  const budgets = useBudgets();
  const [mode, setMode] = useState<Mode>("month");
  const meta = MODES.find((m) => m.key === mode)!;

  const period: PeriodTotal | undefined = summary
    ? mode === "day"
      ? summary.today
      : mode === "week"
        ? summary.week
        : summary.month
    : undefined;
  const series: SummaryPoint[] = summary
    ? mode === "day"
      ? summary.days
      : mode === "week"
        ? summary.weeks
        : summary.months
    : [];
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => setSelected(null), [mode, summary]);

  // Sent from this phone but not approved yet: not in the figures above.
  const waiting = useMemo(() => {
    const drafts = Object.values(conn.quick).filter(
      (q) => q.status === "draft",
    );
    const unsent = items.filter(
      (i) => i.kind === "quick" && i.state !== "acknowledged",
    );
    const amount =
      drafts.reduce((s, q) => s + q.amountMinor, 0) +
      unsent.reduce(
        (s, i) => s + (i.kind === "quick" ? i.body.amountMinor : 0),
        0,
      );
    return { count: drafts.length + unsent.length, amount };
  }, [conn.quick, items]);

  const categoryName = (id: string) =>
    conn.allCategories.find((x) => x.id === id);

  return (
    <View style={{ flex: 1, backgroundColor: c.surface }}>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: space.lg, gap: space.lg }}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={() => void refresh()}
          />
        }
      >
        <View
          accessibilityRole="tablist"
          style={{
            flexDirection: "row",
            backgroundColor: c.muted,
            borderRadius: radius.md,
            padding: 3,
          }}
        >
          {MODES.map((m) => (
            <Pressable
              key={m.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === m.key }}
              onPress={() => setMode(m.key)}
              style={{
                flex: 1,
                paddingVertical: 8,
                borderRadius: radius.sm + 2,
                alignItems: "center",
                backgroundColor: mode === m.key ? c.card : "transparent",
              }}
            >
              <T
                weight={mode === m.key ? "600" : "400"}
                color={mode === m.key ? "text" : "textMuted"}
              >
                {m.label}
              </T>
            </Pressable>
          ))}
        </View>

        {!summary ? (
          conn.phase === "online" ? (
            <T
              color="textMuted"
              style={{ textAlign: "center", marginTop: space.xl }}
            >
              {error ?? "Loading…"}
            </T>
          ) : (
            <EmptyState
              icon="bar-chart-2"
              accent="amber"
              title="Connect to see your spending"
              body="Spending is worked out on your desktop. Connect to it once and the latest figures stay on this phone."
            />
          )
        ) : summary.expenseCount === 0 ? (
          <EmptyState
            icon="bar-chart-2"
            accent="green"
            title="Nothing approved yet"
            body="Expenses you add or approve on the desktop show up here by day, week and month."
          />
        ) : (
          <>
            <Card>
              <T size={13} color="textMuted">
                {meta.period}
                {period && period.from !== period.to
                  ? ` · ${formatDate(period.from)} – ${formatDate(period.to)}`
                  : ""}
              </T>
              <T size={30} weight="600" style={{ fontVariant: [] }}>
                {formatMoney(period?.totalMinor ?? 0, summary.currency)}
              </T>
              <T size={13} color="textMuted">
                {period ? comparison(period, meta.previous) : ""}
                {period
                  ? ` · ${period.count} expense${period.count === 1 ? "" : "s"}`
                  : ""}
              </T>
            </Card>

            <Card>
              <Row style={{ justifyContent: "space-between" }}>
                <T weight="600">{meta.series}</T>
                <T size={13} color="textMuted">
                  {selected !== null && series[selected]
                    ? `${bucketLabel(series[selected].start, mode)}: ${formatMoney(series[selected].totalMinor, summary.currency)}`
                    : `Average ${formatMoney(Math.round(series.reduce((s, p) => s + p.totalMinor, 0) / Math.max(1, series.length)), summary.currency)}`}
                </T>
              </Row>
              <Bars
                points={series}
                mode={mode}
                selected={selected}
                onSelect={setSelected}
                currency={summary.currency}
              />
            </Card>

            <Card>
              <T weight="600">Top categories · {meta.period.toLowerCase()}</T>
              {period && period.categories.length ? (
                period.categories.map((cat) => {
                  const info = categoryName(cat.categoryId);
                  const share = period.totalMinor
                    ? cat.totalMinor / period.totalMinor
                    : 0;
                  return (
                    <View key={cat.categoryId} style={{ gap: 6 }}>
                      <Row style={{ justifyContent: "space-between" }}>
                        <Row style={{ flex: 1, gap: space.md }}>
                          <IconBubble
                            icon={categoryIcon(info?.name)}
                            color={info?.color ?? c.textMuted}
                            size={32}
                          />
                          <T numberOfLines={1} style={{ flex: 1 }}>
                            {info?.name ?? "Other"}
                          </T>
                        </Row>
                        <T weight="600">
                          {formatMoney(cat.totalMinor, summary.currency)}
                        </T>
                      </Row>
                      <View
                        style={{
                          height: 6,
                          borderRadius: 3,
                          backgroundColor: c.muted,
                          overflow: "hidden",
                        }}
                      >
                        <View
                          style={{
                            height: 6,
                            width: `${Math.max(2, share * 100)}%`,
                            backgroundColor: info?.color ?? c.brand,
                            borderTopRightRadius: 3,
                            borderBottomRightRadius: 3,
                          }}
                        />
                      </View>
                      <T size={12} color="textMuted">
                        {Math.round(share * 100)}% of{" "}
                        {meta.period.toLowerCase()}
                      </T>
                    </View>
                  );
                })
              ) : (
                <T color="textMuted">
                  No spending {meta.period.toLowerCase()} yet.
                </T>
              )}
            </Card>
          </>
        )}

        {conn.desktop && conn.desktop.recent.length > 0 && <RecentOnDesktop />}

      {budgets.length > 0 && (
          <Card>
            <T weight="600">Budgets this month</T>
            {budgets.map((b) => {
              const pct = b.limitMinor ? b.spentMinor / b.limitMinor : 0;
              const tone =
                b.status === "over"
                  ? c.destructive
                  : b.status === "near"
                    ? c.warning
                    : c.brand;
              return (
                <View
                  key={b.categoryId ?? "overall"}
                  style={{ gap: 6 }}
                  accessible
                  accessibilityLabel={`${b.name}: ${formatMoney(b.spentMinor)} of ${formatMoney(b.limitMinor)}, ${b.status === "over" ? "over budget" : b.status === "near" ? "near the limit" : "on track"}`}
                >
                  <Row style={{ justifyContent: "space-between" }}>
                    <T numberOfLines={1} style={{ flex: 1 }}>
                      {b.name}
                    </T>
                    <T size={13} color="textMuted">
                      {formatMoney(b.spentMinor)} / {formatMoney(b.limitMinor)}
                    </T>
                  </Row>
                  <View
                    style={{
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: c.muted,
                      overflow: "hidden",
                    }}
                  >
                    <View
                      style={{
                        height: 6,
                        width: `${Math.max(2, Math.min(100, pct * 100))}%`,
                        backgroundColor: tone,
                      }}
                    />
                  </View>
                  <T
                    size={12}
                    color={
                      b.status === "over"
                        ? "destructive"
                        : b.status === "near"
                          ? "warning"
                          : "textMuted"
                    }
                  >
                    {b.status === "over"
                      ? `Over by ${formatMoney(b.spentMinor - b.limitMinor)}`
                      : `${formatMoney(b.limitMinor - b.spentMinor)} left${b.status === "near" ? " · near the limit" : ""}`}
                  </T>
                </View>
              );
            })}
          </Card>
        )}

        {waiting.count > 0 && (
          <Notice tone="info">
            {`${formatMoney(waiting.amount)} in ${waiting.count} expense${waiting.count === 1 ? "" : "s"} from this phone ${waiting.count === 1 ? "isn't" : "aren't"} counted yet: ${waiting.count === 1 ? "it's" : "they're"} waiting to be sent or approved on the desktop.`}
          </Notice>
        )}
        {summary && (
          <T size={12} color="textMuted" style={{ textAlign: "center" }}>
            {conn.phase === "online"
              ? `Updated ${timeAgo(summary.asOf)}. Pull down to refresh.`
              : `Offline · last updated ${timeAgo(summary.asOf)}`}
          </T>
        )}
      </ScrollView>
      <Fab
        label="Add expense"
        onPress={() => navigation.navigate("QuickExpense")}
      />
    </View>
  );
}

/** Axis text under a bar: the day number on alternate days (always the latest), "7 Dec", or "Dec". */
function axisLabel(
  start: string,
  mode: Mode,
  i: number,
  count: number,
): string {
  if (mode !== "day") return bucketLabel(start, mode);
  return (count - 1 - i) % 2 === 0 ? String(Number(start.slice(8, 10))) : "";
}

function comparison(p: PeriodTotal, previous: string): string {
  const pct = changePct(p.totalMinor, p.previousMinor);
  if (pct === null)
    return p.totalMinor ? `Nothing ${previous} to compare` : "No spending yet";
  if (Math.abs(pct) < 0.5) return `Same as ${previous}`;
  return `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct).toFixed(0)}% vs ${previous}`;
}

/** Columns for recent periods. The current (or tapped) one is highlighted; each bar is tappable. */
function Bars({
  points,
  mode,
  selected,
  onSelect,
  currency,
}: {
  points: SummaryPoint[];
  mode: Mode;
  selected: number | null;
  onSelect: (i: number | null) => void;
  currency: string;
}) {
  const c = useColors();
  const max = Math.max(1, ...points.map((p) => p.totalMinor));
  const active = selected ?? points.length - 1;
  const H = 120;
  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          height: H + 18,
          gap: mode === "day" ? 3 : 6,
        }}
      >
        {points.map((p, i) => {
          const h = p.totalMinor ? Math.max(3, (p.totalMinor / max) * H) : 2;
          const isActive = i === active;
          return (
            <Pressable
              key={p.start}
              accessibilityRole="button"
              accessibilityLabel={`${bucketLabel(p.start, mode)}: ${formatMoney(p.totalMinor, currency)}`}
              accessibilityState={{ selected: isActive }}
              onPress={() => onSelect(selected === i ? null : i)}
              hitSlop={4}
              style={{
                flex: 1,
                height: H + 18,
                justifyContent: "flex-end",
                alignItems: "center",
              }}
            >
              {isActive && p.totalMinor > 0 && (
                <T
                  size={10}
                  color="textMuted"
                  numberOfLines={1}
                  style={{ marginBottom: 2 }}
                >
                  {compactMoney(p.totalMinor)}
                </T>
              )}
              <View
                style={{
                  width: "100%",
                  maxWidth: 24,
                  height: h,
                  borderTopLeftRadius: 4,
                  borderTopRightRadius: 4,
                  backgroundColor: p.totalMinor
                    ? isActive
                      ? c.brand
                      : c.border
                    : c.muted,
                }}
              />
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", gap: mode === "day" ? 3 : 6 }}>
        {points.map((p, i) => (
          <T
            key={p.start}
            size={10}
            color={i === active ? "text" : "textMuted"}
            numberOfLines={1}
            style={{ flex: 1, textAlign: "center" }}
          >
            {axisLabel(p.start, mode, i, points.length)}
          </T>
        ))}
      </View>
    </View>
  );
}

/** The latest expenses saved on the desktop (from any source), kept in sync live. */
function RecentOnDesktop() {
  const c = useColors();
  const conn = useConnection();
  const [all, setAll] = useState(false);
  const list = conn.desktop?.recent ?? [];
  const shown = all ? list : list.slice(0, 8);
  return (
    <Card>
      <Row style={{ justifyContent: "space-between" }}>
        <T weight="600">Recent expenses</T>
        <T size={12} color="textMuted">
          On your desktop
        </T>
      </Row>
      {shown.map((e) => {
        const cat = conn.allCategories.find((x) => x.id === e.categoryId);
        return (
          <View key={e.id} accessible accessibilityLabel={`${e.vendorName}, ${formatMoney(e.amountMinor, e.currency)}, ${formatDate(e.date)}${e.status === "unpaid" ? ", unpaid" : ""}`} style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 2 }}>
            <IconBubble icon={categoryIcon(cat?.name)} color={cat?.color ?? c.textMuted} size={34} />
            <View style={{ flex: 1, gap: 2 }}>
              <Row style={{ justifyContent: "space-between" }}>
                <T numberOfLines={1} style={{ flex: 1 }}>
                  {e.vendorName}
                </T>
                <T weight="600">{formatMoney(e.amountMinor, e.currency)}</T>
              </Row>
              <T size={12} color={e.status === "unpaid" ? "warning" : "textMuted"}>
                {[formatDate(e.date), cat?.name, e.projectName, e.status === "unpaid" ? "Unpaid" : null, e.number].filter(Boolean).join(" · ")}
              </T>
            </View>
          </View>
        );
      })}
      {list.length > 8 && (
        <Pressable accessibilityRole="button" onPress={() => setAll((a) => !a)} hitSlop={8}>
          <T size={13} color="brand" weight="500">
            {all ? "Show fewer" : `Show all ${list.length}`}
          </T>
        </Pressable>
      )}
    </Card>
  );
}
