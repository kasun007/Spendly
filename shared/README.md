# shared

Source-only package used by `desktop/` and `mobile/`. There's no build step: each app imports these files through a path alias (`@shared/*`).

- `src/mobile-api.ts`: the mobile ↔ desktop API contract (v1). The Rust server in `desktop/src-tauri/src/mobile/` serialises the same shapes.
- `data/categories.json`, `data/vendors.json`: seed data. Used by the desktop sample data, embedded by the Rust server, and shown in the mobile pickers.
