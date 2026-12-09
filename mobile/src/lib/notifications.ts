import * as Notifications from "expo-notifications";
import { AppState, Platform } from "react-native";
import { storage } from "./storage";

/**
 * Local notifications when the desktop approves or discards something from this phone.
 * They're shown only while the app is in the background (in the foreground the screen updates
 * live) and only after the user turns them on in Settings. Nothing goes through a push service:
 * the decision arrives over the same Wi-Fi connection.
 */
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function enableNotifications(): Promise<boolean> {
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync("decisions", { name: "Approvals from your desktop", importance: Notifications.AndroidImportance.DEFAULT });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

export async function notifyDecision(approved: boolean, what: string, expenseNumber: string | null) {
  try {
    if (AppState.currentState === "active") return;
    const prefs = await storage.getPrefs();
    if (!prefs.notify) return;
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    await Notifications.scheduleNotificationAsync({
      content: {
        title: approved ? "Approved on your desktop" : "Discarded on your desktop",
        body: approved && expenseNumber ? `${what} · saved as ${expenseNumber}` : what,
        ...(Platform.OS === "android" ? { channelId: "decisions" } : {}),
      },
      trigger: null,
    });
  } catch {
    /* notifications are best-effort */
  }
}
