import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Field, Notice } from "../components/ui";
import { formatAmount, parseMoney } from "../lib/core";
import { useProjects } from "../lib/projects";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Create a project, or rename it / change its budget. */
export function ProjectFormScreen({ navigation, route }: RootScreen<"ProjectForm">) {
  const c = useColors();
  const { projects, create, update } = useProjects();
  const editing = route.params.clientId ? projects.find((p) => p.clientId === route.params.clientId) : undefined;
  const [name, setName] = useState(editing?.name ?? "");
  const [budget, setBudget] = useState(editing?.budgetMinor ? formatAmount(editing.budgetMinor).replace(/,/g, "") : "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [touched, setTouched] = useState(false);

  const budgetMinor = budget.trim() ? parseMoney(budget) : null;
  const errors = {
    name: name.trim() ? null : "Give the project a name.",
    budget: budget.trim() && (budgetMinor === null || budgetMinor <= 0) ? "Enter an amount greater than 0, or leave it empty." : null,
  };

  const save = () => {
    setTouched(true);
    if (errors.name || errors.budget) return;
    const input = { name: name.trim().replace(/\s+/g, " ").slice(0, 80), budgetMinor, note: note.trim() || null };
    if (editing) {
      update(editing.clientId, input);
      navigation.goBack();
    } else {
      const clientId = create(input);
      navigation.replace("Project", { clientId });
    }
  };

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.lg }} keyboardShouldPersistTaps="handled">
          <Field label="Project name" value={name} onChangeText={setName} placeholder="e.g. Kandy trip, House painting" autoFocus maxLength={80} error={touched ? errors.name : null} />
          <Field
            label="Budget (LKR, optional)"
            value={budget}
            onChangeText={setBudget}
            keyboardType="decimal-pad"
            placeholder="No budget"
            error={touched ? errors.budget : null}
            hint="See how much is left as you add expenses."
          />
          <Field label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={500} />
          {editing?.pushedAt && <Notice tone="info">Changes are sent to your desktop the next time you push this project.</Notice>}
          <Button title={editing ? "Save" : "Create project"} icon="check" kind="brand" onPress={save} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
