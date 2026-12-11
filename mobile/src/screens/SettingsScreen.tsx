import { Feather } from "@expo/vector-icons";
import Constants from "expo-constants";
import * as LocalAuthentication from "expo-local-authentication";
import type { ReactNode } from "react";
import { Alert, Pressable, ScrollView, Switch, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { canUseAppLock } from "../components/LockGate";
import { FadeIn, Gradient } from "../components/premium";
import { ConnectionPill, Notice, T, type IconName } from "../components/ui";
import { formatDate } from "../lib/core";
import { useConnection } from "../lib/connection";
import { enableNotifications } from "../lib/notifications";
import { useProjects } from "../lib/projects";
import { useQueue } from "../lib/queue";
import { elevation, gradients, radius, space, useColors, type Accent } from "../lib/theme";
import type { TabScreen } from "../navigation";

/** Profile and settings: desktop connection, shortcuts, upload, notification and security options. */
export function SettingsScreen({ navigation }: TabScreen<"Settings">) {
  const c = useColors();
  const conn = useConnection();
  const { projects } = useProjects();
  const { prefs, setPrefs, items, retryNow } = useQueue();
  const waiting = items.filter((i) => i.state !== "acknowledged").length;
  const info = conn.connection;

  const disconnect = () =>
    Alert.alert(
      "Disconnect from this desktop?",
      `This phone forgets ${info?.desktopName ?? "the desktop"} and its access token.${waiting ? ` ${waiting} unsent item${waiting === 1 ? " stays" : "s stay"} on this phone and will be sent after you pair again.` : ""} To block the phone completely, also revoke it on the desktop.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Disconnect",
          style: "destructive",
          onPress: async () => {
            await conn.disconnect();
            // Reset the root stack (not the tabs) so the user lands on the pairing screen.
            navigation.getParent()?.reset({ index: 0, routes: [{ name: "Connection" }] });
          },
        },
      ],
    );

  return (
    <SafeAreaView edges={["bottom"]} style={{ flex: 1, backgroundColor: c.surface }}>
      <ScrollView contentContainerStyle={{ padding: space.lg, gap: space.xl, paddingBottom: 40 }}>
        <FadeIn>
          <Gradient colors={gradients(c).hero} borderRadius={radius.xl} style={{ padding: space.xl, gap: space.md, ...elevation(c, 3) }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
              <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: "rgba(255,255,255,0.18)", alignItems: "center", justifyContent: "center" }}>
                <Feather name="monitor" size={26} color="#FFFFFF" />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T size={12} style={{ color: "rgba(255,255,255,0.78)" }}>
                  {info ? "Connected desktop" : "Not paired"}
                </T>
                <T size={20} weight="700" style={{ color: "#FFFFFF" }} numberOfLines={1}>
                  {info?.desktopName ?? "Pair with your desktop"}
                </T>
              </View>
            </View>
            {info && (
              <View style={{ backgroundColor: "rgba(255,255,255,0.95)", borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, alignSelf: "flex-start" }}>
                <ConnectionPill phase={conn.phase} name={info.desktopName} />
              </View>
            )}
            {info && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.lg, marginTop: 4 }}>
                <HeroKV k="Address" v={`${info.activeHost}:${info.port}`} />
                <HeroKV k="Paired" v={formatDate(info.pairedAt.slice(0, 10))} />
                {conn.status && <HeroKV k="Desktop app" v={`v${conn.status.appVersion}`} />}
                {conn.status && <HeroKV k="Text recognition" v={conn.status.ocrAvailable ? "On" : "Not installed"} />}
                {conn.status && <HeroKV k="Waiting for review" v={String(conn.status.pendingReview)} />}
              </View>
            )}
          </Gradient>
        </FadeIn>

        <Group title="Shortcuts">
          <LinkRow icon="folder" accent="violet" title="Projects" detail={projects.length ? `${projects.length} on this phone` : "Trips, jobs, events"} onPress={() => navigation.navigate("Projects")} />
          <LinkRow icon="grid" accent="teal" title="Categories" detail="Icons, colours and totals" onPress={() => navigation.navigate("Categories")} />
          <LinkRow icon="upload-cloud" accent="blue" title="Upload queue" detail={waiting ? `${waiting} waiting` : "All sent"} onPress={() => navigation.navigate("Queue")} />
          <LinkRow icon="smartphone" accent="orange" title="Sent from this phone" detail="Everything with its status" onPress={() => navigation.navigate("PhoneHistory")} last />
        </Group>

        <Group title="Uploads">
          <ToggleRow
            icon="zap"
            accent="amber"
            title="Send automatically"
            body="Upload as soon as the desktop is reachable. Turn off to send manually from the queue."
            value={prefs.autoUpload}
            onChange={(v) => setPrefs({ ...prefs, autoUpload: v })}
          />
          <LinkRow icon="send" accent="green" title={`Send now${waiting ? ` (${waiting})` : ""}`} detail={waiting ? "Try sending everything waiting" : "Nothing waiting"} onPress={() => retryNow()} disabled={!waiting} last />
        </Group>

        <Group title="Notifications and security">
          <ToggleRow
            icon="bell"
            accent="pink"
            title="Tell me when the desktop decides"
            body="A notification when something you sent is approved or discarded, while Spendly is in the background."
            value={prefs.notify}
            onChange={async (v) => {
              if (v && !(await enableNotifications())) {
                Alert.alert("Notifications are off", "Allow notifications for Spendly in your phone's settings, then try again.");
                return;
              }
              setPrefs({ ...prefs, notify: v });
            }}
          />
          <ToggleRow
            icon="lock"
            accent="violet"
            title="Lock Spendly"
            body="Ask for your fingerprint, face or phone PIN when opening the app."
            value={prefs.appLock}
            last
            onChange={async (v) => {
              if (v) {
                if (!(await canUseAppLock())) {
                  Alert.alert("No screen lock", "Set up a fingerprint, face unlock or PIN on this phone first.");
                  return;
                }
                const ok = await LocalAuthentication.authenticateAsync({ promptMessage: "Confirm to turn on the app lock" });
                if (!ok.success) return;
              }
              setPrefs({ ...prefs, appLock: v });
            }}
          />
        </Group>

        <Group title="Connection">
          <LinkRow icon="maximize" accent="blue" title="Scan a new pairing code" detail="If the desktop's address changed or you switched computers" onPress={() => navigation.navigate("QRScanner")} last={!info} />
          {info && <LinkRow icon="log-out" accent="coral" title="Disconnect" detail="Forget this desktop" onPress={disconnect} danger last />}
        </Group>

        <Notice tone="info">
          Receipts travel only over your local Wi-Fi to your own computer, never through the internet. Use trusted networks; traffic on the local network isn't encrypted yet.
        </Notice>

        <T size={12} color="textMuted" style={{ textAlign: "center" }}>
          {`Spendly companion v${Constants.expoConfig?.version ?? "0.1.0"}`}
        </T>
      </ScrollView>
    </SafeAreaView>
  );
}

function HeroKV({ k, v }: { k: string; v: string }) {
  return (
    <View style={{ gap: 1 }}>
      <T size={11} style={{ color: "rgba(255,255,255,0.7)" }}>
        {k}
      </T>
      <T size={13} weight="600" style={{ color: "#FFFFFF" }}>
        {v}
      </T>
    </View>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ gap: space.sm }}>
      <T size={13} weight="700" color="textMuted" style={{ marginLeft: 4 }}>
        {title}
      </T>
      <View style={{ backgroundColor: c.card, borderRadius: radius.lg, paddingHorizontal: space.lg, ...elevation(c, 1) }}>{children}</View>
    </View>
  );
}

function RowIcon({ icon, accent }: { icon: IconName; accent: Accent }) {
  const c = useColors();
  return (
    <View style={{ width: 38, height: 38, borderRadius: 12, backgroundColor: c[`${accent}Soft`], alignItems: "center", justifyContent: "center" }}>
      <Feather name={icon} size={18} color={c[accent]} />
    </View>
  );
}

function LinkRow({ icon, accent, title, detail, onPress, last, danger, disabled }: { icon: IconName; accent: Accent; title: string; detail?: string; onPress: () => void; last?: boolean; danger?: boolean; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: c.muted, opacity: disabled ? 0.45 : pressed ? 0.6 : 1 })}
    >
      <RowIcon icon={icon} accent={accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <T weight="600" color={danger ? "destructive" : "text"}>
          {title}
        </T>
        {detail && (
          <T size={12} color="textMuted">
            {detail}
          </T>
        )}
      </View>
      <Feather name="chevron-right" size={18} color={c.textMuted} />
    </Pressable>
  );
}

function ToggleRow({ icon, accent, title, body, value, onChange, last }: { icon: IconName; accent: Accent; title: string; body: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: c.muted }}>
      <RowIcon icon={icon} accent={accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <T weight="600">{title}</T>
        <T size={12} color="textMuted">
          {body}
        </T>
      </View>
      <Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ true: c.brand, false: c.border }} thumbColor="#FFFFFF" />
    </View>
  );
}
