//! HTTP + WebSocket API for the mobile companion (docs/mobile-companion.md §4).

use std::{net::SocketAddr, time::Duration};

use axum::{
    extract::{
        rejection::JsonRejection,
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
        ConnectInfo, DefaultBodyLimit, FromRequestParts, Multipart, Path, Request, State,
    },
    http::{header::AUTHORIZATION, request::Parts, HeaderMap, StatusCode},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use axum::extract::multipart::MultipartError;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::sync::broadcast::error::RecvError;

use super::error::{ApiError, ApiResult};
use super::net::is_allowed_peer;
use super::pairing::random_token;
use super::pipeline::{self, sniff_mime, validate_upload};
use super::store::{not_found, now_iso, NewReceipt};
use super::types::*;
use super::AppState;

pub fn router(state: AppState) -> Router {
    let api = Router::new()
        .route("/pair", post(pair))
        .route("/status", get(status))
        .route(
            "/receipts/upload",
            // Multipart overhead on top of the file limit; the file itself is checked separately.
            post(upload).layer(DefaultBodyLimit::max(UPLOAD_MAX_BYTES + 256 * 1024)),
        )
        .route("/receipts", get(list_receipts))
        .route("/receipts/{id}/status", get(receipt_status))
        .route("/expenses/quick", post(create_quick).get(list_quick))
        .route("/projects", post(push_project).get(list_projects))
        .route("/income/quick", post(create_income).get(list_income))
        .route("/budgets", get(budgets))
        .route("/desktop-data", get(desktop_data))
        .route("/templates", get(templates))
        .route("/summary", get(summary))
        .route("/categories", get(categories))
        .route("/vendors", get(vendors))
        .route("/ws", get(ws_upgrade));

    Router::new()
        .nest(API_PREFIX, api)
        .fallback(|| async { ApiError::NotFound })
        .layer(DefaultBodyLimit::max(JSON_MAX_BYTES))
        .layer(middleware::from_fn(peer_guard))
        .with_state(state)
}

/* ---------- Guards & extractors ---------- */

/// Defence in depth on top of binding to private interfaces: refuse non-local peers.
async fn peer_guard(req: Request, next: Next) -> Response {
    if let Some(ConnectInfo(addr)) = req.extensions().get::<ConnectInfo<SocketAddr>>() {
        if !is_allowed_peer(addr.ip()) {
            return (StatusCode::FORBIDDEN, "Only devices on the local network can connect.").into_response();
        }
    }
    next.run(req).await
}

/// An authenticated, non-revoked device resolved from `Authorization: Bearer <token>`.
pub struct AuthDevice(pub DeviceRef);

impl FromRequestParts<AppState> for AuthDevice {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let header = parts.headers.get(AUTHORIZATION).and_then(|v| v.to_str().ok()).ok_or(ApiError::Unauthorized)?;
        let token = header.strip_prefix("Bearer ").map(str::trim).ok_or(ApiError::Unauthorized)?;
        if token.is_empty() || token.len() > 128 {
            return Err(ApiError::Unauthorized);
        }
        state.store.device_for_token(token)?.map(AuthDevice).ok_or(ApiError::Unauthorized)
    }
}

fn json_body<T>(body: Result<Json<T>, JsonRejection>) -> ApiResult<T> {
    body.map(|Json(v)| v).map_err(|e| match e.status() {
        StatusCode::PAYLOAD_TOO_LARGE => ApiError::PayloadTooLarge,
        _ => ApiError::BadRequest(e.body_text()),
    })
}

fn is_safe_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn clean_text(s: &str, max: usize) -> String {
    s.chars().filter(|c| !c.is_control() || *c == '\n').take(max).collect::<String>().trim().to_string()
}

/* ---------- Pairing & status ---------- */

async fn pair(State(s): State<AppState>, body: Result<Json<PairRequest>, JsonRejection>) -> ApiResult<Json<PairResponse>> {
    let req = json_body(body)?;
    {
        let mut p = s.pairing.lock().unwrap_or_else(|e| e.into_inner());
        if !p.allow_attempt() {
            return Err(ApiError::RateLimited);
        }
        if !p.redeem(req.code.trim()) {
            return Err(ApiError::InvalidPairingCode);
        }
    }
    if !is_safe_id(&req.device_id) {
        return Err(ApiError::BadRequest("deviceId must be 1–64 letters, digits, '-' or '_'.".into()));
    }
    let name = clean_text(&req.device_name, 60);
    let name = if name.is_empty() { "Phone".to_string() } else { name };
    let platform = match req.platform.as_str() {
        "ios" | "android" | "web" => req.platform.clone(),
        _ => "other".into(),
    };
    let token = random_token();
    s.store.insert_device(&req.device_id, &name, &platform, &token)?;
    let _ = s.events.send(MobileEvent::DevicesChanged);
    Ok(Json(PairResponse {
        token,
        device_id: req.device_id,
        desktop_id: s.desktop_id.clone(),
        desktop_name: s.desktop_name.clone(),
    }))
}

async fn status(State(s): State<AppState>, AuthDevice(device): AuthDevice) -> ApiResult<Json<StatusResponse>> {
    Ok(Json(StatusResponse {
        desktop_id: s.desktop_id.clone(),
        desktop_name: s.desktop_name.clone(),
        app_version: s.app_version.clone(),
        server_time: now_iso(),
        ocr_available: s.tesseract.is_some(),
        device,
        pending_review: s.store.count_pending_review()?,
    }))
}

/* ---------- Receipts ---------- */

fn multipart_err(e: MultipartError) -> ApiError {
    if e.status() == StatusCode::PAYLOAD_TOO_LARGE {
        ApiError::PayloadTooLarge
    } else {
        ApiError::BadRequest(format!("Invalid upload: {}", e.body_text()))
    }
}

fn display_name(raw: Option<&str>, ext: &str) -> String {
    let base = raw.unwrap_or("").rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | ' '))
        .take(120)
        .collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() { format!("receipt.{ext}") } else { cleaned.to_string() }
}

async fn upload(
    State(s): State<AppState>,
    AuthDevice(device): AuthDevice,
    headers: HeaderMap,
    mut mp: Multipart,
) -> ApiResult<(StatusCode, Json<UploadResponse>)> {
    let mut upload_id: Option<String> = None;
    let mut note: Option<String> = None;
    let mut captured_at: Option<String> = None;
    let mut attach_to: Option<String> = None;
    let mut file: Option<(Vec<u8>, Option<String>)> = None;

    while let Some(field) = mp.next_field().await.map_err(multipart_err)? {
        match field.name().unwrap_or_default() {
            "uploadId" => upload_id = Some(field.text().await.map_err(multipart_err)?.trim().to_string()),
            "note" => note = Some(clean_text(&field.text().await.map_err(multipart_err)?, 500)).filter(|n| !n.is_empty()),
            "capturedAt" => captured_at = Some(clean_text(&field.text().await.map_err(multipart_err)?, 40)).filter(|n| !n.is_empty()),
            "attachTo" => attach_to = Some(field.text().await.map_err(multipart_err)?.trim().to_string()).filter(|n| !n.is_empty()),
            "file" => {
                if file.is_some() {
                    return Err(ApiError::BadRequest("Send one file per upload.".into()));
                }
                let name = field.file_name().map(str::to_string);
                let bytes = field.bytes().await.map_err(multipart_err)?;
                if bytes.len() > UPLOAD_MAX_BYTES {
                    return Err(ApiError::PayloadTooLarge);
                }
                file = Some((bytes.to_vec(), name));
            }
            _ => {
                // Drain unknown fields so the stream can continue.
                let _ = field.bytes().await.map_err(multipart_err)?;
            }
        }
    }

    let upload_id = upload_id.ok_or_else(|| ApiError::BadRequest("uploadId is required.".into()))?;
    if !is_safe_id(&upload_id) {
        return Err(ApiError::BadRequest("uploadId must be 1–64 letters, digits, '-' or '_'.".into()));
    }
    if attach_to.as_deref().is_some_and(|a| !is_safe_id(a)) {
        return Err(ApiError::BadRequest("attachTo must be 1–64 letters, digits, '-' or '_'.".into()));
    }
    if let Some(key) = headers.get("idempotency-key").and_then(|v| v.to_str().ok()) {
        if key.trim() != upload_id {
            return Err(ApiError::BadRequest("Idempotency-Key must match uploadId.".into()));
        }
    }

    // Idempotent retry: same device + uploadId returns the original receipt, nothing re-processed.
    if let Some(existing) = s.store.find_receipt_by_upload(&device.id, &upload_id)? {
        s.store.touch_sync(&device.id)?;
        return Ok((StatusCode::OK, Json(UploadResponse { receipt: existing.summary, duplicate: true })));
    }

    let (bytes, client_name) = file.ok_or_else(|| ApiError::BadRequest("A file field is required.".into()))?;
    let (receipt, duplicate) = ingest(
        &s,
        Ingest { device_id: &device.id, upload_id: &upload_id, bytes, client_name: client_name.as_deref(), note: note.as_deref(), captured_at: captured_at.as_deref(), attach_to: attach_to.as_deref() },
    )
    .await?;
    s.store.touch_sync(&device.id)?;
    Ok((if duplicate { StatusCode::OK } else { StatusCode::CREATED }, Json(UploadResponse { receipt, duplicate })))
}

pub struct Ingest<'a> {
    pub device_id: &'a str,
    pub upload_id: &'a str,
    pub bytes: Vec<u8>,
    pub client_name: Option<&'a str>,
    pub note: Option<&'a str>,
    pub captured_at: Option<&'a str>,
    pub attach_to: Option<&'a str>,
}

/// Validate, store and start processing a receipt file (phone upload or desktop import).
/// Returns the receipt and whether it was already there (same file from the same source).
pub async fn ingest(s: &AppState, n: Ingest<'_>) -> ApiResult<(ReceiptSummary, bool)> {
    let bytes = n.bytes;
    if bytes.is_empty() {
        return Err(ApiError::BadRequest("The file is empty.".into()));
    }
    if bytes.len() > UPLOAD_MAX_BYTES {
        return Err(ApiError::PayloadTooLarge);
    }
    let (mime, ext) = sniff_mime(&bytes)
        .ok_or_else(|| ApiError::UnsupportedMediaType("Only JPEG, PNG, WEBP or PDF files are accepted.".into()))?;
    validate_upload(&bytes, mime)?;

    let sha = hex::encode(Sha256::digest(&bytes));
    if let Some(existing) = s.store.find_receipt_by_hash(n.device_id, &sha)? {
        return Ok((existing.summary, true));
    }

    let id = uuid::Uuid::now_v7().to_string();
    let path = s.files_dir.join(format!("{id}.{ext}"));
    tokio::fs::write(&path, &bytes).await?;
    let file_name = display_name(n.client_name, ext);
    let inserted = s.store.insert_receipt(&NewReceipt {
        id: &id,
        device_id: n.device_id,
        upload_id: n.upload_id,
        file_name: &file_name,
        stored_path: &path.to_string_lossy(),
        mime,
        size_bytes: bytes.len() as i64,
        sha256: &sha,
        note: n.note,
        captured_at: n.captured_at,
        attached_to: n.attach_to,
    })?;
    if !inserted {
        // Lost a race with a concurrent retry of the same uploadId.
        let _ = tokio::fs::remove_file(&path).await;
        let existing = not_found(s.store.find_receipt_by_upload(n.device_id, n.upload_id)?)?;
        return Ok((existing.summary, true));
    }
    s.broadcast_receipt(&id);
    let receipt = not_found(s.store.get_receipt(&id)?)?.summary;
    tokio::spawn(pipeline::process(s.clone(), id));
    Ok((receipt, false))
}

async fn list_receipts(State(s): State<AppState>, AuthDevice(device): AuthDevice) -> ApiResult<Json<Vec<ReceiptSummary>>> {
    Ok(Json(s.store.list_receipts(Some(&device.id), 100)?))
}

async fn receipt_status(
    State(s): State<AppState>,
    AuthDevice(device): AuthDevice,
    Path(id): Path<String>,
) -> ApiResult<Json<ReceiptSummary>> {
    let r = not_found(s.store.get_receipt(&id)?)?;
    // Another device's receipt is reported as missing, not forbidden.
    if r.summary.device_id != device.id {
        return Err(ApiError::NotFound);
    }
    Ok(Json(r.summary))
}

/* ---------- Quick expenses ---------- */

fn validate_quick(s: &AppState, q: &QuickExpenseRequest) -> ApiResult<()> {
    let bad = |m: &str| Err(ApiError::BadRequest(m.into()));
    if !is_safe_id(&q.client_id) {
        return bad("clientId must be 1–64 letters, digits, '-' or '_'.");
    }
    if q.amount_minor <= 0 || q.amount_minor > 100_000_000_000 {
        return bad("amountMinor must be greater than 0.");
    }
    if q.currency.len() != 3 || !q.currency.chars().all(|c| c.is_ascii_uppercase()) {
        return bad("currency must be a 3-letter ISO code.");
    }
    if chrono::NaiveDate::parse_from_str(&q.date, "%Y-%m-%d").is_err() {
        return bad("date must be YYYY-MM-DD.");
    }
    // Optional: rent, fees and the like have no vendor.
    if q.vendor.trim().chars().count() > 120 {
        return bad("vendor must be up to 120 characters.");
    }
    if !s.categories().iter().any(|c| c.id == q.category_id && c.kind == "expense") {
        return bad("Unknown categoryId.");
    }
    if !PAYMENT_METHODS.contains(&q.payment_method.as_str()) {
        return bad("Unknown paymentMethod.");
    }
    if q.project_id.as_deref().is_some_and(|p| !is_safe_id(p)) {
        return bad("projectId must be 1–64 letters, digits, '-' or '_'.");
    }
    if q.note.as_deref().is_some_and(|n| n.chars().count() > 500) {
        return bad("note is limited to 500 characters.");
    }
    Ok(())
}

async fn create_quick(
    State(s): State<AppState>,
    AuthDevice(device): AuthDevice,
    body: Result<Json<QuickExpenseRequest>, JsonRejection>,
) -> ApiResult<(StatusCode, Json<QuickExpenseResponse>)> {
    let req = json_body(body)?;
    validate_quick(&s, &req)?;
    if let Some(existing) = s.store.find_quick(&device.id, &req.client_id)? {
        return Ok((StatusCode::OK, Json(QuickExpenseResponse { expense: existing, duplicate: true })));
    }
    let q = QuickExpense {
        id: uuid::Uuid::now_v7().to_string(),
        device_id: device.id.clone(),
        client_id: req.client_id.clone(),
        amount_minor: req.amount_minor,
        currency: req.currency,
        date: req.date,
        vendor: clean_text(&req.vendor, 120),
        category_id: req.category_id,
        payment_method: req.payment_method,
        note: req.note.map(|n| clean_text(&n, 500)).filter(|n| !n.is_empty()),
        created_at: now_iso(),
        status: "draft".into(),
        expense_number: None,
        project_id: req.project_id,
        photo_id: None,
    };
    if !s.store.insert_quick(&q)? {
        let existing = not_found(s.store.find_quick(&device.id, &req.client_id)?)?;
        return Ok((StatusCode::OK, Json(QuickExpenseResponse { expense: existing, duplicate: true })));
    }
    s.store.touch_sync(&device.id)?;
    // The photo may have arrived first: read the row back so photoId is filled in.
    let q = s.store.find_quick(&device.id, &q.client_id)?.unwrap_or(q);
    let _ = s.events.send(MobileEvent::Quick { expense: q.clone() });
    Ok((StatusCode::CREATED, Json(QuickExpenseResponse { expense: q, duplicate: false })))
}

async fn list_quick(State(s): State<AppState>, AuthDevice(device): AuthDevice) -> ApiResult<Json<Vec<QuickExpense>>> {
    Ok(Json(s.store.list_quick(Some(&device.id), None)?))
}

/* ---------- Income from the phone ---------- */

async fn create_income(
    State(s): State<AppState>,
    AuthDevice(device): AuthDevice,
    body: Result<Json<QuickIncomeRequest>, JsonRejection>,
) -> ApiResult<(StatusCode, Json<QuickIncomeResponse>)> {
    let mut req = json_body(body)?;
    let bad = |m: &str| Err(ApiError::BadRequest(m.into()));
    if !is_safe_id(&req.client_id) {
        return bad("clientId must be 1–64 letters, digits, '-' or '_'.");
    }
    if req.amount_minor <= 0 || req.amount_minor > 100_000_000_000 {
        return bad("amountMinor must be greater than 0.");
    }
    if req.currency.len() != 3 || !req.currency.chars().all(|c| c.is_ascii_uppercase()) {
        return bad("currency must be a 3-letter ISO code.");
    }
    if chrono::NaiveDate::parse_from_str(&req.date, "%Y-%m-%d").is_err() {
        return bad("date must be YYYY-MM-DD.");
    }
    let source = clean_text(&req.source, 120);
    if source.is_empty() {
        return bad("source is required (up to 120 characters).");
    }
    // "new:<name>" is a category the user created on the phone; the desktop creates it (or
    // reuses one with the same name) when the income is approved.
    if let Some(name) = req.category_id.strip_prefix(NEW_CATEGORY_PREFIX) {
        let name = clean_text(name, 40);
        if name.is_empty() {
            return bad("New category name is required (up to 40 characters).");
        }
        req.category_id = format!("{NEW_CATEGORY_PREFIX}{name}");
    } else if !s.categories().iter().any(|c| c.id == req.category_id && c.kind == "income") {
        return bad("Unknown income categoryId.");
    }
    if let Some(existing) = s.store.find_income(&device.id, &req.client_id)? {
        return Ok((StatusCode::OK, Json(QuickIncomeResponse { income: existing, duplicate: true })));
    }
    let income = QuickIncome {
        id: uuid::Uuid::now_v7().to_string(),
        device_id: device.id.clone(),
        client_id: req.client_id.clone(),
        amount_minor: req.amount_minor,
        currency: req.currency,
        date: req.date,
        source,
        category_id: req.category_id,
        note: req.note.map(|n| clean_text(&n, 500)).filter(|n| !n.is_empty()),
        created_at: now_iso(),
        status: "draft".into(),
    };
    if !s.store.insert_income(&income)? {
        let existing = not_found(s.store.find_income(&device.id, &req.client_id)?)?;
        return Ok((StatusCode::OK, Json(QuickIncomeResponse { income: existing, duplicate: true })));
    }
    s.store.touch_sync(&device.id)?;
    let _ = s.events.send(MobileEvent::Income { income: income.clone() });
    Ok((StatusCode::CREATED, Json(QuickIncomeResponse { income, duplicate: false })))
}

async fn list_income(State(s): State<AppState>, AuthDevice(device): AuthDevice) -> ApiResult<Json<Vec<QuickIncome>>> {
    Ok(Json(s.store.list_income(Some(&device.id), None)?))
}

const NEW_CATEGORY_PREFIX: &str = "new:";

/* ---------- Projects ---------- */

async fn push_project(
    State(s): State<AppState>,
    AuthDevice(device): AuthDevice,
    body: Result<Json<ProjectRequest>, JsonRejection>,
) -> ApiResult<(StatusCode, Json<ProjectResponse>)> {
    let mut req = json_body(body)?;
    if !is_safe_id(&req.client_id) {
        return Err(ApiError::BadRequest("clientId must be 1–64 letters, digits, '-' or '_'.".into()));
    }
    req.name = clean_text(&req.name, 80).split_whitespace().collect::<Vec<_>>().join(" ");
    if req.name.is_empty() {
        return Err(ApiError::BadRequest("name is required (up to 80 characters).".into()));
    }
    if req.budget_minor.is_some_and(|b| b <= 0 || b > 100_000_000_000) {
        return Err(ApiError::BadRequest("budgetMinor must be greater than 0.".into()));
    }
    req.note = req.note.map(|n| clean_text(&n, 500)).filter(|n| !n.is_empty());
    let (project, created) = s.store.upsert_project(&device.id, &req)?;
    s.store.touch_sync(&device.id)?;
    let _ = s.events.send(MobileEvent::Project { project: project.clone() });
    Ok((if created { StatusCode::CREATED } else { StatusCode::OK }, Json(ProjectResponse { project, created })))
}

async fn list_projects(State(s): State<AppState>, AuthDevice(device): AuthDevice) -> ApiResult<Json<Vec<Project>>> {
    Ok(Json(s.store.list_projects(Some(&device.id))?))
}

/* ---------- Summary ---------- */

async fn summary(State(s): State<AppState>, _d: AuthDevice) -> ApiResult<Json<super::summary::SummaryResponse>> {
    let (expenses, income) = match &s.ledger {
        Some(l) => (l.list("expense").map_err(ApiError::Internal)?, l.list("income").map_err(ApiError::Internal)?),
        None => (Vec::new(), Vec::new()),
    };
    let today = chrono::Local::now().date_naive();
    let mut out = super::summary::build_summary(&expenses, today, "LKR");
    out.income = super::summary::income_summary(&expenses, &income, today);
    Ok(Json(out))
}

async fn budgets(State(s): State<AppState>, _d: AuthDevice) -> ApiResult<Json<Vec<super::summary::BudgetUse>>> {
    let (budgets, expenses) = match &s.ledger {
        Some(l) => (l.list("budget").map_err(ApiError::Internal)?, l.list("expense").map_err(ApiError::Internal)?),
        None => (Vec::new(), Vec::new()),
    };
    let today = chrono::Local::now().date_naive();
    Ok(Json(super::summary::budget_uses(&budgets, &expenses, &s.categories(), today)))
}

#[derive(Deserialize)]
struct LimitQuery {
    limit: Option<usize>,
}

async fn desktop_data(
    State(s): State<AppState>,
    AuthDevice(device): AuthDevice,
    axum::extract::Query(q): axum::extract::Query<LimitQuery>,
) -> ApiResult<Json<super::summary::DesktopData>> {
    let (expenses, income) = match &s.ledger {
        Some(l) => (l.list("expense").map_err(ApiError::Internal)?, l.list("income").map_err(ApiError::Internal)?),
        None => (Vec::new(), Vec::new()),
    };
    Ok(Json(super::summary::desktop_data(&expenses, &income, &device.id, q.limit.unwrap_or(30).clamp(1, 200))))
}

/// Saved (reusable) expenses set up on the desktop, e.g. Rent, for one-tap entry on the phone.
async fn templates(State(s): State<AppState>, _d: AuthDevice) -> ApiResult<Json<Vec<serde_json::Value>>> {
    let list = match &s.ledger {
        Some(l) => l.list("template").map_err(ApiError::Internal)?,
        None => Vec::new(),
    };
    // Deleted seed records are kept as tombstones; never send those.
    Ok(Json(list.into_iter().filter(|v| v.get("deleted").is_none()).collect()))
}

/* ---------- Reference data ---------- */

async fn categories(State(s): State<AppState>, _d: AuthDevice) -> Json<Vec<Category>> {
    Json(s.categories())
}

async fn vendors(State(s): State<AppState>, _d: AuthDevice) -> Json<Vec<Vendor>> {
    Json(s.vendors())
}

/* ---------- WebSocket ---------- */

async fn ws_upgrade(State(s): State<AppState>, ws: WebSocketUpgrade) -> Response {
    ws.max_message_size(16 * 1024).on_upgrade(move |socket| ws_session(s, socket))
}

fn ws_text(msg: &WsServerMessage) -> Message {
    Message::Text(serde_json::to_string(msg).unwrap_or_default().into())
}

async fn close(socket: &mut WebSocket, code: u16, reason: &str) {
    let _ = socket.send(Message::Close(Some(CloseFrame { code, reason: reason.to_string().into() }))).await;
}

async fn ws_session(s: AppState, mut socket: WebSocket) {
    // The first message must authenticate within 5 seconds (tokens never go in URLs).
    let device = match tokio::time::timeout(Duration::from_secs(5), socket.recv()).await {
        Ok(Some(Ok(Message::Text(t)))) => match serde_json::from_str::<WsClientMessage>(&t) {
            Ok(WsClientMessage::Auth { token }) if token.len() <= 128 => s.store.device_for_token(&token).ok().flatten(),
            _ => None,
        },
        _ => None,
    };
    let Some(device) = device else {
        close(&mut socket, 4401, "unauthorized").await;
        return;
    };

    s.ws_delta(&device.id, 1);
    let mut rx = s.events.subscribe();
    let hello = WsServerMessage::Hello { desktop_name: s.desktop_name.clone(), device_id: device.id.clone() };
    if socket.send(ws_text(&hello)).await.is_err() {
        s.ws_delta(&device.id, -1);
        return;
    }

    loop {
        tokio::select! {
            incoming = socket.recv() => match incoming {
                Some(Ok(Message::Text(t))) => {
                    if matches!(serde_json::from_str::<WsClientMessage>(&t), Ok(WsClientMessage::Ping))
                        && socket.send(ws_text(&WsServerMessage::Pong)).await.is_err() {
                        break;
                    }
                }
                Some(Ok(Message::Close(_))) | None | Some(Err(_)) => break,
                _ => {}
            },
            event = rx.recv() => {
                let out = match event {
                    Ok(MobileEvent::Receipt { receipt }) if receipt.device_id == device.id => Some(WsServerMessage::ReceiptStatus { receipt }),
                    Ok(MobileEvent::Quick { expense }) if expense.device_id == device.id => Some(WsServerMessage::QuickStatus { expense }),
                    Ok(MobileEvent::ReferenceChanged) => Some(WsServerMessage::ReferenceChanged),
                    Ok(MobileEvent::DataChanged) => Some(WsServerMessage::DataChanged),
                    Ok(MobileEvent::Income { income }) if income.device_id == device.id => Some(WsServerMessage::IncomeStatus { income }),
                    Ok(MobileEvent::DeviceRevoked { device_id }) if device_id == device.id => {
                        let _ = socket.send(ws_text(&WsServerMessage::DeviceRevoked)).await;
                        close(&mut socket, 4403, "revoked").await;
                        break;
                    }
                    Ok(MobileEvent::ServerStopping) => {
                        close(&mut socket, 1001, "desktop stopped mobile connectivity").await;
                        break;
                    }
                    Err(RecvError::Closed) => break,
                    _ => None,
                };
                if let Some(msg) = out {
                    if socket.send(ws_text(&msg)).await.is_err() {
                        break;
                    }
                }
            }
        }
    }
    s.ws_delta(&device.id, -1);
}
