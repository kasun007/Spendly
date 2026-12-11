import { Feather } from "@expo/vector-icons";
import { useEffect, useMemo, useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { PeriodTotal, SummaryPoint } from "../../../shared/src/mobile-api";
import { Columns, DualBars, TrendArea } from "../components/charts";
import { AnimatedBar, CategoryIcon, FadeIn, Gradient, GradientFab, SectionHeader, Segmented, Surface } from "../components/premium";
import { Notice, T } from "../components/ui";
import { bucketLabel, changePct, compactMoney, formatDate, formatMoney, timeAgo } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { useSummary } from "../lib/summary";
import { elevation, gradients, radius, space, useColors } from "../lib/theme";
import { useTransactions } from "../lib/transactions";
import type { TabScreen } from "../navigation";
import { CategoryBreakdown } from "./HomeScreen";

type Mode = "day" | "week" | "month";
const MODES: Record<Mode, { label: string; period: string; previous: string; series: string }> = {
  day: { label: "Daily", period: "Today", previous: "yesterday", series: "Last 14 days" },
  week: { label: "Weekly", period: "This week", previous: "the same days last week", series: "Last 8 weeks" },
  month: { label: "Monthly", period: "This month", previous: "the same days last month", series: "Last 6 months" },
};

/** Reports: spending by period, trends, income vs expenses, savings and categories. */
export function ReportsScreen({ navigation }: TabScreen<"Reports">) {
  const c = useColors();
  const conn = useConnection();
  const { items } = useQueue();
  const { categoryOf } = useTransactions();
  const { summary, loading, error, refresh } = useSummary();
  const [mode, setMode] = useState<Mode>("month");
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => setSel(null), [mode, summary]);
  const meta = MODES[mode];
  const cur = summary?.currency ?? "LKR";

  const period: PeriodTotal | undefined = summary ? (mode === "day" ? summary.today : mode === "week" ? summary.week : summary.month) : undefined;
  const series: SummaryPoint[] = summary ? (mode === "day" ? summary.days : mode === "week" ? summary.weeks : summary.months) : [];
  const active = sel ?? series.length - 1;

  // Sent from this phone but not approved yet: not in the figures.
  const waiting = useMemo(() => {
    const drafts = Object.values(conn.quick).filter((q) => q.status === "draft");
    const unsent = items.filter((i) => i.kind === "quick" && i.state !== "acknowledged");
    const amount = drafts.reduce((s, q) => s + q.amountMinor, 0) + unsent.reduce((s, i) => s + (i.kind === "quick" ? i.body.amountMinor : 0), 0);
    return { count: drafts.length + unsent.length, amount };
  }, [conn.quick, items]);

  const inc = summary?.income;
  const savings = summary && inc && inc.months.length === summary.months.length ? summary.months.map((m, i) => (inc.months[i]?.totalMinor ?? 0) - m.totalMinor) : null;

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: 110 }} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void refresh()} tintColor={c.brand} />}>
        <Segmented value={mode} onChange={setMode} options={(Object.keys(MODES) as Mode[]).map((k) => ({ key: k, label: MODES[k].label }))} />

        {!summary ? (
          <EmptyReports online={conn.phase === "online"} error={error} />
        ) : summary.expenseCount === 0 ? (
          <EmptyReports online empty />
        ) : (
          <>
            {/* Period total */}
            <FadeIn key={mode}>
              <Gradient colors={gradients(c).hero} borderRadius={radius.xl} style={{ padding: space.xl, gap: space.sm, ...elevation(c, 3) }}>
                <T size={13} style={{ color: "rgba(255,255,255,0.8)" }}>
                  {meta.period}
                  {period && period.from !== period.to ? ` · ${formatDate(period.from)} – ${formatDate(period.to)}` : ""}
                </T>
                <T size={34} weight="700" style={{ color: "#FFFFFF", fontVariant: [] }}>
                  {formatMoney(period?.totalMinor ?? 0, cur)}
                </T>
                {period && <Change p={period} previous={meta.previous} />}
                <T size={12} style={{ color: "rgba(255,255,255,0.8)" }}>
                  {period ? `${period.count} expense${period.count === 1 ? "" : "s"}` : ""}
                </T>
              </Gradient>
            </FadeIn>

            {/* Trend */}
            <FadeIn delay={60}>
              <Surface>
                <SectionHeader
                  title="Spending trend"
                  subtitle={
                    sel !== null && series[sel]
                      ? `${bucketLabel(series[sel].start, mode)}: ${formatMoney(series[sel].totalMinor, cur)}`
                      : `${meta.series} · average ${formatMoney(Math.round(series.reduce((s, p) => s + p.totalMinor, 0) / Math.max(1, series.length)), cur)}`
                  }
                />
                <Columns
                  points={series.map((p) => p.totalMinor)}
                  labels={series.map((p, i) => (mode === "day" ? ((series.length - 1 - i) % 2 === 0 ? String(Number(p.start.slice(8, 10))) : "") : bucketLabel(p.start, mode)))}
                  selected={active}
                  onSelect={(i) => setSel(sel === i ? null : i)}
                  color={c.brand}
                  currency={cur}
                  describe={(i) => bucketLabel(series[i].start, mode)}
                />
              </Surface>
            </FadeIn>

            {/* Income vs expenses and savings */}
            {inc && savings && (
              <FadeIn delay={120}>
                <Surface>
                  <SectionHeader title="Income vs expenses" subtitle="Last 6 months · tap a month" />
                  <DualBars currency={cur} points={summary.months.map((m, i) => ({ label: bucketLabel(m.start, "month"), income: inc.months[i]?.totalMinor ?? 0, expense: m.totalMinor }))} />
                </Surface>
              </FadeIn>
            )}
            {inc && savings && (
              <FadeIn delay={160}>
                <Surface>
                  <SectionHeader title="Savings" subtitle="Income minus expenses each month" />
                  <View style={{ flexDirection: "row", gap: space.sm }}>
                    <Stat label="Saved this month" value={formatMoney(inc.monthMinor - summary.month.totalMinor, cur)} tone={inc.monthMinor - summary.month.totalMinor >= 0 ? "success" : "destructive"} />
                    <Stat label="Savings rate" value={inc.monthMinor > 0 ? `${Math.round(((inc.monthMinor - summary.month.totalMinor) / inc.monthMinor) * 100)}%` : "—"} />
                  </View>
                  <TrendArea values={savings} labels={summary.months.map((m) => bucketLabel(m.start, "month"))} color={c.teal} />
                </Surface>
              </FadeIn>
            )}

            {/* Month on month */}
            <FadeIn delay={200}>
              <Surface>
                <SectionHeader title="Compared with last month" subtitle="Same days of each month" />
                <View style={{ flexDirection: "row", gap: space.sm }}>
                  <Compare label="Spending" now={summary.month.totalMinor} before={summary.month.previousMinor} goodWhenDown />
                  {inc && <Compare label="Income" now={inc.monthMinor} before={inc.previousMonthMinor} />}
                </View>
              </Surface>
            </FadeIn>

            {/* Categories */}
            {period && period.categories.length > 0 && (
              <FadeIn delay={240}>
                <Surface>
                  <SectionHeader title="By category" subtitle={meta.period} action="All categories" onAction={() => navigation.navigate("Categories")} />
                  <CategoryBreakdown period={period} currency={cur} categoryOf={categoryOf} />
                  <TopCategory period={period} currency={cur} />
                  {period.categories.map((x) => {
                    const cat = categoryOf(x.categoryId);
                    const share = x.totalMinor / (period.totalMinor || 1);
                    return (
                      <View key={x.categoryId} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                        <CategoryIcon name={cat?.name} color={cat?.color} size={38} />
                        <View style={{ flex: 1, gap: 5 }}>
                          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                            <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
                              {cat?.name ?? "Other"}
                            </T>
                            <T weight="700">{formatMoney(x.totalMinor, cur)}</T>
                          </View>
                          <AnimatedBar value={share} color={cat?.color ?? c.brand} height={6} />
                        </View>
                      </View>
                    );
                  })}
                </Surface>
              </FadeIn>
            )}
          </>
        )}

        {waiting.count > 0 && (
          <Notice tone="info">
            {`${formatMoney(waiting.amount)} in ${waiting.count} expense${waiting.count === 1 ? "" : "s"} from this phone ${waiting.count === 1 ? "isn't" : "aren't"} counted yet: ${waiting.count === 1 ? "it's" : "they're"} waiting to be sent or approved on the desktop.`}
          </Notice>
        )}
        {summary && (
          <T size={12} color="textMuted" style={{ textAlign: "center" }}>
            {conn.phase === "online" ? `Updated ${timeAgo(summary.asOf)}. Pull down to refresh.` : `Offline · last updated ${timeAgo(summary.asOf)}`}
          </T>
        )}
      </ScrollView>
      <GradientFab label="Add expense" onPress={() => navigation.navigate("QuickExpense")} />
    </SafeAreaView>
  );
}

function Change({ p, previous }: { p: PeriodTotal; previous: string }) {
  const pct = changePct(p.totalMinor, p.previousMinor);
  const text = pct === null ? (p.totalMinor ? `Nothing ${previous} to compare` : "No spending yet") : Math.abs(pct) < 0.5 ? `Same as ${previous}` : `${Math.abs(pct).toFixed(0)}% ${pct > 0 ? "more" : "less"} than ${previous}`;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: "rgba(255,255,255,0.18)", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 }}>
      {pct !== null && Math.abs(pct) >= 0.5 && <Feather name={pct > 0 ? "trending-up" : "trending-down"} size={13} color="#FFFFFF" />}
      <T size={12} weight="600" style={{ color: "#FFFFFF" }}>
        {text}
      </T>
    </View>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "success" | "destructive" }) {
  const c = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: c.surface, borderRadius: radius.md, padding: space.md, gap: 2 }}>
      <T size={11} color="textMuted">
        {label}
      </T>
      <T size={16} weight="700" color={tone ?? "text"} numberOfLines={1}>
        {value}
      </T>
    </View>
  );
}

function Compare({ label, now, before, goodWhenDown }: { label: string; now: number; before: number; goodWhenDown?: boolean }) {
  const c = useColors();
  const pct = changePct(now, before);
  const up = (pct ?? 0) > 0;
  const good = pct === null || Math.abs(pct) < 0.5 ? null : goodWhenDown ? !up : up;
  return (
    <View style={{ flex: 1, backgroundColor: c.surface, borderRadius: radius.md, padding: space.md, gap: 6 }}>
      <T size={12} color="textMuted">
        {label}
      </T>
      <T size={17} weight="700">
        {compactMoney(now)}
      </T>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        {pct !== null && Math.abs(pct) >= 0.5 && <Feather name={up ? "arrow-up" : "arrow-down"} size={13} color={good ? c.green : c.coral} />}
        <T size={12} color="textMuted">
          {pct === null ? "No data last month" : Math.abs(pct) < 0.5 ? "Same as last month" : `${Math.abs(pct).toFixed(0)}% vs ${compactMoney(before)}`}
        </T>
      </View>
    </View>
  );
}

function TopCategory({ period, currency }: { period: PeriodTotal; currency: string }) {
  const c = useColors();
  const { categoryOf } = useTransactions();
  const top = period.categories[0];
  if (!top) return null;
  const cat = categoryOf(top.categoryId);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, backgroundColor: c.amberSoft, borderRadius: radius.lg, padding: space.md }}>
      <Feather name="award" size={20} color={c.amber} />
      <T size={13} style={{ flex: 1 }}>
        <T size={13} weight="700">{cat?.name ?? "Other"}</T>
        {` is your highest spending category: ${formatMoney(top.totalMinor, currency)}, ${Math.round((top.totalMinor / (period.totalMinor || 1)) * 100)}% of the total.`}
      </T>
    </View>
  );
}

function EmptyReports({ online, error, empty }: { online: boolean; error?: string | null; empty?: boolean }) {
  const c = useColors();
  return (
    <View style={{ alignItems: "center", paddingVertical: 40, gap: space.md }}>
      <Gradient colors={gradients(c).income} borderRadius={30} style={{ width: 96, height: 96, alignItems: "center", justifyContent: "center", ...elevation(c, 2) }}>
        <Feather name="bar-chart-2" size={42} color="#FFFFFF" />
      </Gradient>
      <T size={20} weight="700" style={{ textAlign: "center" }}>
        {empty ? "Nothing approved yet" : online ? "Loading your reports…" : "Connect to see your reports"}
      </T>
      <T size={14} color="textMuted" style={{ textAlign: "center", paddingHorizontal: space.lg }}>
        {empty
          ? "Expenses you add or approve on the desktop show up here by day, week and month."
          : online
            ? (error ?? "Fetching the latest figures from your desktop.")
            : "Reports are worked out on your desktop. Connect to it once and the latest figures stay on this phone."}
      </T>
    </View>
  );
}
