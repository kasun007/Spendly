//! Spendly desktop core.
//!
//! M1 ships the UI against a typed mock API in the frontend (`src/lib/api.mock.ts`).
//! Database, receipt pipeline and the real Tauri commands land in M2/M3
//! (see docs/design.md §4–§5).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .run(tauri::generate_context!())
        .expect("error while running Spendly");
}
