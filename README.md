# Spendly

Offline-first expense tracker with receipt scanning.

| Directory | What | Stack |
|---|---|---|
| [`desktop/`](desktop) | Main app and source of truth for financial records | Tauri v2, React, TypeScript, Rust |
| [`mobile/`](mobile) | Companion app: capture receipts and quick expenses, send them to the desktop over Wi-Fi | React Native, Expo, TypeScript |
| [`shared/`](shared) | API contract types and seed data used by both apps | TypeScript, JSON |
| [`docs/`](docs) | Requirements, technical design, UI spec, mobile companion design | Markdown |

Each app has its own `node_modules` (no npm workspaces), so React Native and the desktop can use different React versions without conflicts.

## Docs

- [Requirements](docs/requirements.md)
- [Technical design](docs/design.md)
- [UI design spec](docs/design-spec.md)
- [Mobile companion design](docs/mobile-companion.md)

## Desktop

Prerequisites: Node 20+, Rust (stable), and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
cd desktop
npm install
npm run tauri dev     # desktop app with hot reload
npm run dev           # UI only, in the browser at http://localhost:1420
npm run typecheck
npm test
cargo test --manifest-path src-tauri/Cargo.toml
```

## Mobile

```bash
cd mobile
npm install
npx expo start        # scan the QR code with Expo Go on your phone
```

The phone and the computer must be on the same Wi-Fi network. In the desktop app, open **Mobile Devices**, turn on mobile connectivity, and scan the pairing QR code from the Spendly mobile app.
