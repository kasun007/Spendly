# Spendly mobile companion

React Native + Expo (SDK 58) app that captures receipts and quick expenses and sends them to the Spendly desktop app over the local Wi-Fi network. The desktop is the source of truth: everything sent from here becomes a receipt to review or a draft there. Design: [docs/mobile-companion.md](../docs/mobile-companion.md).

## Run on your phone

1. Install **Expo Go** (SDK 58) from the App Store or Google Play.
2. Start the desktop app (`cd desktop && npm run tauri dev`), open **Mobile Devices**, and turn on mobile connectivity.
3. Start the mobile dev server:
   ```bash
   cd mobile
   npm install
   npx expo start
   ```
4. Scan the QR code in the terminal with the phone's camera (iOS) or Expo Go (Android).
5. In Spendly on the phone, tap **Pair with desktop** and scan the pairing QR code on the desktop.

The phone and the computer must be on the same Wi-Fi. If pairing says the desktop can't be reached, allow Spendly through the computer's firewall on **private networks**. On iOS, also allow Expo Go to access the local network when asked.

## Screens

| Screen | File |
|---|---|
| Connection | `src/screens/ConnectionScreen.tsx` |
| QR code scanner | `src/screens/QRScannerScreen.tsx` |
| Home | `src/screens/HomeScreen.tsx` |
| Receipt camera | `src/screens/CameraScreen.tsx` |
| Preview and crop | `src/screens/PreviewScreen.tsx` |
| Upload queue | `src/screens/UploadQueueScreen.tsx` |
| Processing status | `src/screens/ProcessingStatusScreen.tsx` |
| Quick expense | `src/screens/QuickExpenseScreen.tsx` |
| History | `src/screens/HistoryScreen.tsx` |
| Settings | `src/screens/SettingsScreen.tsx` |

## How it works

- `src/lib/connection.tsx`: pairing, the authenticated WebSocket (reconnects with back-off and re-probes the desktop's addresses if its IP changes), and a cache of desktop-side statuses.
- `src/lib/queue.tsx`: the persistent offline queue. Photos are copied into the app's document folder, each item keeps one `uploadId` for its whole life (the server's idempotency key), and local files are deleted only after the desktop acknowledges them.
- `src/lib/client.ts`: the typed API client. Uploads use `expo-file-system` upload tasks for native progress.
- `src/lib/storage.ts`: the device token is kept in SecureStore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`).
- `src/lib/core.ts`: pure logic (QR validation, money, retry back-off), unit-tested.

## Checks

```bash
npm run typecheck
npm test
npx expo-doctor
```

## Limitations

- Expo Go can't browse mDNS, so the phone uses the addresses in the pairing QR code. If the desktop's IP changes and none of those addresses work, scan a new code from Settings.
- Traffic is plain HTTP on the local network (see the security notes in the design doc). Use trusted Wi-Fi.
- Store builds need `eas build`; `app.json` already includes the camera, photo library and local-network permission strings, and cleartext HTTP for LAN addresses.
