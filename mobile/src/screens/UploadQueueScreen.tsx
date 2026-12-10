import { Alert, Image, Pressable, View } from "react-native";
import { Button, Card, EmptyState, IconBubble, Notice, ProgressBar, QueueBadge, Row, Screen, T } from "../components/ui";
import { isEditable, formatMoney, timeAgo, type QueueItem } from "../lib/core";
import { useConnection } from "../lib/connection";
import { useQueue } from "../lib/queue";
import { space, useColors } from "../lib/theme";
import type { RootScreen } from "../navigation";

/** Screen 6: everything captured on this phone that hasn't been confirmed by the desktop yet. */
export function UploadQueueScreen({ navigation }: RootScreen<"Queue">) {
  const conn = useConnection();
  const { items, progress, retryNow, discard, prefs } = useQueue();
  const open = items.filter((i) => i.state !== "acknowledged");
  const sentToday = items.filter((i) => i.state === "acknowledged" && Date.now() - Date.parse(i.capturedAt) < 86_400_000).length;

  const confirmDiscard = (item: QueueItem) =>
    Alert.alert(
      "Delete from this phone?",
      item.kind === "receipt"
        ? "This photo hasn't reached your desktop yet. Deleting it removes it permanently."
        : item.kind === "project"
          ? "These project details haven't reached your desktop yet. Push the project again to resend them."
          : "This expense hasn't reached your desktop yet. Deleting it removes it permanently.",
      [
        { text: "Keep", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: () => discard(item.uploadId) },
      ],
    );

  return (
    <Screen>
      {conn.phase !== "online" && open.length > 0 && (
        <Notice tone="warning">
          {conn.phase === "unpaired" || conn.phase === "revoked"
            ? "Pair with your desktop to send these."
            : "Pending sync: your desktop isn’t reachable. Items are kept on this phone and retried automatically."}
        </Notice>
      )}
      {!prefs.autoUpload && <Notice tone="info">Automatic upload is off in Settings. Tap “Send now” to upload.</Notice>}

      {open.length === 0 ? (
        <Card>
          <EmptyState
            accent="green"
            icon="check-circle"
            title="Everything is on your desktop"
            body={sentToday ? `${sentToday} item${sentToday === 1 ? "" : "s"} sent in the last 24 hours.` : "Captured receipts wait here until your desktop confirms it has them."}
          />
        </Card>
      ) : (
        <>
          <Button title={`Send now (${open.length})`} icon="upload-cloud" kind="outline" onPress={() => retryNow()} />
          {open.map((item) => (
            <QueueRow
              key={item.uploadId}
              item={item}
              progress={progress[item.uploadId]}
              onOpen={() => {
                if (item.kind === "quick" && isEditable(item)) navigation.navigate("QuickExpense", { editId: item.uploadId });
                else if (item.kind === "income" && isEditable(item)) navigation.navigate("AddIncome", { editId: item.uploadId });
                else if (item.kind === "receipt") navigation.navigate("ProcessingStatus", { uploadId: item.uploadId });
              }}
              onRetry={() => retryNow(item.uploadId)}
              onDiscard={() => confirmDiscard(item)}
            />
          ))}
        </>
      )}
    </Screen>
  );
}

function QueueRow({
  item,
  progress,
  onOpen,
  onRetry,
  onDiscard,
}: {
  item: QueueItem;
  progress?: number;
  onOpen: () => void;
  onRetry: () => void;
  onDiscard: () => void;
}) {
  const c = useColors();
  const title =
    item.kind === "receipt"
      ? (item.note ?? "Receipt photo")
      : item.kind === "project"
        ? `Project: ${item.body.name}`
        : item.kind === "income"
          ? `Income from ${item.body.source} · ${formatMoney(item.body.amountMinor, item.body.currency)}`
          : `${item.body.vendor} · ${formatMoney(item.body.amountMinor, item.body.currency)}`;
  return (
    <Card onPress={onOpen} accessibilityLabel={title}>
      <Row style={{ alignItems: "flex-start", gap: space.md }}>
        {item.kind === "receipt" && item.fileUri ? (
          <Image source={{ uri: item.fileUri }} style={{ width: 48, height: 64, borderRadius: 6, backgroundColor: c.muted }} accessibilityIgnoresInvertColors />
        ) : (
          <View style={{ width: 48, height: 64, borderRadius: 6, backgroundColor: c.muted, alignItems: "center", justifyContent: "center" }}>
            <IconBubble
              icon={item.kind === "quick" ? "edit-3" : item.kind === "project" ? "folder" : item.kind === "income" ? "trending-up" : "file-text"}
              accent={item.kind === "quick" ? "orange" : item.kind === "project" ? "violet" : item.kind === "income" ? "green" : "blue"}
            />
          </View>
        )}
        <View style={{ flex: 1, gap: 6 }}>
          <T weight="600" numberOfLines={1}>
            {title}
          </T>
          <Row>
            <QueueBadge state={item.state} />
            <T size={12} color="textMuted">
              {item.kind === "quick"
                ? item.body.projectId
                  ? "Project expense · "
                  : "Expense · "
                : item.kind === "project"
                  ? "Project details · "
                  : item.kind === "income"
                    ? "Income · "
                    : item.attachTo
                      ? "Photo for an expense · "
                      : ""}
              {timeAgo(item.capturedAt)}
              {item.attempts > 0 ? ` · ${item.attempts} attempt${item.attempts === 1 ? "" : "s"}` : ""}
            </T>
          </Row>
          {item.state === "uploading" && <ProgressBar value={progress ?? 0.02} />}
          {item.lastError && item.state !== "uploading" && (
            <T size={12} color={item.state === "failed" ? "destructive" : "warning"}>
              {item.lastError}
            </T>
          )}
          {item.state !== "uploading" && (
            <Row style={{ gap: space.xl, marginTop: 2 }}>
              <TextButton label={item.state === "failed" ? "Try again" : "Retry now"} onPress={onRetry} />
              <TextButton label="Delete" onPress={onDiscard} danger />
            </Row>
          )}
        </View>
      </Row>
    </Card>
  );
}

function TextButton({ label, onPress, danger }: { label: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={8}>
      <T size={13} weight="600" color={danger ? "destructive" : "brand"}>
        {label}
      </T>
    </Pressable>
  );
}
