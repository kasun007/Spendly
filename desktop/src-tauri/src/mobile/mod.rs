//! Mobile companion server (docs/mobile-companion.md).
//!
//! `AppState` holds everything the HTTP handlers need and lives for the whole app session.
//! `MobileController` starts/stops the LAN server on demand and exposes desktop-side
//! operations (pairing QR, devices, revoke, inbox) to Tauri commands.

pub mod ai;
pub mod api;
pub mod error;
pub mod extract;
pub mod net;
pub mod pairing;
pub mod pipeline;
pub mod store;
pub mod summary;
pub mod types;

use std::{
    collections::HashMap,
    net::{IpAddr, Ipv4Addr, SocketAddr},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
};

use base64::Engine;
use serde::Serialize;
use tokio::{net::TcpListener, sync::broadcast, task::JoinHandle};

use pairing::Pairing;
use store::Store;
use types::*;

const CATEGORIES_JSON: &str = include_str!("../../../../shared/data/categories.json");
const VENDORS_JSON: &str = include_str!("../../../../shared/data/vendors.json");
const MDNS_SERVICE: &str = "_spendly._tcp.local.";

#[derive(Clone)]
pub struct AppState {
    pub store: Arc<Store>,
    pub pairing: Arc<Mutex<Pairing>>,
    pub events: broadcast::Sender<MobileEvent>,
    pub files_dir: PathBuf,
    pub desktop_id: String,
    pub desktop_name: String,
    pub app_version: String,
    pub tesseract: Option<PathBuf>,
    /// The desktop's categories and vendors, as last sent by the UI (starts from shared/data).
    pub categories: Arc<std::sync::RwLock<Vec<Category>>>,
    pub vendors: Arc<std::sync::RwLock<Vec<Vendor>>>,
    /// Languages the installed Tesseract knows, and whether to also read Sinhala.
    pub tesseract_langs: Arc<Vec<String>>,
    pub read_sinhala: Arc<std::sync::atomic::AtomicBool>,
    /// Optional AI assist (off by default; the API key lives in the OS keychain).
    pub ai_assist: Arc<std::sync::atomic::AtomicBool>,
    /// The desktop's saved expenses, for the phone's spending summary (None in tests/examples).
    pub ledger: Option<Arc<crate::ledger::Ledger>>,
    ws_connections: Arc<Mutex<HashMap<String, usize>>>,
}

impl AppState {
    /// The `-l` argument for Tesseract: English, plus Sinhala when chosen and installed.
    pub fn ocr_languages(&self) -> String {
        if self.read_sinhala.load(std::sync::atomic::Ordering::Relaxed) && self.tesseract_langs.iter().any(|l| l == "sin") {
            "eng+sin".into()
        } else {
            "eng".into()
        }
    }

    pub fn set_ai_assist(&self, on: bool) {
        self.ai_assist.store(on, std::sync::atomic::Ordering::Relaxed);
        let _ = self.store.meta_set("ai_assist", if on { "1" } else { "0" });
    }

    pub fn set_read_sinhala(&self, on: bool) {
        self.read_sinhala.store(on, std::sync::atomic::Ordering::Relaxed);
        let _ = self.store.meta_set("ocr_sinhala", if on { "1" } else { "0" });
    }

    pub fn categories(&self) -> Vec<Category> {
        self.categories.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn vendors(&self) -> Vec<Vendor> {
        self.vendors.read().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// Replace categories and vendors with the desktop's current ones and tell connected phones.
    pub fn set_reference(&self, categories: Vec<Category>, vendors: Vec<Vendor>) {
        let changed = {
            let mut c = self.categories.write().unwrap_or_else(|e| e.into_inner());
            let mut v = self.vendors.write().unwrap_or_else(|e| e.into_inner());
            let changed = serde_json::to_string(&*c).ok() != serde_json::to_string(&categories).ok()
                || serde_json::to_string(&*v).ok() != serde_json::to_string(&vendors).ok();
            *c = categories;
            *v = vendors;
            changed
        };
        if changed {
            let _ = self.events.send(MobileEvent::ReferenceChanged);
        }
    }

    /// Open (or create) the mobile store under `data_dir`.
    pub fn open(data_dir: &Path, app_version: &str) -> Result<Self, String> {
        std::fs::create_dir_all(data_dir.join("receipts")).map_err(|e| e.to_string())?;
        let store = Store::open(&data_dir.join("mobile.db")).map_err(|e| e.to_string())?;
        Self::with_store(store, data_dir.join("receipts"), app_version, pipeline::find_tesseract())
    }

    pub fn with_store(store: Store, files_dir: PathBuf, app_version: &str, tesseract: Option<PathBuf>) -> Result<Self, String> {
        std::fs::create_dir_all(&files_dir).map_err(|e| e.to_string())?;
        let desktop_id = store
            .meta_get_or_init("desktop_id", || uuid::Uuid::new_v4().to_string())
            .map_err(|e| e.to_string())?;
        let (events, _) = broadcast::channel(256);
        let read_sinhala = store.meta_get("ocr_sinhala").ok().flatten().as_deref() == Some("1");
        let ai_assist = store.meta_get("ai_assist").ok().flatten().as_deref() == Some("1");
        let langs = tesseract.as_deref().map(pipeline::tesseract_languages).unwrap_or_default();
        Ok(Self {
            store: Arc::new(store),
            pairing: Arc::new(Mutex::new(Pairing::default())),
            events,
            files_dir,
            desktop_id,
            desktop_name: desktop_name(),
            app_version: app_version.to_string(),
            tesseract,
            categories: Arc::new(std::sync::RwLock::new(serde_json::from_str(CATEGORIES_JSON).expect("shared/data/categories.json is valid"))),
            vendors: Arc::new(std::sync::RwLock::new(serde_json::from_str(VENDORS_JSON).expect("shared/data/vendors.json is valid"))),
            tesseract_langs: Arc::new(langs),
            read_sinhala: Arc::new(std::sync::atomic::AtomicBool::new(read_sinhala)),
            ai_assist: Arc::new(std::sync::atomic::AtomicBool::new(ai_assist)),
            ledger: None,
            ws_connections: Arc::new(Mutex::new(HashMap::new())),
        })
    }

    pub fn broadcast_receipt(&self, id: &str) {
        if let Ok(Some(r)) = self.store.get_receipt(id) {
            let _ = self.events.send(MobileEvent::Receipt { receipt: r.summary });
        }
    }

    pub(crate) fn ws_delta(&self, device_id: &str, delta: i32) {
        {
            let mut map = self.ws_connections.lock().unwrap_or_else(|e| e.into_inner());
            let n = map.entry(device_id.to_string()).or_default();
            *n = (*n as i64 + delta as i64).max(0) as usize;
            if *n == 0 {
                map.remove(device_id);
            }
        }
        let _ = self.events.send(MobileEvent::DevicesChanged);
    }

    pub fn is_connected(&self, device_id: &str) -> bool {
        self.ws_connections.lock().unwrap_or_else(|e| e.into_inner()).contains_key(device_id)
    }
}

/// Human-readable desktop name for the phone ("Kasun's MacBook Pro").
fn desktop_name() -> String {
    if let Ok(n) = std::env::var("SPENDLY_DESKTOP_NAME") {
        return n;
    }
    let run = |cmd: &str, args: &[&str]| {
        std::process::Command::new(cmd)
            .args(args)
            .output()
            .ok()
            .filter(|o| o.status.success())
            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
            .filter(|s| !s.is_empty())
    };
    #[cfg(target_os = "macos")]
    if let Some(n) = run("scutil", &["--get", "ComputerName"]) {
        return n;
    }
    run("hostname", &[])
        .map(|h| h.trim_end_matches(".local").to_string())
        .unwrap_or_else(|| "Spendly Desktop".into())
}

/* ---------- Controller ---------- */

struct Running {
    port: u16,
    addresses: Vec<Ipv4Addr>,
    shutdown: tokio::sync::watch::Sender<bool>,
    tasks: Vec<JoinHandle<()>>,
    mdns: Option<(mdns_sd::ServiceDaemon, String)>,
}

/// Uploaded receipt plus desktop-only details for the review screen.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxReceipt {
    #[serde(flatten)]
    pub receipt: ReceiptSummary,
    pub device_name: String,
    pub ocr_text: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inbox {
    pub receipts: Vec<InboxReceipt>,
    pub quick_expenses: Vec<QuickExpense>,
    pub income_drafts: Vec<QuickIncome>,
    /// Projects that have expenses waiting for approval.
    pub projects: Vec<Project>,
}

/// A phone project with every expense pushed into it, for the desktop's Projects page.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDetail {
    #[serde(flatten)]
    pub project: Project,
    pub device_name: String,
    pub expenses: Vec<QuickExpense>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadHistoryItem {
    #[serde(flatten)]
    pub receipt: ReceiptSummary,
    pub device_name: String,
}

/// Device id for receipts imported on the desktop itself.
pub const DESKTOP_DEVICE: &str = "desktop";

pub struct MobileController {
    pub state: AppState,
    running: tokio::sync::Mutex<Option<Running>>,
    last_error: Mutex<Option<String>>,
}

impl MobileController {
    pub fn new(state: AppState) -> Self {
        Self { state, running: tokio::sync::Mutex::new(None), last_error: Mutex::new(None) }
    }

    fn set_error(&self, e: Option<String>) {
        *self.last_error.lock().unwrap_or_else(|e| e.into_inner()) = e;
    }

    pub async fn info(&self) -> MobileServerInfo {
        let running = self.running.lock().await;
        MobileServerInfo {
            running: running.is_some(),
            port: running.as_ref().map(|r| r.port),
            addresses: running.as_ref().map(|r| r.addresses.iter().map(|a| a.to_string()).collect()).unwrap_or_default(),
            mdns: running.as_ref().is_some_and(|r| r.mdns.is_some()),
            ocr_available: self.state.tesseract.is_some(),
            desktop_id: self.state.desktop_id.clone(),
            desktop_name: self.state.desktop_name.clone(),
            error: self.last_error.lock().unwrap_or_else(|e| e.into_inner()).clone(),
        }
    }

    /// Start listening on every private LAN address (plus loopback for local tools).
    /// `allow_loopback_only` lets tests and the example run on machines without a LAN.
    pub async fn start(&self, preferred_port: Option<u16>, allow_loopback_only: bool) -> Result<MobileServerInfo, String> {
        {
            let mut guard = self.running.lock().await;
            if guard.is_none() {
                match self.bind_and_serve(preferred_port.unwrap_or(DEFAULT_PORT), allow_loopback_only).await {
                    Ok(r) => {
                        *guard = Some(r);
                        self.set_error(None);
                    }
                    Err(e) => {
                        self.set_error(Some(e.clone()));
                        return Err(e);
                    }
                }
            }
        }
        let _ = self.state.events.send(MobileEvent::ServerChanged);
        Ok(self.info().await)
    }

    async fn bind_and_serve(&self, preferred: u16, allow_loopback_only: bool) -> Result<Running, String> {
        let lan = net::private_ipv4_addrs();
        if lan.is_empty() && !allow_loopback_only {
            return Err("No Wi-Fi or Ethernet network found. Connect this computer to the same network as your phone.".into());
        }

        // Use the preferred port everywhere if possible, otherwise let the OS pick one free port.
        let mut port = preferred;
        let mut listeners = Vec::new();
        let mut bind_addrs: Vec<Ipv4Addr> = lan.clone();
        bind_addrs.push(Ipv4Addr::LOCALHOST);
        for (i, addr) in bind_addrs.iter().enumerate() {
            match TcpListener::bind((*addr, port)).await {
                Ok(l) => {
                    if i == 0 {
                        port = l.local_addr().map_err(|e| e.to_string())?.port();
                    }
                    listeners.push(l);
                }
                Err(e) if i == 0 && e.kind() == std::io::ErrorKind::AddrInUse => {
                    let l = TcpListener::bind((*addr, 0)).await.map_err(|e| format!("Couldn't open a port: {e}"))?;
                    port = l.local_addr().map_err(|e| e.to_string())?.port();
                    listeners.push(l);
                }
                Err(e) if *addr == Ipv4Addr::LOCALHOST => {
                    eprintln!("[spendly mobile] loopback bind skipped: {e}");
                }
                Err(e) => return Err(format!("Couldn't listen on {addr}:{port}: {e}")),
            }
        }

        let (tx, rx) = tokio::sync::watch::channel(false);
        let app = api::router(self.state.clone()).into_make_service_with_connect_info::<SocketAddr>();
        let tasks = listeners
            .into_iter()
            .map(|listener| {
                let app = app.clone();
                let mut rx = rx.clone();
                tokio::spawn(async move {
                    let shutdown = async move {
                        let _ = rx.changed().await;
                    };
                    if let Err(e) = axum::serve(listener, app).with_graceful_shutdown(shutdown).await {
                        eprintln!("[spendly mobile] server error: {e}");
                    }
                })
            })
            .collect();

        let mdns = if lan.is_empty() { None } else { self.advertise(&lan, port) };
        Ok(Running { port, addresses: lan, shutdown: tx, tasks, mdns })
    }

    fn advertise(&self, addrs: &[Ipv4Addr], port: u16) -> Option<(mdns_sd::ServiceDaemon, String)> {
        let daemon = mdns_sd::ServiceDaemon::new().map_err(|e| eprintln!("[spendly mobile] mDNS unavailable: {e}")).ok()?;
        let host: String = self
            .state
            .desktop_name
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' })
            .collect();
        let host = format!("{}-spendly.local.", host.trim_matches('-'));
        let ips: Vec<IpAddr> = addrs.iter().map(|a| IpAddr::V4(*a)).collect();
        let props = [("id", self.state.desktop_id.as_str()), ("v", "1"), ("api", API_PREFIX)];
        let info = mdns_sd::ServiceInfo::new(MDNS_SERVICE, &self.state.desktop_name, &host, &ips[..], port, &props[..])
            .map_err(|e| eprintln!("[spendly mobile] mDNS service info: {e}"))
            .ok()?;
        let fullname = info.get_fullname().to_string();
        daemon.register(info).map_err(|e| eprintln!("[spendly mobile] mDNS register: {e}")).ok()?;
        Some((daemon, fullname))
    }

    pub async fn stop(&self) -> MobileServerInfo {
        if let Some(r) = self.running.lock().await.take() {
            let _ = self.state.events.send(MobileEvent::ServerStopping);
            let _ = r.shutdown.send(true);
            if let Some((daemon, name)) = r.mdns {
                let _ = daemon.unregister(&name);
                let _ = daemon.shutdown();
            }
            for t in r.tasks {
                // Don't hang the UI if a client keeps a connection open.
                let _ = tokio::time::timeout(std::time::Duration::from_secs(3), t).await;
            }
        }
        self.state.pairing.lock().unwrap_or_else(|e| e.into_inner()).clear();
        let _ = self.state.events.send(MobileEvent::ServerChanged);
        self.info().await
    }

    /// Re-run processing for receipts interrupted by an app restart, and for photos that arrived
    /// while text recognition wasn't installed (now that it is). Call once at app start-up,
    /// independent of whether the network server is on.
    pub fn resume_interrupted(&self) {
        for stage in [ReceiptStage::Received, ReceiptStage::Enhancing, ReceiptStage::Ocr, ReceiptStage::Extracting] {
            for r in self.state.store.receipts_in_stage(stage).unwrap_or_default() {
                tokio::spawn(pipeline::process(self.state.clone(), r.id));
            }
        }
        if self.state.store.meta_get("extractor_version").ok().flatten().as_deref() != Some(extract::EXTRACTOR_VERSION) {
            pipeline::reextract_pending(&self.state);
            let _ = self.state.store.meta_set("extractor_version", extract::EXTRACTOR_VERSION);
        }
        if self.state.tesseract.is_some() {
            for r in self.state.store.receipts_in_stage(ReceiptStage::ReadyForReview).unwrap_or_default() {
                if !r.ocr_available && r.mime != "application/pdf" {
                    tokio::spawn(pipeline::process(self.state.clone(), r.id));
                }
            }
        }
    }

    pub async fn new_pairing(&self) -> Result<PairingQr, String> {
        let (port, hosts) = {
            let guard = self.running.lock().await;
            let r = guard.as_ref().ok_or("Turn on mobile connectivity first.")?;
            let mut hosts: Vec<String> = r.addresses.iter().map(|a| a.to_string()).collect();
            if hosts.is_empty() {
                hosts.push(Ipv4Addr::LOCALHOST.to_string());
            }
            (r.port, hosts)
        };
        let (code, expires) = self.state.pairing.lock().unwrap_or_else(|e| e.into_inner()).issue();
        let payload = PairingPayload {
            v: 1,
            app: "spendly".into(),
            desktop_id: self.state.desktop_id.clone(),
            name: self.state.desktop_name.clone(),
            hosts,
            port,
            code,
            expires_at: expires.to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        };
        let svg = pairing::qr_svg(&payload);
        Ok(PairingQr { payload, svg })
    }

    pub fn devices(&self) -> Result<Vec<PairedDevice>, String> {
        let mut list = self.state.store.list_devices().map_err(|e| e.to_string())?;
        for d in &mut list {
            d.connected = self.state.is_connected(&d.id);
        }
        Ok(list)
    }

    pub fn revoke(&self, device_id: &str) -> Result<bool, String> {
        let ok = self.state.store.revoke_device(device_id).map_err(|e| e.to_string())?;
        if ok {
            let _ = self.state.events.send(MobileEvent::DeviceRevoked { device_id: device_id.to_string() });
            let _ = self.state.events.send(MobileEvent::DevicesChanged);
        }
        Ok(ok)
    }

    fn device_name_of(&self, id: &str) -> String {
        if id == DESKTOP_DEVICE {
            return "this computer".into();
        }
        self.state.store.device_name(id).ok().flatten().unwrap_or_else(|| "Removed device".into())
    }

    pub fn uploads(&self, limit: u32) -> Result<Vec<UploadHistoryItem>, String> {
        let list = self.state.store.list_receipts(None, limit).map_err(|e| e.to_string())?;
        Ok(list
            .into_iter()
            .map(|r| UploadHistoryItem { device_name: self.device_name_of(&r.device_id), receipt: r })
            .collect())
    }

    /// Items waiting for a decision on the desktop.
    pub fn inbox(&self) -> Result<Inbox, String> {
        let receipts = self
            .state
            .store
            .receipts_in_stage(ReceiptStage::ReadyForReview)
            .map_err(|e| e.to_string())?
            .into_iter()
            // Photos attached to an expense are reviewed with that expense, not on their own.
            .filter(|r| r.attached_to.is_none())
            .map(|r| {
                let ocr_text = self.state.store.get_receipt(&r.id).ok().flatten().and_then(|row| row.ocr_text);
                InboxReceipt { device_name: self.device_name_of(&r.device_id), receipt: r, ocr_text }
            })
            .collect();
        let quick_expenses = self.state.store.list_quick(None, Some("draft")).map_err(|e| e.to_string())?;
        let waiting: std::collections::HashSet<(String, String)> =
            quick_expenses.iter().filter_map(|q| Some((q.device_id.clone(), q.project_id.clone()?))).collect();
        let projects = self
            .state
            .store
            .list_projects(None)
            .map_err(|e| e.to_string())?
            .into_iter()
            .filter(|p| waiting.contains(&(p.device_id.clone(), p.client_id.clone())))
            .collect();
        let income_drafts = self.state.store.list_income(None, Some("draft")).map_err(|e| e.to_string())?;
        Ok(Inbox { receipts, quick_expenses, income_drafts, projects })
    }

    /// Every project from every phone, with all of its expenses (any status).
    pub fn projects(&self) -> Result<Vec<ProjectDetail>, String> {
        let store = &self.state.store;
        store
            .list_projects(None)
            .map_err(|e| e.to_string())?
            .into_iter()
            .map(|p| {
                let expenses = store.quick_for_project(&p.device_id, &p.client_id).map_err(|e| e.to_string())?;
                Ok(ProjectDetail { device_name: self.device_name_of(&p.device_id), project: p, expenses })
            })
            .collect()
    }

    /// What was read from each receipt (any stage), e.g. to recover line items of approved receipts.
    pub fn receipts_extracted(&self, ids: &[String]) -> Result<std::collections::HashMap<String, ExtractedSummary>, String> {
        let mut out = std::collections::HashMap::new();
        for id in ids.iter().take(2000) {
            if let Some(e) = self.state.store.get_receipt(id).map_err(|e| e.to_string())?.and_then(|r| r.summary.extracted) {
                out.insert(id.clone(), e);
            }
        }
        Ok(out)
    }

    /// Original and enhanced image as data URLs for the desktop review screen.
    pub fn receipt_images(&self, id: &str) -> Result<(String, Option<String>), String> {
        let row = self.state.store.get_receipt(id).map_err(|e| e.to_string())?.ok_or("Receipt not found")?;
        let b64 = base64::engine::general_purpose::STANDARD;
        let original = std::fs::read(&row.stored_path).map_err(|e| e.to_string())?;
        let original = format!("data:{};base64,{}", row.summary.mime, b64.encode(original));
        let enhanced = row
            .enhanced_path
            .and_then(|p| std::fs::read(p).ok())
            .map(|b| format!("data:image/png;base64,{}", b64.encode(b)));
        Ok((original, enhanced))
    }

    pub fn resolve_receipt(&self, id: &str, approved: bool, expense_number: Option<&str>) -> Result<(), String> {
        self.state.store.resolve_receipt(id, approved, expense_number).map_err(|e| e.to_string())?;
        self.state.broadcast_receipt(id);
        Ok(())
    }

    pub fn reopen_receipt(&self, id: &str) -> Result<(), String> {
        self.state.store.reopen_receipt(id).map_err(|e| e.to_string())?;
        self.state.broadcast_receipt(id);
        Ok(())
    }

    pub fn resolve_quick(&self, id: &str, accepted: bool, expense_number: Option<&str>) -> Result<(), String> {
        self.state.store.resolve_quick(id, accepted, expense_number).map_err(|e| e.to_string())?;
        if let Ok(Some(q)) = self.state.store.get_quick(id) {
            // An attached photo shares the expense's fate.
            if let Some(photo) = &q.photo_id {
                let _ = self.resolve_receipt(photo, accepted, expense_number);
            }
            let _ = self.state.events.send(MobileEvent::Quick { expense: q });
        }
        Ok(())
    }

    /// Receipts added on this computer (drag and drop, paste, file picker) use the same
    /// pipeline as phone uploads, under the pseudo-device "desktop".
    pub async fn import_receipt(&self, bytes: Vec<u8>, name: &str) -> Result<ReceiptSummary, String> {
        let upload_id = format!("desktop-{}", uuid::Uuid::now_v7());
        let (r, _) = api::ingest(
            &self.state,
            api::Ingest { device_id: DESKTOP_DEVICE, upload_id: &upload_id, bytes, client_name: Some(name), note: None, captured_at: None, attach_to: None },
        )
        .await
        .map_err(|e| e.to_string())?;
        Ok(r)
    }

    pub fn resolve_income(&self, id: &str, accepted: bool) -> Result<(), String> {
        self.state.store.resolve_income(id, accepted).map_err(|e| e.to_string())?;
        if let Ok(Some(i)) = self.state.store.get_income(id) {
            let _ = self.state.events.send(MobileEvent::Income { income: i });
        }
        Ok(())
    }
}
