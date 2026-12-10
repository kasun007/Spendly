//! Spendly desktop core.
//!
//! The UI still runs on a typed mock API for expenses (`src/lib/api.mock.ts`); the SQLite
//! ledger and receipt pipeline land in M2/M3 (docs/design.md §4–§5). Until then, expenses the
//! user creates or approves are kept durable by the interim `ledger` store.
//! The mobile companion server is real: see `mobile/` and docs/mobile-companion.md.

pub mod exports;
pub mod ledger;
pub mod mobile;

use std::sync::Arc;

use mobile::{
    types::{MobileServerInfo, PairedDevice, PairingQr},
    AppState, Inbox, MobileController, UploadHistoryItem,
};
use serde::Serialize;
use tauri::{Emitter, Manager, State};

type Ctl<'a> = State<'a, Arc<MobileController>>;

#[tauri::command]
async fn mobile_info(c: Ctl<'_>) -> Result<MobileServerInfo, String> {
    Ok(c.info().await)
}

#[tauri::command]
async fn mobile_enable(c: Ctl<'_>) -> Result<MobileServerInfo, String> {
    let info = c.start(None, false).await?;
    remember_enabled(&c, true);
    Ok(info)
}

#[tauri::command]
async fn mobile_disable(c: Ctl<'_>) -> Result<MobileServerInfo, String> {
    remember_enabled(&c, false);
    Ok(c.stop().await)
}

/// Remember the on/off choice so mobile connectivity comes back after the app restarts.
const SERVER_ENABLED_KEY: &str = "server_enabled";
fn remember_enabled(c: &MobileController, on: bool) {
    if let Err(e) = c.state.store.meta_set(SERVER_ENABLED_KEY, if on { "1" } else { "0" }) {
        eprintln!("[spendly mobile] couldn't save connectivity setting: {e}");
    }
}

#[tauri::command]
async fn mobile_new_pairing(c: Ctl<'_>) -> Result<PairingQr, String> {
    c.new_pairing().await
}

#[tauri::command]
fn mobile_devices(c: Ctl<'_>) -> Result<Vec<PairedDevice>, String> {
    c.devices()
}

#[tauri::command]
fn mobile_revoke(c: Ctl<'_>, device_id: String) -> Result<bool, String> {
    c.revoke(&device_id)
}

#[tauri::command]
fn mobile_uploads(c: Ctl<'_>, limit: Option<u32>) -> Result<Vec<UploadHistoryItem>, String> {
    c.uploads(limit.unwrap_or(100).min(500))
}

#[tauri::command]
fn mobile_inbox(c: Ctl<'_>) -> Result<Inbox, String> {
    c.inbox()
}

#[tauri::command]
fn mobile_receipts_extracted(c: Ctl<'_>, ids: Vec<String>) -> Result<std::collections::HashMap<String, mobile::types::ExtractedSummary>, String> {
    c.receipts_extracted(&ids)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ReceiptImages {
    original: String,
    enhanced: Option<String>,
}

#[tauri::command]
fn mobile_receipt_images(c: Ctl<'_>, id: String) -> Result<ReceiptImages, String> {
    let (original, enhanced) = c.receipt_images(&id)?;
    Ok(ReceiptImages { original, enhanced })
}

#[tauri::command]
fn mobile_resolve_receipt(c: Ctl<'_>, id: String, approved: bool, expense_number: Option<String>) -> Result<(), String> {
    c.resolve_receipt(&id, approved, expense_number.as_deref())
}

#[tauri::command]
fn mobile_reopen_receipt(c: Ctl<'_>, id: String) -> Result<(), String> {
    c.reopen_receipt(&id)
}

/// The UI sends its current categories and vendors so paired phones offer the same ones.
#[tauri::command]
fn mobile_set_reference(c: Ctl<'_>, categories: Vec<mobile::types::Category>, vendors: Vec<mobile::types::Vendor>) {
    c.state.set_reference(categories, vendors);
}

/// Import receipt files dropped onto the window (real paths from the webview).
#[tauri::command]
async fn import_receipt_paths(c: Ctl<'_>, paths: Vec<String>) -> Result<Vec<Result<mobile::types::ReceiptSummary, String>>, String> {
    let mut out = Vec::new();
    for p in paths {
        let name = std::path::Path::new(&p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        out.push(match tokio::fs::read(&p).await {
            Ok(bytes) => c.import_receipt(bytes, &name).await,
            Err(e) => Err(format!("Couldn't read {name}: {e}")),
        });
    }
    Ok(out)
}

/// Import a receipt from bytes (pasted image or the file picker).
#[tauri::command]
async fn import_receipt_bytes(c: Ctl<'_>, name: String, base64: String) -> Result<mobile::types::ReceiptSummary, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(|e| e.to_string())?;
    c.import_receipt(bytes, &name).await
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct OcrInfo {
    installed: bool,
    languages: Vec<String>,
    read_sinhala: bool,
}

#[tauri::command]
fn ocr_info(c: Ctl<'_>) -> OcrInfo {
    OcrInfo {
        installed: c.state.tesseract.is_some(),
        languages: c.state.tesseract_langs.as_ref().clone(),
        read_sinhala: c.state.read_sinhala.load(std::sync::atomic::Ordering::Relaxed),
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AiStatus {
    enabled: bool,
    has_key: bool,
}

#[tauri::command]
fn ai_status(c: Ctl<'_>) -> AiStatus {
    AiStatus { enabled: c.state.ai_assist.load(std::sync::atomic::Ordering::Relaxed), has_key: mobile::ai::api_key().is_some() }
}

/// Save the key to the OS keychain after checking it with a tiny request.
#[tauri::command]
async fn ai_set_key(key: String) -> Result<(), String> {
    mobile::ai::read_receipt(key.trim(), "SHOP\nTOTAL 100.00").await.map_err(|e| {
        if e.contains("rejected") { "The Claude API rejected this key.".to_string() } else { e }
    })?;
    mobile::ai::set_api_key(&key)
}

#[tauri::command]
fn ai_clear_key(c: Ctl<'_>) -> Result<(), String> {
    c.state.set_ai_assist(false);
    mobile::ai::clear_api_key()
}

#[tauri::command]
fn ai_set_enabled(c: Ctl<'_>, on: bool) -> Result<(), String> {
    if on && mobile::ai::api_key().is_none() {
        return Err("Add an API key first.".into());
    }
    c.state.set_ai_assist(on);
    Ok(())
}

#[tauri::command]
fn set_read_sinhala(c: Ctl<'_>, on: bool) {
    c.state.set_read_sinhala(on);
}

#[tauri::command]
fn mobile_resolve_income(c: Ctl<'_>, id: String, accepted: bool) -> Result<(), String> {
    c.resolve_income(&id, accepted)
}

#[tauri::command]
fn mobile_projects(c: Ctl<'_>) -> Result<Vec<mobile::ProjectDetail>, String> {
    c.projects()
}

#[tauri::command]
fn mobile_resolve_quick(c: Ctl<'_>, id: String, accepted: bool, expense_number: Option<String>) -> Result<(), String> {
    c.resolve_quick(&id, accepted, expense_number.as_deref())
}

/* ---------- Interim ledger ---------- */

type LedgerState<'a> = State<'a, Arc<ledger::Ledger>>;

#[tauri::command]
fn ledger_list(l: LedgerState<'_>, kind: String) -> Result<Vec<serde_json::Value>, String> {
    l.list(&kind)
}

#[tauri::command]
fn ledger_put(l: LedgerState<'_>, c: Ctl<'_>, kind: String, records: Vec<serde_json::Value>) -> Result<(), String> {
    l.put(&kind, &records)?;
    data_changed(&c);
    Ok(())
}

/// Tell connected phones that desktop data changed, so they refresh right away.
fn data_changed(c: &MobileController) {
    let _ = c.state.events.send(mobile::types::MobileEvent::DataChanged);
}

#[tauri::command]
fn ledger_delete(l: LedgerState<'_>, c: Ctl<'_>, kind: String, ids: Vec<String>) -> Result<usize, String> {
    let n = l.delete(&kind, &ids)?;
    data_changed(&c);
    Ok(n)
}

#[tauri::command]
fn ledger_next_number(l: LedgerState<'_>, floor: i64) -> Result<i64, String> {
    l.next_number(floor).map_err(|e| e.to_string())
}

#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct LedgerSnapshot {
    records: std::collections::BTreeMap<String, Vec<serde_json::Value>>,
    next_number: i64,
}

#[tauri::command]
fn ledger_snapshot(l: LedgerState<'_>) -> Result<LedgerSnapshot, String> {
    let (records, next_number) = l.snapshot()?;
    Ok(LedgerSnapshot { records, next_number })
}

#[tauri::command]
fn ledger_restore(l: LedgerState<'_>, c: Ctl<'_>, snapshot: LedgerSnapshot) -> Result<usize, String> {
    let n = l.restore(&snapshot.records, snapshot.next_number)?;
    data_changed(&c);
    Ok(n)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AutoBackups {
    folder: String,
    /// Newest backup's date (YYYY-MM-DD), if any.
    latest: Option<String>,
    count: usize,
}

fn backups_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map(|d| d.join("backups")).map_err(|e| e.to_string())
}

#[tauri::command]
fn auto_backups(app: tauri::AppHandle) -> Result<AutoBackups, String> {
    let dir = backups_dir(&app)?;
    let names = exports::list_backups(&dir).map_err(|e| e.to_string())?;
    let latest = names.last().map(|n| n.trim_start_matches("spendly-backup-").trim_end_matches(".json").to_string());
    Ok(AutoBackups { folder: dir.to_string_lossy().into_owned(), latest, count: names.len() })
}

/// Save today's automatic backup (the UI builds the JSON, including settings) and keep 7 (NFR-09).
#[tauri::command]
fn save_auto_backup(app: tauri::AppHandle, today: String, json: String) -> Result<String, String> {
    if !today.chars().all(|c| c.is_ascii_digit() || c == '-') || today.len() != 10 {
        return Err("Invalid date.".into());
    }
    exports::write_daily_backup(&backups_dir(&app)?, &today, &json, 7).map(|p| p.to_string_lossy().into_owned()).map_err(|e| e.to_string())
}

/// Where Spendly keeps its data on this computer.
#[tauri::command]
fn data_folder(app: tauri::AppHandle) -> Result<String, String> {
    app.path().app_data_dir().map(|p| p.to_string_lossy().into_owned()).map_err(|e| e.to_string())
}

/* ---------- Exports ---------- */

/// Save an export (CSV, PDF) into the user's Downloads folder without overwriting anything.
/// Returns the full path. The webview can't do this itself: blob downloads are unreliable there.
#[tauri::command]
fn save_export(app: tauri::AppHandle, file_name: String, base64: String) -> Result<String, String> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(base64).map_err(|e| e.to_string())?;
    let dir = app.path().download_dir().map_err(|e| e.to_string())?;
    let path = exports::unique_path(&dir, &exports::safe_file_name(&file_name));
    std::fs::write(&path, bytes).map_err(|e| format!("Couldn't save {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn reveal_export(app: tauri::AppHandle, path: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().reveal_item_in_dir(path).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_os::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let ledger = Arc::new(ledger::Ledger::open(&data_dir.join("ledger.db"))?);
            app.manage(ledger.clone());
            let dir = data_dir.join("mobile");
            let mut state = AppState::open(&dir, env!("CARGO_PKG_VERSION"))?;
            state.ledger = Some(ledger);
            let controller = Arc::new(MobileController::new(state));

            // Forward server events to the UI so the Mobile Devices page and review queue update live.
            let mut rx = controller.state.events.subscribe();
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                use tokio::sync::broadcast::error::RecvError;
                loop {
                    match rx.recv().await {
                        Ok(ev) => {
                            let _ = handle.emit("mobile://event", &ev);
                        }
                        Err(RecvError::Lagged(_)) => continue,
                        Err(RecvError::Closed) => break,
                    }
                }
            });

            // Finish receipts interrupted by the last shutdown, then restore connectivity if it was on.
            let enabled = controller.state.store.meta_get(SERVER_ENABLED_KEY).ok().flatten().as_deref() == Some("1");
            let c = controller.clone();
            tauri::async_runtime::spawn(async move {
                c.resume_interrupted();
                if enabled {
                    // On failure (e.g. no network yet) the error shows on the Mobile Devices page.
                    let _ = c.start(None, false).await;
                }
            });

            app.manage(controller);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            mobile_info,
            mobile_enable,
            mobile_disable,
            mobile_new_pairing,
            mobile_devices,
            mobile_revoke,
            mobile_uploads,
            mobile_inbox,
            mobile_receipts_extracted,
            mobile_receipt_images,
            mobile_resolve_receipt,
            mobile_reopen_receipt,
            mobile_resolve_quick,
            mobile_projects,
            mobile_set_reference,
            mobile_resolve_income,
            import_receipt_paths,
            import_receipt_bytes,
            ocr_info,
            set_read_sinhala,
            ai_status,
            ai_set_key,
            ai_clear_key,
            ai_set_enabled,
            ledger_list,
            ledger_put,
            ledger_delete,
            ledger_next_number,
            save_export,
            reveal_export,
            ledger_snapshot,
            ledger_restore,
            data_folder,
            auto_backups,
            save_auto_backup,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Spendly");
}
