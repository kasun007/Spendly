//! Helpers for writing user exports to disk.

use std::path::{Path, PathBuf};

/// Keep only a plain file name: no directories, no characters that are invalid on Windows.
pub fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|c| if matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') || c.is_control() { '_' } else { c })
        .collect();
    let trimmed = cleaned.trim().trim_start_matches('.').to_string();
    if trimmed.is_empty() { "spendly-export".into() } else { trimmed }
}

/// `dir/name`, or `dir/name (2).ext` and so on if that already exists.
pub fn unique_path(dir: &Path, name: &str) -> PathBuf {
    let first = dir.join(name);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    (2..)
        .map(|n| dir.join(format!("{stem} ({n}){ext}")))
        .find(|p| !p.exists())
        .expect("an unused name exists")
}

/// Write today's automatic backup (replacing an earlier one from today) and keep only the newest
/// `keep` files. Returns the path written.
pub fn write_daily_backup(dir: &Path, today: &str, json: &str, keep: usize) -> std::io::Result<PathBuf> {
    std::fs::create_dir_all(dir)?;
    let path = dir.join(format!("spendly-backup-{today}.json"));
    let tmp = dir.join(format!(".spendly-backup-{today}.json.tmp"));
    std::fs::write(&tmp, json)?;
    std::fs::rename(&tmp, &path)?; // atomic: never a half-written backup
    let mut backups = list_backups(dir)?;
    while backups.len() > keep {
        let oldest = backups.remove(0);
        let _ = std::fs::remove_file(dir.join(oldest));
    }
    Ok(path)
}

/// Automatic backup file names, oldest first (the date is in the name).
pub fn list_backups(dir: &Path) -> std::io::Result<Vec<String>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut names: Vec<String> = std::fs::read_dir(dir)?
        .filter_map(|e| e.ok())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| n.starts_with("spendly-backup-") && n.ends_with(".json"))
        .collect();
    names.sort();
    Ok(names)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_paths_and_bad_characters() {
        assert_eq!(safe_file_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_file_name("C:\\\\x\\\\report:v1?.pdf"), "report_v1_.pdf");
        assert_eq!(safe_file_name(".hidden"), "hidden");
        assert_eq!(safe_file_name("   "), "spendly-export");
    }

    #[test]
    fn keeps_the_last_seven_daily_backups() {
        let dir = tempfile::tempdir().unwrap();
        for day in 1..=9 {
            write_daily_backup(dir.path(), &format!("2026-12-0{day}"), "{}", 7).unwrap();
        }
        let names = list_backups(dir.path()).unwrap();
        assert_eq!(names.len(), 7);
        assert_eq!(names.first().unwrap(), "spendly-backup-2026-12-03.json");
        // Same day again replaces rather than adds.
        write_daily_backup(dir.path(), "2026-12-09", "{\"v\":2}", 7).unwrap();
        assert_eq!(list_backups(dir.path()).unwrap().len(), 7);
        assert_eq!(std::fs::read_to_string(dir.path().join("spendly-backup-2026-12-09.json")).unwrap(), "{\"v\":2}");
    }

    #[test]
    fn never_overwrites() {
        let dir = tempfile::tempdir().unwrap();
        let a = unique_path(dir.path(), "r.csv");
        std::fs::write(&a, "x").unwrap();
        let b = unique_path(dir.path(), "r.csv");
        assert_eq!(b.file_name().unwrap(), "r (2).csv");
        std::fs::write(&b, "x").unwrap();
        assert_eq!(unique_path(dir.path(), "r.csv").file_name().unwrap(), "r (3).csv");
    }
}
