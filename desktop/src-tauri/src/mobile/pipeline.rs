//! Receipt processing after upload: validate → enhance → OCR (when Tesseract is available)
//! → rules-based extraction → ready for review. Every stage change is persisted and broadcast.
//! This is the first slice of the M3 pipeline in docs/design.md §5.

use std::{
    io::Cursor,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use image::{imageops, DynamicImage, ImageReader};

use super::error::ApiError;
use super::extract::{extract_with, PASS_SEPARATOR};
use super::types::*;
use super::AppState;

/* ---------- File validation ---------- */

/// Identify an upload by its magic bytes. Client-declared content types and names are ignored.
pub fn sniff_mime(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some(("image/jpeg", "jpg"))
    } else if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some(("image/png", "png"))
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some(("image/webp", "webp"))
    } else if bytes.starts_with(b"%PDF-") {
        Some(("application/pdf", "pdf"))
    } else {
        None
    }
}

/// Check image dimensions without fully decoding. PDFs only get the magic-byte check here.
pub fn validate_upload(bytes: &[u8], mime: &str) -> Result<(), ApiError> {
    if mime == "application/pdf" {
        return Ok(());
    }
    let reader = ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|_| ApiError::UnsupportedMediaType("Couldn't read this image.".into()))?;
    let (w, h) = reader
        .into_dimensions()
        .map_err(|_| ApiError::UnsupportedMediaType("The image is damaged or not a supported format.".into()))?;
    if w == 0 || h == 0 || w > MAX_IMAGE_SIDE || h > MAX_IMAGE_SIDE {
        return Err(ApiError::UnsupportedMediaType(format!(
            "Image is {w}×{h}px; the maximum is {MAX_IMAGE_SIDE}px per side."
        )));
    }
    Ok(())
}

/* ---------- OCR engine discovery ---------- */

/// Locate a `tesseract` binary. GUI apps on macOS don't inherit the shell PATH, so also check
/// common Homebrew locations. `SPENDLY_TESSERACT` overrides discovery.
pub fn find_tesseract() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("SPENDLY_TESSERACT") {
        let p = PathBuf::from(p);
        return p.is_file().then_some(p);
    }
    let mut dirs: Vec<PathBuf> = std::env::var_os("PATH").map(|p| std::env::split_paths(&p).collect()).unwrap_or_default();
    dirs.extend(["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "C:\\Program Files\\Tesseract-OCR"].map(PathBuf::from));
    let exe = if cfg!(windows) { "tesseract.exe" } else { "tesseract" };
    dirs.into_iter().map(|d| d.join(exe)).find(|p| p.is_file())
}

/// Languages the installed Tesseract can read (e.g. ["eng", "osd", "sin"]).
pub fn tesseract_languages(bin: &Path) -> Vec<String> {
    std::process::Command::new(bin)
        .arg("--list-langs")
        .output()
        .ok()
        .map(|o| {
            String::from_utf8_lossy(&o.stdout)
                .lines()
                .chain(String::from_utf8_lossy(&o.stderr).lines())
                .map(str::trim)
                .filter(|l| !l.is_empty() && !l.contains(' ') && l.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// Render a PDF's first page to PNG: macOS `sips`, or poppler's `pdftoppm` where installed.
async fn render_pdf_first_page(pdf: &Path, out: &Path) -> Option<PathBuf> {
    let run = |mut cmd: tokio::process::Command| async move {
        let r = tokio::time::timeout(Duration::from_secs(30), cmd.kill_on_drop(true).stdout(Stdio::null()).stderr(Stdio::null()).status()).await;
        matches!(r, Ok(Ok(st)) if st.success())
    };
    if cfg!(target_os = "macos") {
        let mut cmd = tokio::process::Command::new("/usr/bin/sips");
        cmd.args(["-s", "format", "png"]).arg(pdf).arg("--out").arg(out);
        if run(cmd).await && out.exists() {
            return Some(out.to_path_buf());
        }
    }
    let prefix = out.with_extension("");
    for dir in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin"] {
        let bin = Path::new(dir).join("pdftoppm");
        if bin.is_file() {
            let mut cmd = tokio::process::Command::new(bin);
            cmd.args(["-png", "-r", "200", "-f", "1", "-l", "1", "-singlefile"]).arg(pdf).arg(&prefix);
            if run(cmd).await && out.exists() {
                return Some(out.to_path_buf());
            }
        }
    }
    None
}

/* ---------- Pipeline ---------- */

pub async fn process(state: AppState, receipt_id: String) {
    if let Err(e) = run(&state, &receipt_id).await {
        let detail = match &e {
            ApiError::Internal(d) => {
                eprintln!("[spendly mobile] processing {receipt_id} failed: {d}");
                "Processing failed on the desktop. Open it there to enter details by hand.".to_string()
            }
            other => other.to_string(),
        };
        let _ = state.store.set_stage(&receipt_id, ReceiptStage::Failed, Some(&detail));
        state.broadcast_receipt(&receipt_id);
    }
}

async fn run(state: &AppState, id: &str) -> Result<(), ApiError> {
    let row = state.store.get_receipt(id)?.ok_or(ApiError::NotFound)?;
    let original = PathBuf::from(&row.stored_path);
    let is_pdf = row.summary.mime == "application/pdf";

    // 1. Enhance (a PDF's first page is rendered to an image first)
    stage(state, id, ReceiptStage::Enhancing, None);
    let source = if is_pdf { render_pdf_first_page(&original, &original.with_file_name(format!("{id}.page1.png"))).await } else { Some(original.clone()) };
    let enhanced = match source {
        None => None,
        Some(src) => {
            let out = original.with_file_name(format!("{id}.enhanced.png"));
            let dst = out.clone();
            tokio::task::spawn_blocking(move || enhance(&src, &dst))
                .await
                .map_err(|e| ApiError::Internal(e.to_string()))??;
            state.store.set_enhanced(id, &out.to_string_lossy())?;
            Some(out)
        }
    };

    // 2. OCR
    stage(state, id, ReceiptStage::Ocr, None);
    let text = match (&state.tesseract, &enhanced) {
        (Some(bin), Some(img)) => {
            // Two layouts: mode 4 reads headers well, mode 6 keeps table rows together.
            let langs = state.ocr_languages();
            let (columns, table) = tokio::join!(run_tesseract(bin, img, "4", &langs), run_tesseract(bin, img, "6", &langs));
            match (columns, table) {
                (Ok(a), Ok(b)) => Some(format!("{a}{PASS_SEPARATOR}{b}")),
                (Ok(t), Err(_)) | (Err(_), Ok(t)) => Some(t),
                (Err(msg), Err(_)) => {
                    state.store.set_ocr(id, false, None)?;
                    stage(state, id, ReceiptStage::Ocr, Some(&msg));
                    None
                }
            }
        }
        _ => {
            state.store.set_ocr(id, false, None)?;
            None
        }
    };
    if let Some(t) = &text {
        state.store.set_ocr(id, true, Some(t))?;
    }

    // 3. Extract
    stage(state, id, ReceiptStage::Extracting, None);
    let known: Vec<String> = state.vendors().iter().map(|v| v.name.clone()).collect();
    let mut extracted = text.as_deref().map(|t| extract_with(t, &known));
    // Optional AI assist: only the OCR text is sent, and only when the user turned it on.
    let mut ai_note: Option<String> = None;
    if let (Some(t), true) = (&text, state.ai_assist.load(std::sync::atomic::Ordering::Relaxed)) {
        if let Some(key) = super::ai::api_key() {
            let readable = t.replace(PASS_SEPARATOR, "\n--- second OCR pass (table layout) ---\n");
            match super::ai::read_receipt(&key, &readable).await {
                Ok(ai) => extracted = Some(match extracted.take() {
                    Some(rules) => super::ai::merge(rules, ai),
                    None => ai,
                }),
                Err(msg) => ai_note = Some(msg),
            }
        }
    }
    state.store.set_extracted(id, extracted.as_ref())?;

    // 4. Ready for review on the desktop
    let detail = match (&text, is_pdf, state.tesseract.is_some()) {
        (Some(_), _, _) => None,
        (None, true, _) if enhanced.is_none() => Some("This PDF couldn't be turned into an image on this computer. Enter the details by hand."),
        (None, true, false) => Some("Text recognition isn't installed on the desktop. Enter the details there."),
        (None, true, true) => Some("Couldn't read text from this PDF. Enter the details on the desktop."),
        (None, false, false) => Some("Text recognition isn't installed on the desktop. Enter the details there."),
        (None, false, true) => Some("Couldn't read text from this photo. Enter the details on the desktop."),
    };
    let detail = ai_note.as_deref().or(detail);
    stage(state, id, ReceiptStage::ReadyForReview, detail);
    Ok(())
}

fn stage(state: &AppState, id: &str, s: ReceiptStage, detail: Option<&str>) {
    let _ = state.store.set_stage(id, s, detail);
    state.broadcast_receipt(id);
}

/// Grayscale, normalise contrast, cap the long side at 2400px, save as PNG for OCR.
pub fn enhance(src: &Path, dst: &Path) -> Result<(), ApiError> {
    let img = ImageReader::open(src)?
        .with_guessed_format()?
        .decode()
        .map_err(|e| ApiError::UnsupportedMediaType(format!("Couldn't decode the image: {e}")))?;
    let img = cap_size(img, 2400);
    let gray = imageops::grayscale(&img);
    let stretched = stretch_contrast(gray);
    stretched.save(dst).map_err(|e| ApiError::Internal(e.to_string()))?;
    Ok(())
}

fn cap_size(img: DynamicImage, max_side: u32) -> DynamicImage {
    let (w, h) = (img.width(), img.height());
    if w.max(h) <= max_side {
        return img;
    }
    img.resize(max_side, max_side, imageops::FilterType::Triangle)
}

/// Linear contrast stretch between the 2nd and 98th percentile.
fn stretch_contrast(mut img: image::GrayImage) -> image::GrayImage {
    let mut hist = [0u64; 256];
    for p in img.pixels() {
        hist[p.0[0] as usize] += 1;
    }
    let total: u64 = hist.iter().sum();
    if total == 0 {
        return img;
    }
    let pct = |target: f64| -> u8 {
        let mut acc = 0u64;
        for (i, c) in hist.iter().enumerate() {
            acc += c;
            if acc as f64 >= target * total as f64 {
                return i as u8;
            }
        }
        255
    };
    let (lo, hi) = (pct(0.02), pct(0.98));
    if hi <= lo {
        return img;
    }
    let range = (hi - lo) as f32;
    for p in img.pixels_mut() {
        let v = ((p.0[0].saturating_sub(lo)) as f32 / range * 255.0).clamp(0.0, 255.0);
        p.0[0] = v as u8;
    }
    img
}

async fn run_tesseract(bin: &Path, img: &Path, psm: &str, langs: &str) -> Result<String, String> {
    let fut = tokio::process::Command::new(bin)
        .arg(img)
        .arg("stdout")
        .args(["-l", langs, "--psm", psm, "-c", "preserve_interword_spaces=1"])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .output();
    match tokio::time::timeout(Duration::from_secs(60), fut).await {
        Err(_) => Err("Text recognition timed out after 60 seconds.".into()),
        Ok(Err(e)) => Err(format!("Couldn't start text recognition: {e}")),
        Ok(Ok(out)) if !out.status.success() => Err("Text recognition failed on this image.".into()),
        Ok(Ok(out)) => Ok(String::from_utf8_lossy(&out.stdout).into_owned()),
    }
}

/// Re-process receipts waiting for review with the current rules: photos go through OCR again
/// (so they get every OCR pass), anything else is re-extracted from its stored text.
pub fn reextract_pending(state: &AppState) {
    let known: Vec<String> = state.vendors().iter().map(|v| v.name.clone()).collect();
    for r in state.store.receipts_in_stage(ReceiptStage::ReadyForReview).unwrap_or_default() {
        if state.tesseract.is_some() && r.mime != "application/pdf" {
            tokio::spawn(process(state.clone(), r.id));
            continue;
        }
        let Ok(Some(row)) = state.store.get_receipt(&r.id) else { continue };
        if let Some(text) = row.ocr_text.filter(|t| !t.trim().is_empty()) {
            if state.store.set_extracted(&r.id, Some(&extract_with(&text, &known))).is_ok() {
                state.broadcast_receipt(&r.id);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_magic_bytes() {
        assert_eq!(sniff_mime(&[0xFF, 0xD8, 0xFF, 0xE0]).unwrap().0, "image/jpeg");
        assert_eq!(sniff_mime(b"%PDF-1.7").unwrap().0, "application/pdf");
        assert_eq!(sniff_mime(b"RIFF\0\0\0\0WEBPVP8 ").unwrap().0, "image/webp");
        assert!(sniff_mime(b"<html>").is_none());
        assert!(sniff_mime(b"MZ\x90\0").is_none());
    }
}
