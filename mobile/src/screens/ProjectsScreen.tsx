import { FlatList, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { GradientFab } from "../components/premium";
import { Badge, Button, Card, EmptyState, IconBubble, ProgressBar, Row, T } from "../components/ui";
import { formatMoney } from "../lib/core";
import { useProjects } from "../lib/projects";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Projects on this phone: a trip, a renovation, an event. Expenses are added offline and pushed to the desktop. */
export function ProjectsScreen({ navigation }: RootScreen<"Projects">) {
  const c = useColors();
  const { projects, totalsOf, canPush } = useProjects();

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <FlatList
        data={projects}
        keyExtractor={(p) => p.clientId}
        contentContainerStyle={{ padding: space.lg, gap: space.md, flexGrow: 1 }}
        ListFooterComponent={<View style={{ height: 72 }} />}
        ListEmptyComponent={
          <EmptyState
            accent="violet"
            icon="folder"
            title="No projects yet"
            body="Group the costs of a trip, a renovation or an event. Add expenses here, even offline, then push the project to your desktop for approval."
            action={<Button title="Create a project" icon="folder-plus" kind="brand" onPress={() => navigation.navigate("ProjectForm", {})} />}
          />
        }
        renderItem={({ item: p }) => {
          const t = totalsOf(p);
          const over = t.budgetUsed !== null && t.budgetUsed > 1;
          return (
            <Card onPress={() => navigation.navigate("Project", { clientId: p.clientId })} accessibilityLabel={`Project ${p.name}`}>
              <Row style={{ justifyContent: "space-between" }}>
                <Row style={{ flex: 1 }}>
                  <IconBubble icon="folder" accent="violet" size={32} />
                  <T weight="600" numberOfLines={1} style={{ flex: 1 }}>
                    {p.name}
                  </T>
                </Row>
                <T weight="600">{formatMoney(t.totalMinor)}</T>
              </Row>
              {p.budgetMinor ? (
                <View style={{ gap: 4 }}>
                  <ProgressBar value={Math.min(1, t.budgetUsed ?? 0)} color={over ? c.destructive : (t.budgetUsed ?? 0) >= 0.9 ? c.warning : c.brand} />
                  <T size={12} color={over ? "destructive" : "textMuted"}>
                    {over ? `Over budget by ${formatMoney(t.totalMinor - p.budgetMinor)}` : `${formatMoney(p.budgetMinor - t.totalMinor)} left of ${formatMoney(p.budgetMinor)}`}
                  </T>
                </View>
              ) : null}
              <Row style={{ justifyContent: "space-between" }}>
                <T size={12} color="textMuted">
                  {t.count} expense{t.count === 1 ? "" : "s"}
                </T>
                {p.pushedAt === null ? (
                  <Badge label="Not pushed yet" tone="neutral" />
                ) : canPush(p) ? (
                  <Badge label={`${t.localCount || "Changes"} to push`} tone="warning" />
                ) : (
                  <Badge label="On desktop" tone="success" />
                )}
              </Row>
            </Card>
          );
        }}
      />
      {projects.length > 0 && <GradientFab label="New project" icon="folder-plus" onPress={() => navigation.navigate("ProjectForm", {})} />}
    </SafeAreaView>
  );
}
