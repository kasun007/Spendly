import { Feather } from "@expo/vector-icons";
import { useState } from "react";
import { RefreshControl, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { BudgetUse } from "../../../shared/src/mobile-api";
import { Legend } from "../components/charts";
import { AnimatedBar, budgetTone, CategoryIcon, FadeIn, Gradient, SectionHeader, Surface } from "../components/premium";
import { Ring } from "../components/Ring";
import { Notice, T } from "../components/ui";
import { compactMoney, formatMoney } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useBudgets, useSummary } from "../lib/summary";
import { elevation, gradients, radius, space, useColors } from "../lib/theme";
import type { TabScreen } from "../navigation";

/** This month's budgets from the desktop: overall, by category, warnings and a forecast. */
export function BudgetsScreen({ navigation }: TabScreen<"Budgets">) {
  const c = useColors();
  const conn = useConnection();
  const budgets = useBudgets();
  const { refresh, loading } = useSummary();
  const [refreshing, setRefreshing] = useState(false);

  const now = new Date();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const day = now.getDate();
  const daysLeft = daysInMonth - day + 1;
  const overall = budgets.find((b) => b.categoryId === null);
  const cats = budgets.filter((b) => b.categoryId !== null).sort((a, b) => b.spentMinor / (b.limitMinor || 1) - a.spentMinor / (a.limitMinor || 1));
  const over = budgets.filter((b) => b.status === "over");
  const near = budgets.filter((b) => b.status === "near");

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([refresh(), conn.refresh()]);
    setRefreshing(false);
  };

  if (!budgets.length)
    return (
      <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: space.xl, justifyContent: "center", alignItems: "center", gap: space.md }} refreshControl={<RefreshControl refreshing={refreshing || loading} onRefresh={() => void onRefresh()} tintColor={c.brand} />}>
          <Gradient colors={gradients(c).brand} borderRadius={30} style={{ width: 96, height: 96, alignItems: "center", justifyContent: "center", ...elevation(c, 2) }}>
            <Feather name="target" size={42} color="#FFFFFF" />
          </Gradient>
          <T size={20} weight="700" style={{ textAlign: "center" }}>
            No budgets yet
          </T>
          <T size={14} color="textMuted" style={{ textAlign: "center" }}>
            {conn.phase === "online"
              ? "Set a monthly budget, overall or per category, in Budgets on your desktop. It shows here with how much is left."
              : "Connect to your desktop to see your budgets. Pull down to refresh."}
          </T>
        </ScrollView>
      </SafeAreaView>
    );

  const used = overall ? overall.spentMinor / (overall.limitMinor || 1) : 0;
  const pace = overall ? (overall.spentMinor / day) * daysInMonth : 0;
  const perDay = overall ? Math.max(0, overall.limitMinor - overall.spentMinor) / daysLeft : 0;

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: 40 }} refreshControl={<RefreshControl refreshing={refreshing || loading} onRefresh={() => void onRefresh()} tintColor={c.brand} />}>
        {overall && (
          <FadeIn>
            <Gradient colors={used > 1 ? gradients(c).expense : used >= 0.85 ? gradients(c).sunrise : gradients(c).hero} borderRadius={radius.xl} style={{ padding: space.xl, gap: space.lg, ...elevation(c, 3) }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.lg }}>
                <View style={{ flex: 1, gap: 4 }}>
                  <T size={13} style={{ color: "rgba(255,255,255,0.8)" }}>
                    {now.toLocaleDateString(undefined, { month: "long" })} budget
                  </T>
                  <T size={26} weight="700" numberOfLines={1} style={{ color: "#FFFFFF", fontVariant: [] }}>
                    {used > 1 ? `−${formatMoney(overall.spentMinor - overall.limitMinor)}` : formatMoney(overall.limitMinor - overall.spentMinor)}
                  </T>
                  <T size={13} style={{ color: "rgba(255,255,255,0.85)" }}>
                    {used > 1 ? "over budget" : `left of ${formatMoney(overall.limitMinor)}`}
                  </T>
                </View>
                <View style={{ alignItems: "center", justifyContent: "center", width: 96, height: 96, borderRadius: 48, backgroundColor: "rgba(255,255,255,0.15)" }}>
                  <T size={24} weight="700" style={{ color: "#FFFFFF" }}>{`${Math.round(used * 100)}%`}</T>
                  <T size={11} style={{ color: "rgba(255,255,255,0.8)" }}>
                    used
                  </T>
                </View>
              </View>
              <AnimatedBar value={used} color="#FFFFFF" track="rgba(255,255,255,0.22)" height={10} />
              <View style={{ flexDirection: "row" }}>
                <HeroStat label="Spent" value={compactMoney(overall.spentMinor)} />
                <HeroStat label="Per day left" value={used > 1 ? "—" : compactMoney(perDay)} />
                <HeroStat label={`${daysLeft} day${daysLeft === 1 ? "" : "s"} left`} value={`At this pace ${compactMoney(pace)}`} wide />
              </View>
            </Gradient>
          </FadeIn>
        )}

        {(over.length > 0 || near.length > 0) && (
          <FadeIn delay={60}>
            <View style={{ gap: space.sm }}>
              {over.map((b) => (
                <Warning key={`o-${b.categoryId}`} tone="over" text={`${b.name} is over budget by ${formatMoney(b.spentMinor - b.limitMinor)}.`} />
              ))}
              {near.map((b) => (
                <Warning key={`n-${b.categoryId}`} tone="near" text={`${b.name} is close to its limit: ${formatMoney(b.limitMinor - b.spentMinor)} left.`} />
              ))}
            </View>
          </FadeIn>
        )}

        {cats.length > 0 && (
          <FadeIn delay={120}>
            <View style={{ gap: space.md }}>
              <SectionHeader title="By category" subtitle="Most used first" />
              {cats.map((b) => (
                <CategoryBudget key={b.categoryId} b={b} />
              ))}
            </View>
          </FadeIn>
        )}

        {cats.length > 1 && (
          <FadeIn delay={180}>
            <Surface>
              <SectionHeader title="Budget performance" subtitle="Spent against each limit" />
              <View style={{ flexDirection: "row", gap: space.lg }}>
                <Legend color={c.brand} label="Spent" />
                <Legend color={c.muted} label="Limit" />
              </View>
              {cats.map((b) => {
                const max = Math.max(...cats.map((x) => Math.max(x.limitMinor, x.spentMinor)), 1);
                return (
                  <View key={b.categoryId} style={{ gap: 4 }} accessible accessibilityLabel={`${b.name}: spent ${formatMoney(b.spentMinor)} of ${formatMoney(b.limitMinor)}`}>
                    <T size={12} color="textMuted">
                      {b.name}
                    </T>
                    <View style={{ height: 14, borderRadius: 7, backgroundColor: c.surface }}>
                      <View style={{ position: "absolute", height: 14, borderRadius: 7, width: `${(b.limitMinor / max) * 100}%`, backgroundColor: c.muted }} />
                      <View style={{ position: "absolute", height: 14, borderRadius: 7, width: `${Math.max(2, (b.spentMinor / max) * 100)}%`, backgroundColor: b.status === "over" ? c.coral : b.status === "near" ? c.amber : c.brand }} />
                    </View>
                  </View>
                );
              })}
            </Surface>
          </FadeIn>
        )}

        {!overall && cats.length > 0 && (
          <Notice tone="info">Add an overall monthly budget on your desktop to see what's left for the month and your daily allowance.</Notice>
        )}
        <T size={12} color="textMuted" style={{ textAlign: "center" }}>
          Budgets are set on your desktop. Pull down to refresh.
        </T>
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroStat({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <View style={{ flex: wide ? 1.6 : 1, gap: 2 }}>
      <T size={11} style={{ color: "rgba(255,255,255,0.75)" }}>
        {label}
      </T>
      <T size={14} weight="700" style={{ color: "#FFFFFF" }} numberOfLines={1}>
        {value}
      </T>
    </View>
  );
}

function Warning({ tone, text }: { tone: "over" | "near"; text: string }) {
  const c = useColors();
  return (
    <View accessibilityRole="alert" style={{ flexDirection: "row", gap: 10, alignItems: "center", backgroundColor: tone === "over" ? c.coralSoft : c.amberSoft, borderRadius: radius.lg, padding: space.md }}>
      <Feather name={tone === "over" ? "alert-octagon" : "alert-triangle"} size={18} color={tone === "over" ? c.coral : c.amber} />
      <T size={14} style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

function CategoryBudget({ b }: { b: BudgetUse }) {
  const c = useColors();
  const conn = useConnection();
  const cat = conn.allCategories.find((x) => x.id === b.categoryId);
  const used = b.spentMinor / (b.limitMinor || 1);
  const tone = budgetTone(c, used);
  return (
    <Surface accessibilityLabel={`${b.name}: ${formatMoney(b.spentMinor)} of ${formatMoney(b.limitMinor)}`}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <CategoryIcon name={cat?.name ?? b.name} color={cat?.color ?? c.brand} />
        <View style={{ flex: 1, gap: 2 }}>
          <T weight="700" numberOfLines={1}>
            {b.name}
          </T>
          <T size={12} color="textMuted">
            {formatMoney(b.spentMinor)} of {formatMoney(b.limitMinor)}
          </T>
        </View>
        <Ring value={used} size={58} label={`${b.name} ${Math.round(used * 100)}% used`} />
      </View>
      <AnimatedBar value={used} color={tone} height={8} />
      <T size={12} weight="600" color={b.status === "over" ? "destructive" : b.status === "near" ? "warning" : "success"}>
        {b.status === "over" ? `Over by ${formatMoney(b.spentMinor - b.limitMinor)}` : `${formatMoney(b.limitMinor - b.spentMinor)} left${b.status === "near" ? " · close to the limit" : " · on track"}`}
      </T>
    </Surface>
  );
}
