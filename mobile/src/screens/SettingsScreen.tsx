import Constants from "expo-constants";
import * as LocalAuthentication from "expo-local-authentication";
import { canUseAppLock } from "../components/LockGate";
import { enableNotifications } from "../lib/notifications";
import { Alert, Switch, View } from "react-native";
import { Button, Card, ConnectionPill, Notice, Row, Screen, T } from "../components/ui";
import { formatDate } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { space, useColors } from "../lib/theme";
import type { TabScreen } from "../navigation";

/** Screen 10: desktop details, upload preferences, re-pair and disconnect. */
export function SettingsScreen({ navigation }: TabScreen<"Settings">) {
  const c = useColors();
  const conn = useConnection();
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
    <Screen>
      <Card>
        <T size={13} weight="600" color="textMuted">
          DESKTOP
        </T>
        {info ? (
          <>
            <T size={18} weight="600">
              {info.desktopName}
            </T>
            <ConnectionPill phase={conn.phase} name={info.desktopName} />
            <View style={{ gap: 6, marginTop: space.sm }}>
              <KV k="Address" v={`${info.activeHost}:${info.port}`} />
              <KV k="Paired" v={formatDate(info.pairedAt.slice(0, 10))} />
              {conn.status && <KV k="Desktop app" v={`v${conn.status.appVersion}`} />}
              {conn.status && <KV k="Text recognition" v={conn.status.ocrAvailable ? "On" : "Not installed"} />}
              {conn.status && <KV k="Waiting for review" v={String(conn.status.pendingReview)} />}
            </View>
          </>
        ) : (
          <T color="textMuted">Not paired.</T>
        )}
      </Card>

      <Card>
        <T size={13} weight="600" color="textMuted">
          UPLOADS
        </T>
        <Row style={{ justifyContent: "space-between" }}>
          <View style={{ flex: 1, paddingRight: space.md }}>
            <T weight="500">Send automatically</T>
            <T size={13} color="textMuted">
              Upload as soon as the desktop is reachable. Turn off to send manually from the queue.
            </T>
          </View>
          <Switch
            accessibilityLabel="Send automatically"
            value={prefs.autoUpload}
            onValueChange={(v) => setPrefs({ ...prefs, autoUpload: v })}
            trackColor={{ true: c.brand, false: c.border }}
          />
        </Row>
        <Button title={`Send now${waiting ? ` (${waiting})` : ""}`} kind="outline" icon="upload-cloud" onPress={() => retryNow()} disabled={!waiting} />
      </Card>

      <Card>
        <T size={13} weight="600" color="textMuted">
          NOTIFICATIONS AND SECURITY
        </T>
        <Row style={{ justifyContent: "space-between" }}>
          <View style={{ flex: 1, paddingRight: space.md }}>
            <T weight="500">Tell me when the desktop decides</T>
            <T size={13} color="textMuted">
              A notification when something you sent is approved or discarded, while Spendly is in the background.
            </T>
          </View>
          <Switch
            accessibilityLabel="Notifications for approvals"
            value={prefs.notify}
            onValueChange={async (v) => {
              if (v && !(await enableNotifications())) {
                Alert.alert("Notifications are off", "Allow notifications for Spendly in your phone's settings, then try again.");
                return;
              }
              setPrefs({ ...prefs, notify: v });
            }}
            trackColor={{ true: c.brand, false: c.border }}
          />
        </Row>
        <Row style={{ justifyContent: "space-between" }}>
          <View style={{ flex: 1, paddingRight: space.md }}>
            <T weight="500">Lock Spendly</T>
            <T size={13} color="textMuted">
              Ask for your fingerprint, face or phone PIN when opening the app.
            </T>
          </View>
          <Switch
            accessibilityLabel="Lock Spendly"
            value={prefs.appLock}
            onValueChange={async (v) => {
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
            trackColor={{ true: c.brand, false: c.border }}
          />
        </Row>
      </Card>

      <Card>
        <T size={13} weight="600" color="textMuted">
          CONNECTION
        </T>
        <Button title="Scan a new pairing code" kind="outline" icon="maximize" onPress={() => navigation.navigate("QRScanner")} />
        <T size={12} color="textMuted">
          Use this if the desktop’s network address changed or you switched computers.
        </T>
        {info && <Button title="Disconnect" kind="danger" icon="log-out" onPress={disconnect} />}
      </Card>

      <Notice tone="info">
        Receipts travel only over your local Wi-Fi to your own computer, never through the internet. Use trusted networks; traffic on
        the local network isn't encrypted yet.
      </Notice>

      <T size={12} color="textMuted" style={{ textAlign: "center" }}>
        {`Spendly companion v${Constants.expoConfig?.version ?? "0.1.0"}`}
      </T>
    </Screen>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <T color="textMuted">{k}</T>
      <T>{v}</T>
    </Row>
  );
}
