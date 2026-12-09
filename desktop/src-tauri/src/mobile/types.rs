//! DTOs mirroring shared/src/mobile-api.ts (camelCase on the wire).

use serde::{Deserialize, Serialize};

pub const API_PREFIX: &str = "/api/v1";
pub const DEFAULT_PORT: u16 = 47821;
pub const UPLOAD_MAX_BYTES: usize = 15 * 1024 * 1024;
pub const JSON_MAX_BYTES: usize = 64 * 1024;
pub const PAIRING_TTL_SECONDS: i64 = 300;
pub const MAX_IMAGE_SIDE: u32 = 12_000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PairingPayload {
    pub v: u8,
    pub app: String,
    pub desktop_id: String,
    pub name: String,
    pub hosts: Vec<String>,
    pub port: u16,
    pub code: String,
    pub expires_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairRequest {
    pub code: String,
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairResponse {
    pub token: String,
    pub device_id: String,
    pub desktop_id: String,
    pub desktop_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRef {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusResponse {
    pub desktop_id: String,
    pub desktop_name: String,
    pub app_version: String,
    pub server_time: String,
    pub ocr_available: bool,
    pub device: DeviceRef,
    pub pending_review: u32,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReceiptStage {
    Received,
    Enhancing,
    Ocr,
    Extracting,
    ReadyForReview,
    Approved,
    Rejected,
    Failed,
}

impl ReceiptStage {
    pub fn as_str(self) -> &'static str {
        match self {
            ReceiptStage::Received => "received",
            ReceiptStage::Enhancing => "enhancing",
            ReceiptStage::Ocr => "ocr",
            ReceiptStage::Extracting => "extracting",
            ReceiptStage::ReadyForReview => "ready_for_review",
            ReceiptStage::Approved => "approved",
            ReceiptStage::Rejected => "rejected",
            ReceiptStage::Failed => "failed",
        }
    }

    pub fn parse(s: &str) -> Self {
        match s {
            "received" => ReceiptStage::Received,
            "enhancing" => ReceiptStage::Enhancing,
            "ocr" => ReceiptStage::Ocr,
            "extracting" => ReceiptStage::Extracting,
            "ready_for_review" => ReceiptStage::ReadyForReview,
            "approved" => ReceiptStage::Approved,
            "rejected" => ReceiptStage::Rejected,
            _ => ReceiptStage::Failed,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedSummary {
    pub vendor: Option<String>,
    pub date: Option<String>,
    pub total_minor: Option<i64>,
    pub currency: String,
    pub confidence: f32,
    // Added in extractor v3; older stored rows don't have them.
    #[serde(default)]
    pub receipt_number: Option<String>,
    /// "HH:mm"
    #[serde(default)]
    pub time: Option<String>,
    /// One of "Cash", "Card", "Bank transfer", "Cheque".
    #[serde(default)]
    pub payment_method: Option<String>,
    #[serde(default)]
    pub subtotal_minor: Option<i64>,
    #[serde(default)]
    pub discount_minor: Option<i64>,
    #[serde(default)]
    pub items: Vec<ExtractedItem>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vat_minor: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedItem {
    pub name: String,
    /// Quantity × 1000 (weights like 0.372 kg).
    pub qty_milli: i64,
    pub unit_minor: i64,
    /// The line amount as printed; the desktop recomputes qty × unit.
    pub total_minor: i64,
    /// Set when the numbers on the line didn't add up and something was adjusted or needs checking.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub flag: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiptSummary {
    pub id: String,
    pub upload_id: String,
    pub device_id: String,
    pub file_name: String,
    pub mime: String,
    pub size_bytes: i64,
    pub note: Option<String>,
    pub captured_at: Option<String>,
    pub received_at: String,
    pub updated_at: String,
    pub stage: ReceiptStage,
    pub stage_detail: Option<String>,
    pub ocr_available: bool,
    pub extracted: Option<ExtractedSummary>,
    pub expense_number: Option<String>,
    /// clientId of the expense this photo belongs to; attached photos skip receipt review.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attached_to: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadResponse {
    pub receipt: ReceiptSummary,
    pub duplicate: bool,
}

pub const PAYMENT_METHODS: [&str; 4] = ["Cash", "Card", "Bank transfer", "Cheque"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickExpenseRequest {
    pub client_id: String,
    pub amount_minor: i64,
    pub currency: String,
    pub date: String,
    pub vendor: String,
    pub category_id: String,
    pub payment_method: String,
    #[serde(default)]
    pub note: Option<String>,
    /// The phone's id (clientId) of the project this expense belongs to, if any.
    #[serde(default)]
    pub project_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickExpense {
    pub id: String,
    pub device_id: String,
    pub client_id: String,
    pub amount_minor: i64,
    pub currency: String,
    pub date: String,
    pub vendor: String,
    pub category_id: String,
    pub payment_method: String,
    pub note: Option<String>,
    pub created_at: String,
    pub status: String, // draft | accepted | discarded
    pub expense_number: Option<String>,
    #[serde(default)]
    pub project_id: Option<String>,
    /// Receipt id of a photo attached to this expense, if any.
    #[serde(default)]
    pub photo_id: Option<String>,
}

/* ---------- Income from the phone ---------- */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickIncomeRequest {
    pub client_id: String,
    pub amount_minor: i64,
    pub currency: String,
    pub date: String,
    pub source: String,
    pub category_id: String,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct QuickIncome {
    pub id: String,
    pub device_id: String,
    pub client_id: String,
    pub amount_minor: i64,
    pub currency: String,
    pub date: String,
    pub source: String,
    pub category_id: String,
    pub note: Option<String>,
    pub created_at: String,
    pub status: String, // draft | accepted | discarded
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickIncomeResponse {
    pub income: QuickIncome,
    pub duplicate: bool,
}

/* ---------- Projects ---------- */

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectRequest {
    /// Created on the phone; also the idempotency key. Pushing again updates the project.
    pub client_id: String,
    pub name: String,
    #[serde(default)]
    pub budget_minor: Option<i64>,
    #[serde(default)]
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub device_id: String,
    pub client_id: String,
    pub name: String,
    pub budget_minor: Option<i64>,
    pub note: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectResponse {
    pub project: Project,
    /// False when the project already existed and was updated.
    pub created: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickExpenseResponse {
    pub expense: QuickExpense,
    pub duplicate: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Category {
    pub id: String,
    pub name: String,
    pub color: String,
    pub kind: String,
    /** Archived categories stay valid for old records but the phone doesn't offer them. */
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub archived: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Vendor {
    pub id: String,
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub default_category_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileServerInfo {
    pub running: bool,
    pub port: Option<u16>,
    pub addresses: Vec<String>,
    pub mdns: bool,
    pub ocr_available: bool,
    pub desktop_id: String,
    pub desktop_name: String,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairingQr {
    pub payload: PairingPayload,
    pub svg: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PairedDevice {
    pub id: String,
    pub name: String,
    pub platform: String,
    pub paired_at: String,
    pub last_seen_at: Option<String>,
    pub last_sync_at: Option<String>,
    pub upload_count: i64,
    pub connected: bool,
}

/// WebSocket messages sent to the phone (`WsServerMessage`).
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type")]
pub enum WsServerMessage {
    #[serde(rename = "hello", rename_all = "camelCase")]
    Hello { desktop_name: String, device_id: String },
    #[serde(rename = "receipt.status")]
    ReceiptStatus { receipt: ReceiptSummary },
    #[serde(rename = "quick.status")]
    QuickStatus { expense: QuickExpense },
    #[serde(rename = "income.status")]
    IncomeStatus { income: QuickIncome },
    #[serde(rename = "device.revoked")]
    DeviceRevoked,
    /// Categories or vendors changed on the desktop: refresh them.
    #[serde(rename = "reference.changed")]
    ReferenceChanged,
    /// Desktop data changed: refresh summaries, budgets and the desktop's copy of what you sent.
    #[serde(rename = "data.changed")]
    DataChanged,
    #[serde(rename = "pong")]
    Pong,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "type")]
pub enum WsClientMessage {
    #[serde(rename = "auth")]
    Auth { token: String },
    #[serde(rename = "ping")]
    Ping,
}

/// Internal event bus: fan-out to WebSocket clients and to the desktop UI.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MobileEvent {
    Receipt { receipt: ReceiptSummary },
    Quick { expense: QuickExpense },
    Project { project: Project },
    Income { income: QuickIncome },
    ReferenceChanged,
    /// Something was saved, changed or deleted on the desktop (expenses, income, budgets...).
    DataChanged,
    DeviceRevoked { device_id: String },
    DevicesChanged,
    ServerChanged,
    /// Internal: tells open WebSocket sessions to close because the server is stopping.
    ServerStopping,
}
