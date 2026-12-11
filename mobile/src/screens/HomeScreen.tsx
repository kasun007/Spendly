import { Feather } from "@expo/vector-icons";
import { useMemo, useState } from "react";
import { Pressable, RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { PeriodTotal, SummaryPoint } from "../../../shared/src/mobile-api";
import { Columns, Donut, DualBars } from "../components/charts";
import { AnimatedBar, budgetTone, FadeIn, Gradient, QuickAction, SectionHeader, Segmented, Surface, TransactionRow } from "../components/premium";
import { Ring } from "../components/Ring";
import { Badge, ConnectionPill, Notice, T } from "../components/ui";
import { bucketLabel, changePct, compactMoney, formatMoney, timeAgo } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { useBudgets, useSummary } from "../lib/summary";
import { elevation, gradients, radius, space, useColors } from "../lib/theme";
import { TX_STATUS, useTransactions } from "../lib/transactions";
import type { TabScreen } from "../navigation";

type Mode = "day" | "week" | "month";

/** The dashboard: balance, quick actions, spending insights, budgets, charts and recent activity. */
export function HomeScreen({ navigation }: TabScreen<"Home">) {
  const c = useColors();
  const conn = useConnection();
  const { items } = useQueue();
  const { summary, loading, refresh } = useSummary();
  const budgets = useBudgets();
  const { list, categoryOf } = useTransactions();
  const [mode, setMode] = useState<Mode>("week");
  const open = items.filter((i) => i.state !== "acknowledged").length;
  const failed = items.filter((i) => i.state === "failed").length;
  const cur = summary?.currency ?? "LKR";
  const inc = summary?.income;

  const onRefresh = async () => {
    await Promise.all([refresh(), conn.refresh()]);
  };

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <ScrollView
        contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void onRefresh()} tintColor={c.brand} />}
      >
        {/* Greeting and connection */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
          <View style={{ flex: 1, gap: 4 }}>
            <T size={13} color="textMuted">
              {new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
            </T>
            <T size={26} weight="700">
              {greeting()}
            </T>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Settings"
            onPress={() => navigation.navigate("Tabs", { screen: "Settings" })}
            style={{ width: 46, height: 46, borderRadius: 23, overflow: "hidden" }}
          >
            <Gradient colors={gradients(c).brand} style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Feather name="user" size={21} color="#FFFFFF" />
            </Gradient>
          </Pressable>
        </View>
        <ConnectionPill phase={conn.phase} name={conn.connection?.desktopName} onPress={() => navigation.navigate("Connection")} />

        {conn.phase === "offline" && <Notice tone="warning">Your desktop isn’t reachable. Keep recording: everything is saved here and sent automatically when it’s back.</Notice>}

        <FadeIn>
          <BalanceHero
            summary={summary}
            budgets={budgets}
            onPress={() => navigation.navigate("Tabs", { screen: "Reports" })}
            onConnect={() => navigation.navigate("Connection")}
          />
        </FadeIn>

        <FadeIn delay={60}>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <QuickAction icon="camera" label="Scan receipt" colors={[c.blue, c.teal]} onPress={() => navigation.navigate("Camera")} />
            <QuickAction icon="minus" label="Expense" colors={gradients(c).expense} onPress={() => navigation.navigate("QuickExpense")} />
            <QuickAction icon="plus" label="Income" colors={gradients(c).income} onPress={() => navigation.navigate("AddIncome")} />
            <QuickAction icon="folder" label="Projects" colors={gradients(c).brand} onPress={() => navigation.navigate("Projects")} />
          </View>
        </FadeIn>

        {open > 0 && (
          <Surface onPress={() => navigation.navigate("Queue")} accessibilityLabel={`Upload queue, ${open} waiting`} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <View style={{ width: 42, height: 42, borderRadius: 14, backgroundColor: failed ? c.coralSoft : c.blueSoft, alignItems: "center", justifyContent: "center" }}>
              <Feather name={failed ? "alert-triangle" : "upload-cloud"} size={20} color={failed ? c.coral : c.blue} />
            </View>
            <View style={{ flex: 1 }}>
              <T weight="600">{failed ? `${failed} couldn't be sent` : `${open} waiting to send`}</T>
              <T size={12} color="textMuted">
                {failed ? "Tap to fix or retry" : conn.phase === "online" ? "Sending now" : "Sent automatically when your desktop is reachable"}
              </T>
            </View>
            <Feather name="chevron-right" size={20} color={c.textMuted} />
          </Surface>
        )}

        {summary && summary.expenseCount > 0 && (
          <FadeIn delay={120}>
            <Surface>
              <SectionHeader title="Spending insights" action="Reports" onAction={() => navigation.navigate("Tabs", { screen: "Reports" })} />
              <Segmented
                value={mode}
                onChange={setMode}
                options={[
                  { key: "day", label: "Daily" },
                  { key: "week", label: "Weekly" },
                  { key: "month", label: "Monthly" },
                ]}
              />
              <Insight mode={mode} period={mode === "day" ? summary.today : mode === "week" ? summary.week : summary.month} series={mode === "day" ? summary.days.slice(-7) : mode === "week" ? summary.weeks : summary.months} currency={cur} />
            </Surface>
          </FadeIn>
        )}

        {budgets.length > 0 && (
          <FadeIn delay={160}>
            <Surface onPress={() => navigation.navigate("Tabs", { screen: "Budgets" })} accessibilityLabel="Budgets this month, open budgets">
              <SectionHeader title="Budgets" subtitle="This month · tap for details" />
              <BudgetGlance budgets={budgets} />
            </Surface>
          </FadeIn>
        )}

        {inc && inc.months.length === summary!.months.length && (inc.totalMinor > 0 || summary!.expenseCount > 0) && (
          <FadeIn delay={200}>
            <Surface>
              <SectionHeader title="Income vs expenses" subtitle="Last 6 months · tap a month" />
              <DualBars currency={cur} points={summary!.months.map((m, i) => ({ label: bucketLabel(m.start, "month"), income: inc.months[i]?.totalMinor ?? 0, expense: m.totalMinor }))} />
            </Surface>
          </FadeIn>
        )}

        {summary && summary.month.categories.length > 0 && (
          <FadeIn delay={240}>
            <Surface>
              <SectionHeader title="Where it went" subtitle="Top categories this month" action="Categories" onAction={() => navigation.navigate("Categories")} />
              <CategoryBreakdown period={summary.month} currency={cur} categoryOf={categoryOf} />
            </Surface>
          </FadeIn>
        )}

        <FadeIn delay={280}>
          <Surface style={{ gap: 0 }}>
            <SectionHeader title="Recent transactions" action={list.length ? "See all" : undefined} onAction={() => navigation.navigate("Tabs", { screen: "Transactions" })} />
            {list.length === 0 ? (
              <View style={{ alignItems: "center", paddingVertical: space.xl, gap: space.sm }}>
                <View style={{ width: 64, height: 64, borderRadius: 22, backgroundColor: c.brandSoft, alignItems: "center", justifyContent: "center" }}>
                  <Feather name="inbox" size={28} color={c.brand} />
                </View>
                <T weight="600">Nothing here yet</T>
                <T size={13} color="textMuted" style={{ textAlign: "center" }}>
                  Scan a receipt or add an expense. It shows here once it’s sent to your desktop.
                </T>
              </View>
            ) : (
              list.slice(0, 5).map((t) => {
                const cat = categoryOf(t.categoryId);
                return (
                  <TransactionRow
                    key={t.key}
                    title={t.title}
                    subtitle={[cat?.name, new Date(`${t.date}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" })].filter(Boolean).join(" · ")}
                    amountMinor={t.amountMinor}
                    currency={t.currency}
                    kind={t.kind}
                    categoryName={cat?.name}
                    categoryColor={cat?.color}
                    icon={t.receipt ? "file-text" : undefined}
                    accent="blue"
                    badge={t.status !== "saved" ? <Badge label={TX_STATUS[t.status].label} tone={TX_STATUS[t.status].tone} /> : undefined}
                    onPress={() => navigation.navigate("Tabs", { screen: "Transactions" })}
                  />
                );
              })
            )}
          </Surface>
        </FadeIn>

        {summary && (
          <T size={12} color="textMuted" style={{ textAlign: "center" }}>
            {conn.phase === "online" ? `Updated ${timeAgo(summary.asOf)} · pull down to refresh` : `Offline · last updated ${timeAgo(summary.asOf)}`}
          </T>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** The gradient hero: balance, this month's income and expenses, what's left and savings. */
function BalanceHero({
  summary,
  budgets,
  onPress,
  onConnect,
}: {
  summary: ReturnType<typeof useSummary>["summary"];
  budgets: ReturnType<typeof useBudgets>;
  onPress: () => void;
  onConnect: () => void;
}) {
  const c = useColors();
  const g = gradients(c);
  const white = { color: "#FFFFFF" };
  const soft = { color: "rgba(255,255,255,0.78)" };

  if (!summary)
    return (
      <Gradient colors={g.hero} borderRadius={radius.xl} style={{ padding: space.xl, gap: space.md, ...elevation(c, 3) }}>
        <T size={13} style={soft}>
          Your money at a glance
        </T>
        <T size={22} weight="700" style={white}>
          Connect your desktop to see your balance, spending and budgets
        </T>
        <Pressable accessibilityRole="button" onPress={onConnect} style={{ alignSelf: "flex-start", backgroundColor: "rgba(255,255,255,0.2)", borderRadius: 999, paddingVertical: 10, paddingHorizontal: 18 }}>
          <T weight="700" style={white}>
            Connect
          </T>
        </Pressable>
      </Gradient>
    );

  const cur = summary.currency;
  const inc = summary.income;
  const monthIncome = inc?.monthMinor ?? 0;
  const monthSpent = summary.month.totalMinor;
  const saved = monthIncome - monthSpent;
  const rate = monthIncome > 0 ? Math.round((saved / monthIncome) * 100) : null;
  const overall = budgets.find((b) => b.categoryId === null);
  const available = overall ? overall.limitMinor - overall.spentMinor : saved;
  const balance = inc ? inc.totalMinor - inc.expenseTotalMinor : null;
  const spendChange = changePct(monthSpent, summary.month.previousMinor);

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${balance !== null ? `Total balance ${formatMoney(balance, cur)}. ` : ""}Spent this month ${formatMoney(monthSpent, cur)}. Open reports.`} onPress={onPress}>
      <Gradient colors={g.hero} borderRadius={radius.xl} style={{ padding: space.xl, gap: space.lg, ...elevation(c, 3) }}>
        {/* Decorative rings */}
        <View pointerEvents="none" style={{ position: "absolute", right: -40, top: -50, width: 180, height: 180, borderRadius: 90, borderWidth: 28, borderColor: "rgba(255,255,255,0.07)" }} />
        <View pointerEvents="none" style={{ position: "absolute", right: 40, bottom: -70, width: 140, height: 140, borderRadius: 70, backgroundColor: "rgba(255,255,255,0.06)" }} />

        <View style={{ gap: 4 }}>
          <T size={13} weight="500" style={soft}>
            {balance !== null ? "Total balance" : "Spent this month"}
          </T>
          <T size={34} weight="700" style={{ ...white, fontVariant: [] }}>
            {formatMoney(balance ?? monthSpent, cur)}
          </T>
          {spendChange !== null && Math.abs(spendChange) >= 0.5 && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
                <Feather name={spendChange > 0 ? "trending-up" : "trending-down"} size={12} color="#FFFFFF" />
                <T size={11} weight="700" style={white}>
                  {`${Math.abs(spendChange).toFixed(0)}%`}
                </T>
              </View>
              <T size={12} style={soft}>
                {`spending ${spendChange > 0 ? "up" : "down"} vs the same days last month`}
              </T>
            </View>
          )}
        </View>

        <View style={{ flexDirection: "row", gap: space.sm }}>
          <HeroFlow icon="arrow-down-left" label="Income" value={inc ? compactMoney(monthIncome) : "—"} tint="#7CF0C5" />
          <HeroFlow icon="arrow-up-right" label="Expenses" value={compactMoney(monthSpent)} tint="#FFB4AC" />
        </View>

        <View style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: "rgba(255,255,255,0.18)", paddingTop: space.md }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T size={11} style={soft}>
              {overall ? "Left in budget" : "Available this month"}
            </T>
            <T size={16} weight="700" style={white}>
              {formatMoney(available, cur)}
            </T>
          </View>
          <View style={{ flex: 1, gap: 2, alignItems: "flex-end" }}>
            <T size={11} style={soft}>
              Saved this month
            </T>
            <T size={16} weight="700" style={white} numberOfLines={1}>
              {inc ? formatMoney(saved, cur) : "—"}
            </T>
            {rate !== null && (
              <T size={11} style={soft}>
                {`${rate}% of income`}
              </T>
            )}
          </View>
        </View>
      </Gradient>
    </Pressable>
  );
}

function HeroFlow({ icon, label, value, tint }: { icon: "arrow-down-left" | "arrow-up-right"; label: string; value: string; tint: string }) {
  return (
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: "rgba(255,255,255,0.14)", borderRadius: radius.md, padding: space.md }}>
      <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: "rgba(255,255,255,0.2)", alignItems: "center", justifyContent: "center" }}>
        <Feather name={icon} size={17} color={tint} />
      </View>
      <View>
        <T size={11} style={{ color: "rgba(255,255,255,0.78)" }}>
          {label}
        </T>
        <T size={15} weight="700" style={{ color: "#FFFFFF" }}>
          {value}
        </T>
      </View>
    </View>
  );
}

/** Total for the chosen period, its change, and a small column chart of recent periods. */
function Insight({ mode, period, series, currency }: { mode: Mode; period: PeriodTotal; series: SummaryPoint[]; currency: string }) {
  const c = useColors();
  const [sel, setSel] = useState<number | null>(null);
  const active = sel ?? series.length - 1;
  const pct = changePct(period.totalMinor, period.previousMinor);
  const prev = mode === "day" ? "yesterday" : mode === "week" ? "last week" : "last month";
  const up = (pct ?? 0) > 0;
  return (
    <View style={{ gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <View>
          <T size={12} color="textMuted">
            {mode === "day" ? "Today" : mode === "week" ? "This week" : "This month"} · {period.count} expense{period.count === 1 ? "" : "s"}
          </T>
          <T size={24} weight="700" style={{ fontVariant: [] }}>
            {formatMoney(period.totalMinor, currency)}
          </T>
        </View>
        {pct !== null && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: up ? c.coralSoft : c.greenSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 }}>
            <Feather name={up ? "arrow-up" : "arrow-down"} size={13} color={up ? c.coral : c.green} />
            <T size={12} weight="700">{`${Math.abs(pct).toFixed(0)}% vs ${prev}`}</T>
          </View>
        )}
      </View>
      <Columns
        key={mode}
        points={series.map((p) => p.totalMinor)}
        labels={series.map((p) => (mode === "day" ? new Date(`${p.start}T00:00:00`).toLocaleDateString(undefined, { weekday: "narrow" }) : bucketLabel(p.start, mode)))}
        selected={active}
        onSelect={setSel}
        color={c.brand}
        currency={currency}
        height={96}
        describe={(i) => bucketLabel(series[i].start, mode)}
      />
    </View>
  );
}

/** Overall budget ring plus the categories closest to their limit. */
function BudgetGlance({ budgets }: { budgets: ReturnType<typeof useBudgets> }) {
  const c = useColors();
  const overall = budgets.find((b) => b.categoryId === null);
  const cats = budgets
    .filter((b) => b.categoryId !== null)
    .sort((a, b) => b.spentMinor / (b.limitMinor || 1) - a.spentMinor / (a.limitMinor || 1))
    .slice(0, 3);
  return (
    <View style={{ flexDirection: "row", gap: space.lg, alignItems: "center" }}>
      {overall && (
        <View style={{ alignItems: "center", gap: 4 }}>
          <Ring value={overall.spentMinor / (overall.limitMinor || 1)} size={88} label={`Overall budget ${Math.round((overall.spentMinor / (overall.limitMinor || 1)) * 100)}% used`} />
          <T size={11} color="textMuted">
            Overall
          </T>
        </View>
      )}
      <View style={{ flex: 1, gap: space.md }}>
        {(cats.length ? cats : overall ? [] : budgets.slice(0, 3)).map((b) => {
          const used = b.spentMinor / (b.limitMinor || 1);
          return (
            <View key={b.categoryId ?? "all"} style={{ gap: 5 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <T size={13} weight="600" numberOfLines={1} style={{ flex: 1 }}>
                  {b.name}
                </T>
                <T size={12} color={used > 1 ? "destructive" : "textMuted"}>
                  {`${Math.round(used * 100)}%`}
                </T>
              </View>
              <AnimatedBar value={used} color={budgetTone(c, used)} height={7} />
            </View>
          );
        })}
        {overall && !cats.length && (
          <T size={13} color="textMuted">
            {overall.spentMinor > overall.limitMinor ? `Over by ${formatMoney(overall.spentMinor - overall.limitMinor)}` : `${formatMoney(overall.limitMinor - overall.spentMinor)} left this month`}
          </T>
        )}
      </View>
    </View>
  );
}

/** Donut of this month's top categories, with a legend giving names, amounts and shares. */
export function CategoryBreakdown({ period, currency, categoryOf }: { period: PeriodTotal; currency: string; categoryOf: ReturnType<typeof useTransactions>["categoryOf"] }) {
  const c = useColors();
  const total = period.totalMinor || 1;
  const shown = period.categories.reduce((s, x) => s + x.totalMinor, 0);
  const slices = useMemo(
    () => [
      ...period.categories.map((x) => ({ key: x.categoryId, label: categoryOf(x.categoryId)?.name ?? "Other", value: x.totalMinor, color: categoryOf(x.categoryId)?.color ?? c.textMuted })),
      ...(period.totalMinor - shown > 0 ? [{ key: "rest", label: "Everything else", value: period.totalMinor - shown, color: c.border }] : []),
    ],
    [period, shown, categoryOf, c],
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.lg }}>
      <Donut slices={slices} size={132} centerLabel="Spent" centerValue={compactMoney(period.totalMinor)} />
      <View style={{ flex: 1, gap: 9 }}>
        {slices.map((s) => (
          <View key={s.key} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: s.color }} />
            <T size={13} numberOfLines={1} style={{ flex: 1 }}>
              {s.label}
            </T>
            <T size={12} weight="700">{`${Math.round((s.value / total) * 100)}%`}</T>
          </View>
        ))}
        <T size={11} color="textMuted">
          {formatMoney(period.totalMinor, currency)} in total
        </T>
      </View>
    </View>
  );
}
