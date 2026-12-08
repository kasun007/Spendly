//! SQLite persistence for the mobile companion: devices, uploaded receipts and quick-expense drafts.
//! The desktop remains the source of truth; nothing here is a final expense until resolved on the desktop.

use std::{path::Path, sync::Mutex};

use rusqlite::{params, Connection, OptionalExtension, Row};
use sha2::{Digest, Sha256};

use super::error::{ApiError, ApiResult};
use super::types::*;

const SCHEMA: &str = r#"
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  platform TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  paired_at TEXT NOT NULL,
  last_seen_at TEXT,
  last_sync_at TEXT,
  revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  upload_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  enhanced_path TEXT,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  note TEXT,
  captured_at TEXT,
  received_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  stage TEXT NOT NULL,
  stage_detail TEXT,
  ocr_available INTEGER NOT NULL DEFAULT 0,
  ocr_text TEXT,
  extracted TEXT,
  expense_number TEXT,
  UNIQUE (device_id, upload_id)
);
CREATE INDEX IF NOT EXISTS receipts_device_sha ON receipts (device_id, sha256);
CREATE INDEX IF NOT EXISTS receipts_stage ON receipts (stage);
CREATE TABLE IF NOT EXISTS quick_expenses (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  date TEXT NOT NULL,
  vendor TEXT NOT NULL,
  category_id TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL,
  expense_number TEXT,
  UNIQUE (device_id, client_id)
);
CREATE TABLE IF NOT EXISTS income_drafts (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  amount_minor INTEGER NOT NULL CHECK (amount_minor > 0),
  currency TEXT NOT NULL,
  date TEXT NOT NULL,
  source TEXT NOT NULL,
  category_id TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL,
  UNIQUE (device_id, client_id)
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  client_id TEXT NOT NULL,
  name TEXT NOT NULL,
  budget_minor INTEGER,
  note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (device_id, client_id)
);
"#;

pub fn now_iso() -> String {
    chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true)
}

pub fn hash_token(token: &str) -> String {
    hex::encode(Sha256::digest(token.as_bytes()))
}

pub struct Store {
    conn: Mutex<Connection>,
}

pub struct NewReceipt<'a> {
    pub id: &'a str,
    pub device_id: &'a str,
    pub upload_id: &'a str,
    pub file_name: &'a str,
    pub stored_path: &'a str,
    pub mime: &'a str,
    pub size_bytes: i64,
    pub sha256: &'a str,
    pub note: Option<&'a str>,
    pub captured_at: Option<&'a str>,
    pub attached_to: Option<&'a str>,
}

/// Internal receipt row, including on-disk paths that are never sent to the phone.
pub struct ReceiptRow {
    pub summary: ReceiptSummary,
    pub stored_path: String,
    pub enhanced_path: Option<String>,
    pub ocr_text: Option<String>,
}

const RECEIPT_COLS: &str = "id, upload_id, device_id, file_name, mime, size_bytes, note, captured_at, received_at, updated_at, stage, stage_detail, ocr_available, extracted, expense_number, stored_path, enhanced_path, ocr_text, attached_to";

fn receipt_from_row(r: &Row) -> rusqlite::Result<ReceiptRow> {
    let extracted: Option<String> = r.get(13)?;
    Ok(ReceiptRow {
        summary: ReceiptSummary {
            id: r.get(0)?,
            upload_id: r.get(1)?,
            device_id: r.get(2)?,
            file_name: r.get(3)?,
            mime: r.get(4)?,
            size_bytes: r.get(5)?,
            note: r.get(6)?,
            captured_at: r.get(7)?,
            received_at: r.get(8)?,
            updated_at: r.get(9)?,
            stage: ReceiptStage::parse(&r.get::<_, String>(10)?),
            stage_detail: r.get(11)?,
            ocr_available: r.get::<_, i64>(12)? != 0,
            attached_to: r.get(18)?,
            extracted: extracted.and_then(|s| serde_json::from_str(&s).ok()),
            expense_number: r.get(14)?,
        },
        stored_path: r.get(15)?,
        enhanced_path: r.get(16)?,
        ocr_text: r.get(17)?,
    })
}

const QUICK_COLS: &str =
    "id, device_id, client_id, amount_minor, currency, date, vendor, category_id, payment_method, note, created_at, status, expense_number, project_id,
     (SELECT r.id FROM receipts r WHERE r.device_id = quick_expenses.device_id AND r.attached_to = quick_expenses.client_id ORDER BY r.received_at DESC LIMIT 1)";
const INCOME_COLS: &str = "id, device_id, client_id, amount_minor, currency, date, source, category_id, note, created_at, status";

fn income_from_row(r: &Row) -> rusqlite::Result<QuickIncome> {
    Ok(QuickIncome {
        id: r.get(0)?,
        device_id: r.get(1)?,
        client_id: r.get(2)?,
        amount_minor: r.get(3)?,
        currency: r.get(4)?,
        date: r.get(5)?,
        source: r.get(6)?,
        category_id: r.get(7)?,
        note: r.get(8)?,
        created_at: r.get(9)?,
        status: r.get(10)?,
    })
}
const PROJECT_COLS: &str = "id, device_id, client_id, name, budget_minor, note, created_at, updated_at";

fn project_from_row(r: &Row) -> rusqlite::Result<Project> {
    Ok(Project {
        id: r.get(0)?,
        device_id: r.get(1)?,
        client_id: r.get(2)?,
        name: r.get(3)?,
        budget_minor: r.get(4)?,
        note: r.get(5)?,
        created_at: r.get(6)?,
        updated_at: r.get(7)?,
    })
}

fn quick_from_row(r: &Row) -> rusqlite::Result<QuickExpense> {
    Ok(QuickExpense {
        id: r.get(0)?,
        device_id: r.get(1)?,
        client_id: r.get(2)?,
        amount_minor: r.get(3)?,
        currency: r.get(4)?,
        date: r.get(5)?,
        vendor: r.get(6)?,
        category_id: r.get(7)?,
        payment_method: r.get(8)?,
        note: r.get(9)?,
        created_at: r.get(10)?,
        status: r.get(11)?,
        expense_number: r.get(12)?,
        project_id: r.get(13)?,
        photo_id: r.get(14)?,
    })
}

/// Schema plus migrations, for file-backed and in-memory stores alike.
fn migrate(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute_batch(SCHEMA)?;
    // v2: quick expenses can belong to a project.
    let has_project: bool =
        conn.query_row("SELECT COUNT(*) FROM pragma_table_info('quick_expenses') WHERE name = 'project_id'", [], |r| r.get::<_, i64>(0))? > 0;
    if !has_project {
        conn.execute_batch(
            "ALTER TABLE quick_expenses ADD COLUMN project_id TEXT;
             CREATE INDEX IF NOT EXISTS quick_project ON quick_expenses (device_id, project_id);",
        )?;
    }
    // v3: a photo can be attached to a quick expense instead of going to receipt review.
    let has_attached: bool =
        conn.query_row("SELECT COUNT(*) FROM pragma_table_info('receipts') WHERE name = 'attached_to'", [], |r| r.get::<_, i64>(0))? > 0;
    if !has_attached {
        conn.execute_batch(
            "ALTER TABLE receipts ADD COLUMN attached_to TEXT;
             CREATE INDEX IF NOT EXISTS receipts_attached ON receipts (device_id, attached_to);",
        )?;
    }
    Ok(())
}

impl Store {
    fn init(conn: Connection) -> rusqlite::Result<Self> {
        migrate(&conn)?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        Self::init(Connection::open(path)?)
    }

    pub fn open_in_memory() -> rusqlite::Result<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn db(&self) -> std::sync::MutexGuard<'_, Connection> {
        // A poisoned lock only means another thread panicked mid-query; the connection is still usable.
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /* ---------- meta ---------- */

    pub fn meta_get_or_init(&self, key: &str, init: impl FnOnce() -> String) -> rusqlite::Result<String> {
        let db = self.db();
        if let Some(v) = db.query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0)).optional()? {
            return Ok(v);
        }
        let v = init();
        db.execute("INSERT INTO meta (key, value) VALUES (?1, ?2)", params![key, v])?;
        Ok(v)
    }

    pub fn meta_get(&self, key: &str) -> rusqlite::Result<Option<String>> {
        self.db().query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0)).optional()
    }

    pub fn meta_set(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        self.db()
            .execute("INSERT INTO meta (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value", params![key, value])
            .map(|_| ())
    }

    /* ---------- devices ---------- */

    pub fn insert_device(&self, id: &str, name: &str, platform: &str, token: &str) -> rusqlite::Result<()> {
        let db = self.db();
        // Re-pairing the same phone replaces its old token.
        db.execute(
            "INSERT INTO devices (id, name, platform, token_hash, paired_at, last_seen_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?5)
             ON CONFLICT (id) DO UPDATE SET name = excluded.name, platform = excluded.platform,
               token_hash = excluded.token_hash, paired_at = excluded.paired_at,
               last_seen_at = excluded.last_seen_at, revoked_at = NULL",
            params![id, name, platform, hash_token(token), now_iso()],
        )?;
        Ok(())
    }

    /// Resolve a bearer token to an active device and touch `last_seen_at`.
    pub fn device_for_token(&self, token: &str) -> rusqlite::Result<Option<DeviceRef>> {
        let db = self.db();
        let found = db
            .query_row(
                "SELECT id, name FROM devices WHERE token_hash = ?1 AND revoked_at IS NULL",
                [hash_token(token)],
                |r| Ok(DeviceRef { id: r.get(0)?, name: r.get(1)? }),
            )
            .optional()?;
        if let Some(d) = &found {
            db.execute("UPDATE devices SET last_seen_at = ?2 WHERE id = ?1", params![d.id, now_iso()])?;
        }
        Ok(found)
    }

    pub fn touch_sync(&self, device_id: &str) -> rusqlite::Result<()> {
        self.db()
            .execute("UPDATE devices SET last_sync_at = ?2 WHERE id = ?1", params![device_id, now_iso()])?;
        Ok(())
    }

    pub fn revoke_device(&self, device_id: &str) -> rusqlite::Result<bool> {
        let n = self.db().execute(
            "UPDATE devices SET revoked_at = ?2, token_hash = 'revoked:' || id || ':' || ?2 WHERE id = ?1 AND revoked_at IS NULL",
            params![device_id, now_iso()],
        )?;
        Ok(n > 0)
    }

    pub fn list_devices(&self) -> rusqlite::Result<Vec<PairedDevice>> {
        let db = self.db();
        let mut stmt = db.prepare(
            "SELECT d.id, d.name, d.platform, d.paired_at, d.last_seen_at, d.last_sync_at,
                    (SELECT COUNT(*) FROM receipts r WHERE r.device_id = d.id)
             FROM devices d WHERE d.revoked_at IS NULL ORDER BY d.paired_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(PairedDevice {
                id: r.get(0)?,
                name: r.get(1)?,
                platform: r.get(2)?,
                paired_at: r.get(3)?,
                last_seen_at: r.get(4)?,
                last_sync_at: r.get(5)?,
                upload_count: r.get(6)?,
                connected: false,
            })
        })?;
        rows.collect()
    }

    pub fn device_name(&self, device_id: &str) -> rusqlite::Result<Option<String>> {
        self.db()
            .query_row("SELECT name FROM devices WHERE id = ?1", [device_id], |r| r.get(0))
            .optional()
    }

    /* ---------- receipts ---------- */

    pub fn find_receipt_by_upload(&self, device_id: &str, upload_id: &str) -> rusqlite::Result<Option<ReceiptRow>> {
        self.db()
            .query_row(
                &format!("SELECT {RECEIPT_COLS} FROM receipts WHERE device_id = ?1 AND upload_id = ?2"),
                params![device_id, upload_id],
                receipt_from_row,
            )
            .optional()
    }

    pub fn find_receipt_by_hash(&self, device_id: &str, sha256: &str) -> rusqlite::Result<Option<ReceiptRow>> {
        self.db()
            .query_row(
                &format!("SELECT {RECEIPT_COLS} FROM receipts WHERE device_id = ?1 AND sha256 = ?2 AND stage != 'rejected' LIMIT 1"),
                params![device_id, sha256],
                receipt_from_row,
            )
            .optional()
    }

    /// Insert a receipt. Returns `Ok(false)` when the (device, uploadId) already exists (concurrent retry).
    pub fn insert_receipt(&self, n: &NewReceipt) -> rusqlite::Result<bool> {
        let now = now_iso();
        let inserted = self.db().execute(
            "INSERT OR IGNORE INTO receipts (id, device_id, upload_id, file_name, stored_path, mime, size_bytes, sha256,
                note, captured_at, received_at, updated_at, stage, attached_to)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, 'received', ?12)",
            params![n.id, n.device_id, n.upload_id, n.file_name, n.stored_path, n.mime, n.size_bytes, n.sha256, n.note, n.captured_at, now, n.attached_to],
        )?;
        Ok(inserted > 0)
    }

    pub fn get_receipt(&self, id: &str) -> rusqlite::Result<Option<ReceiptRow>> {
        self.db()
            .query_row(&format!("SELECT {RECEIPT_COLS} FROM receipts WHERE id = ?1"), [id], receipt_from_row)
            .optional()
    }

    pub fn list_receipts(&self, device_id: Option<&str>, limit: u32) -> rusqlite::Result<Vec<ReceiptSummary>> {
        let db = self.db();
        let sql = match device_id {
            Some(_) => format!("SELECT {RECEIPT_COLS} FROM receipts WHERE device_id = ?1 ORDER BY received_at DESC LIMIT ?2"),
            None => format!("SELECT {RECEIPT_COLS} FROM receipts WHERE ?1 IS NULL ORDER BY received_at DESC LIMIT ?2"),
        };
        let mut stmt = db.prepare(&sql)?;
        let rows = stmt.query_map(params![device_id, limit], receipt_from_row)?;
        rows.map(|r| r.map(|x| x.summary)).collect()
    }

    pub fn receipts_in_stage(&self, stage: ReceiptStage) -> rusqlite::Result<Vec<ReceiptSummary>> {
        let db = self.db();
        let mut stmt = db.prepare(&format!("SELECT {RECEIPT_COLS} FROM receipts WHERE stage = ?1 ORDER BY received_at"))?;
        let rows = stmt.query_map([stage.as_str()], receipt_from_row)?;
        rows.map(|r| r.map(|x| x.summary)).collect()
    }

    pub fn count_pending_review(&self) -> rusqlite::Result<u32> {
        self.db().query_row(
            "SELECT (SELECT COUNT(*) FROM receipts WHERE stage = 'ready_for_review') + (SELECT COUNT(*) FROM quick_expenses WHERE status = 'draft')",
            [],
            |r| r.get(0),
        )
    }

    pub fn set_stage(&self, id: &str, stage: ReceiptStage, detail: Option<&str>) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE receipts SET stage = ?2, stage_detail = ?3, updated_at = ?4 WHERE id = ?1",
            params![id, stage.as_str(), detail, now_iso()],
        )?;
        Ok(())
    }

    pub fn set_enhanced(&self, id: &str, path: &str) -> rusqlite::Result<()> {
        self.db().execute("UPDATE receipts SET enhanced_path = ?2 WHERE id = ?1", params![id, path])?;
        Ok(())
    }

    pub fn set_ocr(&self, id: &str, available: bool, text: Option<&str>) -> rusqlite::Result<()> {
        self.db().execute(
            "UPDATE receipts SET ocr_available = ?2, ocr_text = ?3 WHERE id = ?1",
            params![id, available as i64, text],
        )?;
        Ok(())
    }

    pub fn set_extracted(&self, id: &str, extracted: Option<&ExtractedSummary>) -> rusqlite::Result<()> {
        let json = extracted.map(|e| serde_json::to_string(e).unwrap_or_default());
        self.db().execute("UPDATE receipts SET extracted = ?2 WHERE id = ?1", params![id, json])?;
        Ok(())
    }

    /// Desktop decision on an uploaded receipt (approved with an expense number, or rejected).
    pub fn resolve_receipt(&self, id: &str, approved: bool, expense_number: Option<&str>) -> rusqlite::Result<bool> {
        let stage = if approved { ReceiptStage::Approved } else { ReceiptStage::Rejected };
        let n = self.db().execute(
            "UPDATE receipts SET stage = ?2, expense_number = ?3, stage_detail = NULL, updated_at = ?4 WHERE id = ?1",
            params![id, stage.as_str(), expense_number, now_iso()],
        )?;
        Ok(n > 0)
    }

    /// Undo a desktop decision: put the receipt back in the review queue.
    pub fn reopen_receipt(&self, id: &str) -> rusqlite::Result<bool> {
        let n = self.db().execute(
            "UPDATE receipts SET stage = 'ready_for_review', expense_number = NULL, updated_at = ?2
             WHERE id = ?1 AND stage IN ('approved', 'rejected')",
            params![id, now_iso()],
        )?;
        Ok(n > 0)
    }

    /* ---------- quick expenses ---------- */

    pub fn find_quick(&self, device_id: &str, client_id: &str) -> rusqlite::Result<Option<QuickExpense>> {
        self.db()
            .query_row(
                &format!("SELECT {QUICK_COLS} FROM quick_expenses WHERE device_id = ?1 AND client_id = ?2"),
                params![device_id, client_id],
                quick_from_row,
            )
            .optional()
    }

    pub fn insert_quick(&self, q: &QuickExpense) -> rusqlite::Result<bool> {
        let n = self.db().execute(
            "INSERT OR IGNORE INTO quick_expenses (id, device_id, client_id, amount_minor, currency, date, vendor, category_id,
                payment_method, note, created_at, status, project_id)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 'draft', ?12)",
            params![q.id, q.device_id, q.client_id, q.amount_minor, q.currency, q.date, q.vendor, q.category_id, q.payment_method, q.note, q.created_at, q.project_id],
        )?;
        Ok(n > 0)
    }

    pub fn list_quick(&self, device_id: Option<&str>, status: Option<&str>) -> rusqlite::Result<Vec<QuickExpense>> {
        let db = self.db();
        let mut stmt = db.prepare(&format!(
            "SELECT {QUICK_COLS} FROM quick_expenses
             WHERE (?1 IS NULL OR device_id = ?1) AND (?2 IS NULL OR status = ?2)
             ORDER BY created_at DESC LIMIT 200"
        ))?;
        let rows = stmt.query_map(params![device_id, status], quick_from_row)?;
        rows.collect()
    }

    pub fn get_quick(&self, id: &str) -> rusqlite::Result<Option<QuickExpense>> {
        self.db()
            .query_row(&format!("SELECT {QUICK_COLS} FROM quick_expenses WHERE id = ?1"), [id], quick_from_row)
            .optional()
    }

    /// Every quick expense of a project (any status), oldest first.
    pub fn quick_for_project(&self, device_id: &str, project_client_id: &str) -> rusqlite::Result<Vec<QuickExpense>> {
        let db = self.db();
        let mut stmt = db.prepare(&format!(
            "SELECT {QUICK_COLS} FROM quick_expenses WHERE device_id = ?1 AND project_id = ?2 ORDER BY date, created_at"
        ))?;
        let rows = stmt.query_map(params![device_id, project_client_id], quick_from_row)?;
        rows.collect()
    }

    /* ---------- income drafts ---------- */

    pub fn find_income(&self, device_id: &str, client_id: &str) -> rusqlite::Result<Option<QuickIncome>> {
        self.db()
            .query_row(
                &format!("SELECT {INCOME_COLS} FROM income_drafts WHERE device_id = ?1 AND client_id = ?2"),
                params![device_id, client_id],
                income_from_row,
            )
            .optional()
    }

    pub fn insert_income(&self, i: &QuickIncome) -> rusqlite::Result<bool> {
        let n = self.db().execute(
            "INSERT OR IGNORE INTO income_drafts (id, device_id, client_id, amount_minor, currency, date, source, category_id, note, created_at, status)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, 'draft')",
            params![i.id, i.device_id, i.client_id, i.amount_minor, i.currency, i.date, i.source, i.category_id, i.note, i.created_at],
        )?;
        Ok(n > 0)
    }

    pub fn list_income(&self, device_id: Option<&str>, status: Option<&str>) -> rusqlite::Result<Vec<QuickIncome>> {
        let db = self.db();
        let mut stmt = db.prepare(&format!(
            "SELECT {INCOME_COLS} FROM income_drafts WHERE (?1 IS NULL OR device_id = ?1) AND (?2 IS NULL OR status = ?2)
             ORDER BY created_at DESC LIMIT 200"
        ))?;
        let rows = stmt.query_map(params![device_id, status], income_from_row)?;
        rows.collect()
    }

    pub fn get_income(&self, id: &str) -> rusqlite::Result<Option<QuickIncome>> {
        self.db().query_row(&format!("SELECT {INCOME_COLS} FROM income_drafts WHERE id = ?1"), [id], income_from_row).optional()
    }

    pub fn resolve_income(&self, id: &str, accepted: bool) -> rusqlite::Result<bool> {
        let n = self.db().execute(
            "UPDATE income_drafts SET status = ?2 WHERE id = ?1 AND status = 'draft'",
            params![id, if accepted { "accepted" } else { "discarded" }],
        )?;
        Ok(n > 0)
    }

    /* ---------- projects ---------- */

    /// Create the project, or update its name, budget and note if the phone pushed it before.
    pub fn upsert_project(&self, device_id: &str, req: &ProjectRequest) -> rusqlite::Result<(Project, bool)> {
        let mut db = self.db();
        let tx = db.transaction()?;
        let now = now_iso();
        let existing: Option<String> = tx
            .query_row("SELECT id FROM projects WHERE device_id = ?1 AND client_id = ?2", params![device_id, req.client_id], |r| r.get(0))
            .optional()?;
        let created = existing.is_none();
        match existing {
            Some(id) => {
                tx.execute(
                    "UPDATE projects SET name = ?2, budget_minor = ?3, note = ?4, updated_at = ?5 WHERE id = ?1",
                    params![id, req.name, req.budget_minor, req.note, now],
                )?;
            }
            None => {
                tx.execute(
                    "INSERT INTO projects (id, device_id, client_id, name, budget_minor, note, created_at, updated_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
                    params![uuid::Uuid::now_v7().to_string(), device_id, req.client_id, req.name, req.budget_minor, req.note, now],
                )?;
            }
        }
        let project = tx.query_row(
            &format!("SELECT {PROJECT_COLS} FROM projects WHERE device_id = ?1 AND client_id = ?2"),
            params![device_id, req.client_id],
            project_from_row,
        )?;
        tx.commit()?;
        Ok((project, created))
    }

    pub fn list_projects(&self, device_id: Option<&str>) -> rusqlite::Result<Vec<Project>> {
        let db = self.db();
        let mut stmt = db.prepare(&format!(
            "SELECT {PROJECT_COLS} FROM projects WHERE (?1 IS NULL OR device_id = ?1) ORDER BY updated_at DESC LIMIT 500"
        ))?;
        let rows = stmt.query_map(params![device_id], project_from_row)?;
        rows.collect()
    }

    pub fn resolve_quick(&self, id: &str, accepted: bool, expense_number: Option<&str>) -> rusqlite::Result<bool> {
        let n = self.db().execute(
            "UPDATE quick_expenses SET status = ?2, expense_number = ?3 WHERE id = ?1 AND status = 'draft'",
            params![id, if accepted { "accepted" } else { "discarded" }, expense_number],
        )?;
        Ok(n > 0)
    }
}

impl From<ReceiptRow> for ReceiptSummary {
    fn from(r: ReceiptRow) -> Self {
        r.summary
    }
}

pub fn not_found<T>(v: Option<T>) -> ApiResult<T> {
    v.ok_or(ApiError::NotFound)
}
