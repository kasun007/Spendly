//! Interim durable store for expenses the user creates or approves on the desktop (including
//! everything approved from a paired phone), so they survive restarts before the full M2 ledger
//! (docs/design.md §4) replaces it. Rows are the UI's `Expense` objects stored as JSON; the
//! frontend owns their shape. Expense numbers come from a persistent counter so they're never reused.

use std::{path::Path, sync::Mutex};

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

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
             CREATE TABLE IF NOT EXISTS expenses (
               id TEXT PRIMARY KEY,
               json TEXT NOT NULL,
               created_at TEXT NOT NULL,
               updated_at TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
        )?;
        Ok(Self { conn: Mutex::new(conn) })
    }

    fn db(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// All stored expenses, oldest first.
    pub fn list(&self) -> rusqlite::Result<Vec<Value>> {
        let db = self.db();
        let mut stmt = db.prepare("SELECT json FROM expenses ORDER BY created_at, id")?;
        let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
        Ok(rows.filter_map(|r| r.ok()).filter_map(|s| serde_json::from_str(&s).ok()).collect())
    }

    /// Insert or replace an expense. It must be a JSON object with a string `id`.
    pub fn put(&self, expense: &Value) -> Result<(), String> {
        let id = expense.get("id").and_then(Value::as_str).filter(|s| !s.is_empty()).ok_or("Expense has no id.")?;
        let now = chrono::Utc::now().to_rfc3339();
        self.db()
            .execute(
                "INSERT INTO expenses (id, json, created_at, updated_at) VALUES (?1, ?2, ?3, ?3)
                 ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at",
                params![id, expense.to_string(), now],
            )
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn delete(&self, ids: &[String]) -> rusqlite::Result<usize> {
        let db = self.db();
        let mut n = 0;
        for id in ids {
            n += db.execute("DELETE FROM expenses WHERE id = ?1", [id])?;
        }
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
    fn stores_updates_and_deletes_expenses_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("ledger.db");
        {
            let l = Ledger::open(&path).unwrap();
            l.put(&json!({ "id": "a", "amountMinor": 100 })).unwrap();
            l.put(&json!({ "id": "b", "amountMinor": 200 })).unwrap();
            l.put(&json!({ "id": "a", "amountMinor": 150 })).unwrap();
            assert!(l.put(&json!({ "amountMinor": 1 })).is_err());
        }
        let l = Ledger::open(&path).unwrap();
        let rows = l.list().unwrap();
        assert_eq!(rows, vec![json!({ "id": "a", "amountMinor": 150 }), json!({ "id": "b", "amountMinor": 200 })]);
        assert_eq!(l.delete(&["a".into(), "missing".into()]).unwrap(), 1);
        assert_eq!(l.list().unwrap().len(), 1);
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
