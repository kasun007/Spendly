import { Feather } from "@expo/vector-icons";
import { View } from "react-native";
import { Logo } from "../components/BrandSplash";
import { Button, Card, ConnectionPill, Notice, Row, Screen, T } from "../components/ui";
import { timeAgo } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Screen 1: pairing state and connection health. First screen when the phone isn't paired. */
export function ConnectionScreen({ navigation }: RootScreen<"Connection">) {
  const c = useColors();
  const conn = useConnection();
  const { items } = useQueue();
  const waiting = items.filter((i) => i.state === "pending_sync" || i.state === "failed").length;
  const paired = !!conn.connection;

  return (
    <Screen>
      <View style={{ alignItems: "center", gap: space.md, paddingTop: space.xl }}>
        {paired ? (
          <View style={{ width: 72, height: 72, borderRadius: 18, backgroundColor: c.brandSoft, alignItems: "center", justifyContent: "center" }}>
            <Feather name="monitor" size={32} color={c.brand} />
          </View>
        ) : (
          <Logo width={200} />
        )}
        <T size={24} weight="600" style={{ textAlign: "center" }}>
          {paired ? conn.connection!.desktopName : "Connect to your desktop"}
        </T>
        <T size={15} color="textMuted" style={{ textAlign: "center" }}>
          {paired
            ? "Receipts you capture are sent to this computer over Wi-Fi. You review and save them there."
            : "Spendly on your phone captures receipts and sends them to the Spendly desktop app on the same Wi-Fi network."}
        </T>
        {paired && <ConnectionPill phase={conn.phase} name={conn.connection!.desktopName} />}
      </View>

      {conn.lastError && <Notice tone={conn.phase === "revoked" ? "danger" : "warning"}>{conn.lastError}</Notice>}

      {paired ? (
        <>
          <Card>
            <Row style={{ justifyContent: "space-between" }}>
              <T color="textMuted">Address</T>
              <T>{`${conn.connection!.activeHost}:${conn.connection!.port}`}</T>
            </Row>
            <Row style={{ justifyContent: "space-between" }}>
              <T color="textMuted">Paired</T>
              <T>{timeAgo(conn.connection!.pairedAt)}</T>
            </Row>
            <Row style={{ justifyContent: "space-between" }}>
              <T color="textMuted">Waiting to send</T>
              <T>{String(waiting)}</T>
            </Row>
          </Card>
          {conn.phase !== "online" && <Button title="Try to connect now" icon="refresh-cw" kind="outline" onPress={conn.reconnect} />}
          <Button title="Continue" onPress={() => navigation.replace("Tabs")} />
        </>
      ) : (
        <>
          <Card>
            {[
              ["wifi", "Put this phone on the same Wi-Fi as your computer."],
              ["monitor", "On the desktop, open Mobile Devices and turn on mobile connectivity."],
              ["maximize", "Tap Pair with desktop and scan the QR code shown there."],
            ].map(([icon, text], i) => (
              <Row key={i} style={{ alignItems: "flex-start", paddingVertical: 4 }}>
                <Feather name={icon as "wifi"} size={18} color={c.brand} style={{ marginTop: 2 }} />
                <T style={{ flex: 1 }}>{text}</T>
              </Row>
            ))}
          </Card>
          <Button title="Pair with desktop" icon="maximize" kind="brand" onPress={() => navigation.navigate("QRScanner")} />
          {waiting > 0 && (
            <Notice tone="info">{`${waiting} item${waiting === 1 ? "" : "s"} saved on this phone will be sent after you pair.`}</Notice>
          )}
        </>
      )}
    </Screen>
  );
}
