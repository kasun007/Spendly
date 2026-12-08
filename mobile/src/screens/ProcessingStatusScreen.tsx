import { Feather } from "@expo/vector-icons";
import { useEffect } from "react";
import { Image, View } from "react-native";
import { STAGE_ORDER, type ReceiptStage } from "../../../shared/src/mobile-api";
import { Button, Card, Notice, ProgressBar, QueueBadge, Row, Screen, STAGE_LABEL, T } from "../components/ui";
import { formatDate, formatMoney, timeAgo } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/**
 * Screen 7: follow one receipt from the phone to the desktop: local queue state, upload
 * progress, then the desktop's processing stages pushed over WebSocket, and finally what
 * was extracted and whether it was saved.
 */
export function ProcessingStatusScreen({ navigation, route }: RootScreen<"ProcessingStatus">) {
  const c = useColors();
  const conn = useConnection();
  const { items, progress, retryNow } = useQueue();
  const local = items.find((i) => i.uploadId === route.params.uploadId);
  const receiptId = route.params.receiptId ?? (local?.kind === "receipt" ? local.receiptId : null);
  const receipt = receiptId ? conn.receipts[receiptId] : Object.values(conn.receipts).find((r) => r.uploadId === route.params.uploadId);

  // Fetch the latest state once (WebSocket keeps it fresh afterwards).
  useEffect(() => {
    if (!receiptId || !conn.client) return;
    void conn.client.receipt(receiptId).then((r) => r.body && conn.rememberReceipt(r.body));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receiptId, conn.client]);

  if (local?.kind === "quick") {
    const q = local.serverId ? conn.quick[local.serverId] : undefined;
    return (
      <Screen>
        <Card>
          <T size={13} color="textMuted">
            Quick expense
          </T>
          <T size={26} weight="600">
            {formatMoney(local.body.amountMinor, local.body.currency)}
          </T>
          <T>{local.body.vendor}</T>
          <T size={13} color="textMuted">
            {formatDate(local.body.date)} · {local.body.paymentMethod}
          </T>
        </Card>
        <Card>
          <Row style={{ justifyContent: "space-between" }}>
            <T weight="600">Status</T>
            <QueueBadge state={local.state} />
          </Row>
          <T color="textMuted" size={14}>
            {local.state !== "acknowledged"
              ? "Waiting to reach your desktop."
              : q?.status === "accepted"
                ? `Saved on the desktop as ${q.expenseNumber}.`
                : q?.status === "discarded"
                  ? "Discarded on the desktop."
                  : "Saved as a draft on your desktop. Review it in Expenses › Drafts."}
          </T>
        </Card>
      </Screen>
    );
  }

  const stage: ReceiptStage | null = receipt?.stage ?? null;
  const reachedIndex = stage ? STAGE_ORDER.indexOf(stage === "approved" || stage === "rejected" ? "ready_for_review" : stage) : -1;

  return (
    <Screen>
      {local?.kind === "receipt" && local.fileUri && (
        <Image source={{ uri: local.fileUri }} style={{ height: 220, borderRadius: 12, backgroundColor: c.muted }} resizeMode="contain" accessibilityLabel="Receipt photo" />
      )}

      {/* Phone-side state */}
      {local && local.state !== "acknowledged" && (
        <Card>
          <Row style={{ justifyContent: "space-between" }}>
            <T weight="600">On this phone</T>
            <QueueBadge state={local.state} />
          </Row>
          {local.state === "uploading" && (
            <>
              <ProgressBar value={progress[local.uploadId] ?? 0.02} />
              <T size={12} color="textMuted">{`Uploading · ${Math.round((progress[local.uploadId] ?? 0) * 100)}%`}</T>
            </>
          )}
          {local.state === "pending_sync" && (
            <T size={14} color="textMuted">
              {conn.phase === "online" ? "Sending shortly…" : "Saved here. It’ll be sent automatically when your desktop is reachable."}
            </T>
          )}
          {local.lastError && <Notice tone={local.state === "failed" ? "danger" : "warning"}>{local.lastError}</Notice>}
          {(local.state === "failed" || local.state === "pending_sync") && <Button title="Try again now" kind="outline" icon="refresh-cw" onPress={() => retryNow(local.uploadId)} />}
        </Card>
      )}

      {/* Desktop-side timeline */}
      <Card>
        <T weight="600">On your desktop</T>
        {!receipt ? (
          <T size={14} color="textMuted">
            Not received yet.
          </T>
        ) : (
          <View style={{ gap: 10, marginTop: 4 }}>
            {STAGE_ORDER.map((s, i) => {
              const done = i < reachedIndex || (i === reachedIndex && (stage === "ready_for_review" || stage === "approved" || stage === "rejected"));
              const current = i === reachedIndex && !done;
              return (
                <Row key={s} style={{ gap: 12 }}>
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: done ? c.success : current ? c.brandSoft : c.muted,
                    }}
                  >
                    {done ? <Feather name="check" size={13} color="#fff" /> : current ? <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.brand }} /> : null}
                  </View>
                  <T size={14} color={done || current ? "text" : "textMuted"} weight={current ? "600" : "400"}>
                    {STAGE_LABEL[s]}
                  </T>
                </Row>
              );
            })}
            {stage === "approved" && <Notice tone="info">{`Saved on your desktop as ${receipt.expenseNumber ?? "an expense"}.`}</Notice>}
            {stage === "rejected" && <Notice tone="danger">Rejected on the desktop. The original stays in its receipt history for 30 days.</Notice>}
            {stage === "failed" && <Notice tone="danger">{receipt.stageDetail ?? "Processing failed. Open it on the desktop to enter details by hand."}</Notice>}
            {receipt.stageDetail && stage !== "failed" && (
              <T size={12} color="textMuted">
                {receipt.stageDetail}
              </T>
            )}
          </View>
        )}
      </Card>

      {receipt?.extracted && (
        <Card>
          <T weight="600">What the desktop read</T>
          <Detail label="Vendor" value={receipt.extracted.vendor} />
          <Detail label="Date" value={receipt.extracted.date ? formatDate(receipt.extracted.date) : null} />
          <Detail
            label="Total"
            value={receipt.extracted.totalMinor != null ? formatMoney(receipt.extracted.totalMinor, receipt.extracted.currency) : null}
          />
          <T size={12} color="textMuted">
            {`Confidence ${Math.round(receipt.extracted.confidence * 100)}%. You confirm the details on the desktop.`}
          </T>
        </Card>
      )}

      {receipt && (
        <T size={12} color="textMuted" style={{ textAlign: "center" }}>
          {`Received ${timeAgo(receipt.receivedAt)} · updated ${timeAgo(receipt.updatedAt)}`}
        </T>
      )}

      <Button title="Scan another receipt" icon="camera" kind="brand" onPress={() => navigation.replace("Camera")} style={{ marginTop: space.sm }} />
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <Row style={{ justifyContent: "space-between" }}>
      <T color="textMuted">{label}</T>
      <T color={value ? "text" : "warning"}>{value ?? "Not found"}</T>
    </Row>
  );
}
