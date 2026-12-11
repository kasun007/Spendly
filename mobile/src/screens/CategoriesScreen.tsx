import { useMemo, useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AnimatedBar, CategoryIcon, FadeIn, GradientButton, SectionHeader, Segmented, Surface } from "../components/premium";
import { Badge, T } from "../components/ui";
import { compactMoney, formatMoney } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useCustomIncomeCategories } from "../lib/customCategories";
import { useSummary } from "../lib/summary";
import { radius, space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";
import { CategoryBreakdown } from "./HomeScreen";
import { useToast } from "../components/Toast";

/** Categories with their icon and colour, this month's totals and share, for expenses and income. */
export function CategoriesScreen(_: RootScreen<"Categories">) {
  const c = useColors();
  const conn = useConnection();
  const toast = useToast();
  const { summary } = useSummary();
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [name, setName] = useState("");
  const incomeDesktop = useMemo(() => conn.allCategories.filter((x) => x.kind === "income" && !x.archived), [conn.allCategories]);
  const custom = useCustomIncomeCategories(incomeDesktop, c.violet);

  const list = kind === "expense" ? conn.allCategories.filter((x) => x.kind === "expense" && !x.archived) : custom.categories;
  const totals = new Map((kind === "expense" ? summary?.month.categories : summary?.income?.categories)?.map((t) => [t.categoryId, t.totalMinor]) ?? []);
  const monthTotal = kind === "expense" ? (summary?.month.totalMinor ?? 0) : (summary?.income?.monthMinor ?? 0);
  const sorted = [...list].sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  const categoryOf = (id: string | null) => (id ? conn.allCategories.find((x) => x.id === id) : undefined);

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { key: "expense", label: "Expenses", icon: "arrow-up-right" },
            { key: "income", label: "Income", icon: "arrow-down-left" },
          ]}
        />

        {kind === "expense" && summary && summary.month.categories.length > 0 && (
          <FadeIn>
            <Surface>
              <SectionHeader title="This month" subtitle={`${formatMoney(summary.month.totalMinor, summary.currency)} spent`} />
              <CategoryBreakdown period={summary.month} currency={summary.currency} categoryOf={categoryOf} />
            </Surface>
          </FadeIn>
        )}

        <View style={{ gap: space.md }}>
          <SectionHeader title={kind === "expense" ? "Expense categories" : "Income categories"} subtitle={monthTotal ? `This month: ${compactMoney(monthTotal)}` : "Totals appear once something is saved this month"} />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.md }}>
            {sorted.map((cat, i) => {
              const total = totals.get(cat.id) ?? 0;
              const share = monthTotal ? total / monthTotal : 0;
              const pending = cat.id.startsWith("new:");
              return (
                <FadeIn key={cat.id} delay={Math.min(i, 10) * 30} style={{ width: "47.5%", flexGrow: 1 }}>
                  <View style={{ backgroundColor: c.card, borderRadius: radius.lg, padding: space.lg, gap: space.sm, borderTopWidth: 4, borderTopColor: cat.color }}>
                    <CategoryIcon name={cat.name} color={cat.color} size={44} />
                    <T weight="700" numberOfLines={1}>
                      {cat.name}
                    </T>
                    {pending ? (
                      <Badge label="Added on this phone" tone="brand" />
                    ) : (
                      <>
                        <T size={13} color={total ? "text" : "textMuted"} weight={total ? "600" : "400"}>
                          {total ? formatMoney(total) : "Nothing this month"}
                        </T>
                        <AnimatedBar value={share} color={cat.color} height={6} />
                        <T size={11} color="textMuted">
                          {total ? `${Math.round(share * 100)}% of the month` : " "}
                        </T>
                      </>
                    )}
                  </View>
                </FadeIn>
              );
            })}
          </View>
        </View>

        {kind === "income" && (
          <Surface>
            <SectionHeader title="New income category" subtitle="Saved for reuse; your desktop adds it when you approve income that uses it" />
            <TextInput
              value={name}
              onChangeText={setName}
              placeholder="e.g. Rental income"
              placeholderTextColor={c.textMuted}
              maxLength={40}
              accessibilityLabel="New income category name"
              style={{ minHeight: 54, borderWidth: 1.5, borderColor: c.border, borderRadius: radius.md, paddingHorizontal: space.lg, color: c.text, fontSize: 17, backgroundColor: c.surface }}
            />
            <GradientButton
              title="Add category"
              icon="plus"
              disabled={!name.trim()}
              onPress={() => {
                if (custom.add(name)) {
                  toast({ title: `Added ${name.trim()}`, body: "Pick it when you add income." });
                  setName("");
                }
              }}
            />
          </Surface>
        )}

        <T size={12} color="textMuted" style={{ textAlign: "center" }}>
          Rename, recolour or archive categories in Categories on your desktop; changes appear here automatically.
        </T>
      </ScrollView>
    </SafeAreaView>
  );
}
