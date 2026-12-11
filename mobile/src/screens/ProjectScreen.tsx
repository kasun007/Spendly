import { useLayoutEffect } from "react";
import { Alert, Pressable, Share, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Ring } from "../components/Ring";
import { Badge, Button, Card, EmptyState, Notice, Row, Screen, T } from "../components/ui";
import { formatDate, formatMoney, type ProjectExpenseStatus, payeeLabel } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useProjects } from "../lib/projects";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

const STATUS: Record<ProjectExpenseStatus, { label: string; tone: "neutral" | "warning" | "success" | "danger" | "brand" }> = {
  local: { label: "On this phone", tone: "neutral" },
  sending: { label: "Sending…", tone: "brand" },
  failed: { label: "Not sent", tone: "danger" },
  waiting: { label: "Waiting for approval", tone: "warning" },
  approved: { label: "Approved", tone: "success" },
  discarded: { label: "Discarded", tone: "danger" },
};

/** One project: its total and budget, its expenses with their status, and Push to desktop. */
export function ProjectScreen({ navigation, route }: RootScreen<"Project">) {
  const c = useColors();
  const conn = useConnection();
  const { projects, expensesOf, statusOf, totalsOf, canPush, push, removeExpense, remove } = useProjects();
  const project = projects.find((p) => p.clientId === route.params.clientId);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: project?.name ?? "Project",
      headerRight: () =>
        project ? (
          <Row style={{ gap: 20 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Share a summary" hitSlop={10} onPress={() => void shareSummary()}>
              <Feather name="share" size={18} color={c.brand} />
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Edit project" hitSlop={10} onPress={() => navigation.navigate("ProjectForm", { clientId: project.clientId })}>
              <Feather name="edit-2" size={18} color={c.brand} />
            </Pressable>
          </Row>
        ) : null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, project, c.brand, expensesOf, statusOf]);

  // A plain-text summary to send over WhatsApp, email, etc.
  async function shareSummary() {
    if (!project) return;
    const list = expensesOf(project.clientId).filter((e) => statusOf(e) !== "discarded");
    const totals = totalsOf(project);
    const lines = [
      `${project.name}: ${formatMoney(totals.totalMinor)}${project.budgetMinor ? ` of ${formatMoney(project.budgetMinor)} budget` : ""}`,
      "",
      ...list.map((e) => `${formatDate(e.date)}  ${payeeLabel(e.vendor, e.note)}  ${formatMoney(e.amountMinor, e.currency)}`),
      "",
      "Sent from Spendly",
    ];
    await Share.share({ title: project.name, message: lines.join("\n") });
  }

  if (!project) {
    return (
      <Screen>
        <EmptyState icon="folder" title="Project not found" body="It may have been deleted from this phone." />
      </Screen>
    );
  }

  const expenses = expensesOf(project.clientId);
  const t = totalsOf(project);
  const pushable = canPush(project);
  const over = t.budgetUsed !== null && t.budgetUsed > 1;

  const doPush = () => {
    const n = push(project.clientId);
    Alert.alert(
      conn.phase === "online" ? "Sent to your desktop" : "Ready to send",
      conn.phase === "online"
        ? `${project.name}${n ? ` and ${n} expense${n === 1 ? "" : "s"}` : ""} ${n === 1 ? "is" : "are"} on the way. Approve them in Projects on the desktop.`
        : `Your desktop isn't reachable, so ${project.name}${n ? ` and ${n} expense${n === 1 ? "" : "s"}` : ""} will be sent automatically when it is.`,
    );
  };

  const confirmDelete = () =>
    Alert.alert(
      `Delete ${project.name} from this phone?`,
      project.pushedAt ? "Anything already pushed stays on your desktop." : "Its expenses haven't been pushed, so they'll be lost.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            remove(project.clientId);
            navigation.goBack();
          },
        },
      ],
    );

  return (
    <Screen>
      <Card>
        <T size={13} color="textMuted">
          Total{t.discardedCount ? ` (excluding ${t.discardedCount} discarded)` : ""}
        </T>
        <T size={28} weight="600" style={{ fontVariant: [] }}>
          {formatMoney(t.totalMinor)}
        </T>
        {project.budgetMinor ? (
          <Row style={{ gap: space.md }}>
            <Ring value={t.budgetUsed ?? 0} label={`${Math.round((t.budgetUsed ?? 0) * 100)}% of the budget used`} />
            <T size={13} color={over ? "destructive" : "textMuted"} style={{ flex: 1 }}>
              {over
                ? `Over the ${formatMoney(project.budgetMinor)} budget by ${formatMoney(t.totalMinor - project.budgetMinor)}`
                : `${formatMoney(project.budgetMinor - t.totalMinor)} left of ${formatMoney(project.budgetMinor)}`}
            </T>
          </Row>
        ) : null}
        {t.approvedMinor > 0 && (
          <T size={13} color="textMuted">
            {formatMoney(t.approvedMinor)} approved on the desktop
          </T>
        )}
        {project.note ? (
          <T size={13} color="textMuted">
            {project.note}
          </T>
        ) : null}
      </Card>

      <Row style={{ gap: space.sm }}>
        <View style={{ flex: 1 }}>
          <Button title="Add expense" icon="plus" kind="outline" onPress={() => navigation.navigate("QuickExpense", { projectId: project.clientId })} />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title={pushable ? (t.localCount ? `Push ${t.localCount}` : "Push changes") : "Pushed"}
            icon="upload-cloud"
            kind="brand"
            disabled={!pushable}
            onPress={doPush}
          />
        </View>
      </Row>
      {pushable && t.localCount > 0 && (
        <Notice tone="info">
          {`${t.localCount} expense${t.localCount === 1 ? " is" : "s are"} only on this phone. Push the project to send ${t.localCount === 1 ? "it" : "them"} to your desktop for approval.`}
        </Notice>
      )}

      {expenses.length === 0 ? (
        <EmptyState icon="file-plus" title="No expenses yet" body="Add what you spend on this project. It's kept on this phone until you push it." />
      ) : (
        expenses.map((e) => {
          const s = statusOf(e);
          return (
            <Card
              key={e.clientId}
              accessibilityLabel={`${payeeLabel(e.vendor, e.note)}, ${formatMoney(e.amountMinor, e.currency)}, ${STATUS[s].label}`}
              onPress={
                s === "local"
                  ? () =>
                      Alert.alert(payeeLabel(e.vendor, e.note), `${formatMoney(e.amountMinor, e.currency)} on ${formatDate(e.date)}. Not pushed yet, so you can still change it.`, [
                        { text: "Cancel", style: "cancel" },
                        { text: "Delete", style: "destructive", onPress: () => removeExpense(e.clientId) },
                        { text: "Edit", onPress: () => navigation.navigate("QuickExpense", { editId: e.clientId }) },
                      ])
                  : undefined
              }
            >
              <Row style={{ justifyContent: "space-between" }}>
                <Row style={{ flex: 1 }}>
                  <T weight="600" numberOfLines={1} style={{ flexShrink: 1, textDecorationLine: s === "discarded" ? "line-through" : "none" }}>
                    {payeeLabel(e.vendor, e.note)}
                  </T>
                  {e.photoUri ? <Feather name="image" size={14} color={c.textMuted} accessibilityLabel="with photo" /> : null}
                </Row>
                <T weight="600">{formatMoney(e.amountMinor, e.currency)}</T>
              </Row>
              <Row style={{ justifyContent: "space-between" }}>
                <Badge label={STATUS[s].label} tone={STATUS[s].tone} />
                <T size={12} color="textMuted">
                  {formatDate(e.date)}
                  {e.note ? ` · ${e.note}` : ""}
                </T>
              </Row>
            </Card>
          );
        })
      )}

      <Button title="Delete project from this phone" icon="trash-2" kind="ghost" onPress={confirmDelete} />
    </Screen>
  );
}
