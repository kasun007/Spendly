# Spendly

Offline-first desktop expense tracker with receipt scanning. Built with Tauri v2, React, TypeScript, Tailwind CSS v4 and shadcn/ui.

## Docs

- [Requirements](docs/requirements.md)
- [Technical design](docs/design.md)
- [UI design spec](docs/design-spec.md)

## Development

Prerequisites: Node 20+, Rust (stable), and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS.

```bash
npm install
npm run tauri dev     # desktop app with hot reload
npm run dev           # UI only, in the browser at http://localhost:1420
npm run typecheck
npm test
npm run tauri build   # installers
```

In milestone M1, the UI runs on typed sample data (`src/lib/api.mock.ts`). The real Tauri commands arrive in M2.
