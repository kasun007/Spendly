//! Interim durable store for what the user creates or changes on the desktop (expenses,
//! including everything approved from a paired phone, income, categories, vendors, budgets), so
//! it survives restarts before the full M2 ledger (docs/design.md §4) replaces it. Records are the
//! UI's objects stored as JSON, grouped by `kind`; the frontend owns their shape. Expense numbers
//! come from a persistent counter so they're never reused.

use std::{path::Path, sync::Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

/// Record kinds the UI may store.
pub const KINDS: &[&str] = &["expense", "income", "category", "vendor", "budget", "recurring", "template"];

pub struct Ledger {
    conn: Mutex<Connection>,
}

impl Ledger {
    pub fn open(path: &Path) -> rusqlite::Result<Self> {
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = FULL;
             CREATE TABLE IF NOT EXISTS records (
               kind TEXT NOT NULL,
               id TEXT NOT NULL,
               json TEXT NOT NULL,
               created_at TEXT NOT NULL,
               updated_at TEXT NOT NULL,
               PRIMARY KEY (kind, id)
             );
             CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )?;
        // v1 kept only expenses, in their own table.
        let has_v1: bool =
            conn.query_row("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'expenses'", [], |r| r.get::<_, i64>(0))? > 0;
        if has_v1 {
            conn.execute_batch(
                "BEGIN;
                 INSERT OR IGNORE INTO records (kind, id, json, created_at, updated_at)
                   SELECT 'expense', id, json, created_at, updated_at FROM expenses;
                 DROP TABLE expenses;
                 COMMIT;",
            )?;
        }
        Ok(Self { conn: Mutex::new(conn) })
    }

    fn db(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn check_kind(kind: &str) -> Result<(), String> {
        if KINDS.contains(&kind) {
            Ok(())
        } else {
            Err(format!("Unknown record kind \"{kind}\"."))
        }
    }

    /// All stored records of a kind, oldest first.
    pub fn list(&self, kind: &str) -> Result<Vec<Value>, String> {
        Self::check_kind(kind)?;
        let db = self.db();
        let mut stmt = db.prepare("SELECT json FROM records WHERE kind = ?1 ORDER BY created_at, id").map_err(|e| e.to_string())?;
        let rows = stmt.query_map([kind], |r| r.get::<_, String>(0)).map_err(|e| e.to_string())?;
        Ok(rows.filter_map(|r| r.ok()).filter_map(|s| serde_json::from_str(&s).ok()).collect())
    }

    /// Insert or replace records. Each must be a JSON object with a string `id`. All or nothing.
    pub fn put(&self, kind: &str, records: &[Value]) -> Result<(), String> {
        Self::check_kind(kind)?;
        let now = chrono::Utc::now().to_rfc3339();
        let mut db = self.db();
        let tx = db.transaction().map_err(|e| e.to_string())?;
        for record in records {
            let id = record.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("Record has no id.")?;
            tx.execute(
                "INSERT INTO records (kind, id, json, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)
                 ON CONFLICT(kind, id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at",
                params![kind, id, record.to_string(), now],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())
    }

    pub fn delete(&self, kind: &str, ids: &[String]) -> Result<usize, String> {
        Self::check_kind(kind)?;
        let mut db = self.db();
        let tx = db.transaction().map_err(|e| e.to_string())?;
        let mut n = 0;
        for id in ids {
            n += tx.execute("DELETE FROM records WHERE kind = ?1 AND id = ?2", params![kind, id]).map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(n)
    }

    /// Every stored record, by kind, plus the next expense number: the contents of a backup.
    pub fn snapshot(&self) -> Result<(std::collections::BTreeMap<String, Vec<Value>>, i64), String> {
        let mut out = std::collections::BTreeMap::new();
        for kind in KINDS {
            out.insert(kind.to_string(), self.list(kind)?);
        }
        let next: i64 = self
            .db()
            .query_row("SELECT value FROM meta WHERE key = 'next_number'", [], |r| r.get::<_, String>(0))
            .optional()
            .map_err(|e| e.to_string())?
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        Ok((out, next))
    }

    /// Replace everything with a backup's records in one transaction: either all of it is
    /// restored or nothing changes. The expense counter only ever moves forward.
    pub fn restore(&self, records: &std::collections::BTreeMap<String, Vec<Value>>, next_number: i64) -> Result<usize, String> {
        for (kind, rows) in records {
            Self::check_kind(kind)?;
            if rows.iter().any(|r| r.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()).is_none()) {
                return Err(format!("A {kind} record in the backup has no id."));
            }
        }
        let now = chrono::Utc::now().to_rfc3339();
        let mut db = self.db();
        let tx = db.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM records", []).map_err(|e| e.to_string())?;
        let mut n = 0;
        for (kind, rows) in records {
            for r in rows {
                let id = r.get("id").and_then(Value::as_str).unwrap_or_default();
                n += tx
                    .execute(
                        "INSERT OR REPLACE INTO records (kind, id, json, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)",
                        params![kind, id, r.to_string(), now],
                    )
                    .map_err(|e| e.to_string())?;
            }
        }
        let current: i64 = tx
            .query_row("SELECT value FROM meta WHERE key = 'next_number'", [], |r| r.get::<_, String>(0))
            .optional()
            .map_err(|e| e.to_string())?
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        if next_number > current {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('next_number', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [next_number.to_string()],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(n)
    }

    /// Reserve the next expense number, never lower than `floor` and never handed out twice.
    pub fn next_number(&self, floor: i64) -> rusqlite::Result<i64> {
        let mut db = self.db();
        let tx = db.transaction()?;
        let current: Option<i64> =
            tx.query_row("SELECT value FROM meta WHERE key = 'next_number'", [], |r| r.get::<_, String>(0)).optional()?.and_then(|v| v.parse().ok());
        let n = current.unwrap_or(floor).max(floor);
        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('next_number', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [(n + 1).to_string()],
        )?;
        tx.commit()?;
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn stores_updates_and_deletes_records_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ledger.db");
        {
            let l = Ledger::open(&path).unwrap();
            l.put("expense", &[json!({ "id": "a", "amountMinor": 100 }), json!({ "id": "b", "amountMinor": 200 })]).unwrap();
            l.put("expense", &[json!({ "id": "a", "amountMinor": 150 })]).unwrap();
            l.put("income", &[json!({ "id": "a", "amountMinor": 9 })]).unwrap();
            assert!(l.put("expense", &[json!({ "amountMinor": 1 })]).is_err());
            assert!(l.put("nonsense", &[json!({ "id": "x" })]).is_err());
        }
        let l = Ledger::open(&path).unwrap();
        assert_eq!(l.list("expense").unwrap(), vec![json!({ "id": "a", "amountMinor": 150 }), json!({ "id": "b", "amountMinor": 200 })]);
        assert_eq!(l.list("income").unwrap(), vec![json!({ "id": "a", "amountMinor": 9 })]);
        assert_eq!(l.delete("expense", &["a".into(), "missing".into()]).unwrap(), 1);
        assert_eq!(l.list("expense").unwrap().len(), 1);
        assert_eq!(l.list("income").unwrap().len(), 1, "kinds are separate");
    }

    #[test]
    fn a_bad_record_saves_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let l = Ledger::open(&dir.path().join("ledger.db")).unwrap();
        assert!(l.put("vendor", &[json!({ "id": "v1" }), json!({ "name": "no id" })]).is_err());
        assert!(l.list("vendor").unwrap().is_empty());
    }

    #[test]
    fn migrates_v1_expenses_table() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ledger.db");
        {
            let c = Connection::open(&path).unwrap();
            c.execute_batch(
                "CREATE TABLE expenses (id TEXT PRIMARY KEY, json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
                 INSERT INTO expenses VALUES ('e1', '{\"id\":\"e1\",\"number\":\"EXP-5001\"}', '2026-12-08', '2026-12-08');",
            )
            .unwrap();
        }
        let l = Ledger::open(&path).unwrap();
        assert_eq!(l.list("expense").unwrap(), vec![json!({ "id": "e1", "number": "EXP-5001" })]);
        drop(l);
        Ledger::open(&path).unwrap(); // second open: nothing left to migrate
    }

    #[test]
    fn backup_round_trip_is_all_or_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let l = Ledger::open(&dir.path().join("ledger.db")).unwrap();
        l.put("expense", &[json!({ "id": "e1" })]).unwrap();
        l.put("budget", &[json!({ "id": "b1" })]).unwrap();
        assert_eq!(l.next_number(5001).unwrap(), 5001);
        let (snap, next) = l.snapshot().unwrap();
        assert_eq!(next, 5002);
        assert_eq!(snap["expense"].len(), 1);

        // A bad backup changes nothing.
        let mut bad = snap.clone();
        bad.insert("income".into(), vec![json!({ "no": "id" })]);
        assert!(l.restore(&bad, 9000).is_err());
        bad.remove("income");
        bad.insert("nonsense".into(), vec![]);
        assert!(l.restore(&bad, 9000).is_err());
        assert_eq!(l.list("budget").unwrap().len(), 1);

        // A good one replaces everything, and the counter never goes backwards.
        let mut good = std::collections::BTreeMap::new();
        good.insert("income".to_string(), vec![json!({ "id": "i1" })]);
        assert_eq!(l.restore(&good, 10).unwrap(), 1);
        assert!(l.list("expense").unwrap().is_empty());
        assert_eq!(l.list("income").unwrap().len(), 1);
        assert_eq!(l.next_number(5001).unwrap(), 5002);
    }

    #[test]
    fn numbers_are_never_reused() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ledger.db");
        let l = Ledger::open(&path).unwrap();
        assert_eq!(l.next_number(5001).unwrap(), 5001);
        assert_eq!(l.next_number(5001).unwrap(), 5002);
        assert_eq!(l.next_number(6000).unwrap(), 6000);
        drop(l);
        assert_eq!(Ledger::open(&path).unwrap().next_number(5001).unwrap(), 6001);
    }
}
