//! Receipt processing after upload: validate → enhance → OCR (when Tesseract is available)
//! → rules-based extraction → ready for review. Every stage change is persisted and broadcast.
//! This is the first slice of the M3 pipeline in docs/design.md §5.

use std::{
    io::Cursor,
    path::{Path, PathBuf},
    process::Stdio,
    sync::OnceLock,
    time::Duration,
};

use image::{imageops, DynamicImage, ImageReader};
use regex::Regex;

use super::error::ApiError;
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

    // 1. Enhance
    stage(state, id, ReceiptStage::Enhancing, None);
    let enhanced = if is_pdf {
        None
    } else {
        let out = original.with_file_name(format!("{id}.enhanced.png"));
        let (src, dst) = (original.clone(), out.clone());
        tokio::task::spawn_blocking(move || enhance(&src, &dst))
            .await
            .map_err(|e| ApiError::Internal(e.to_string()))??;
        state.store.set_enhanced(id, &out.to_string_lossy())?;
        Some(out)
    };

    // 2. OCR
    stage(state, id, ReceiptStage::Ocr, None);
    let text = match (&state.tesseract, &enhanced) {
        (Some(bin), Some(img)) => match run_tesseract(bin, img).await {
            Ok(t) => {
                state.store.set_ocr(id, true, Some(&t))?;
                Some(t)
            }
            Err(msg) => {
                state.store.set_ocr(id, false, None)?;
                stage(state, id, ReceiptStage::Ocr, Some(&msg));
                None
            }
        },
        (None, _) => {
            state.store.set_ocr(id, false, None)?;
            None
        }
        (Some(_), None) => {
            state.store.set_ocr(id, false, None)?;
            None
        }
    };

    // 3. Extract
    stage(state, id, ReceiptStage::Extracting, None);
    let extracted = text.as_deref().map(extract);
    state.store.set_extracted(id, extracted.as_ref())?;

    // 4. Ready for review on the desktop
    let detail = match (&text, is_pdf, state.tesseract.is_some()) {
        (Some(_), _, _) => None,
        (None, true, _) => Some("PDF received. Page rendering for OCR arrives with the full pipeline; enter details on the desktop."),
        (None, false, false) => Some("Text recognition isn't installed on the desktop. Enter the details there."),
        (None, false, true) => Some("Couldn't read text from this photo. Enter the details on the desktop."),
    };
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

async fn run_tesseract(bin: &Path, img: &Path) -> Result<String, String> {
    let fut = tokio::process::Command::new(bin)
        .arg(img)
        .arg("stdout")
        .args(["-l", "eng", "--psm", "4"])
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

/* ---------- Extraction (rules first; see design §5 step 4) ---------- */

fn re(cell: &'static OnceLock<Regex>, pat: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pat).expect("valid regex"))
}

/// Parse an amount like "6,195.00" or "6195.5" into minor units, integer-only.
pub fn parse_amount(s: &str) -> Option<i64> {
    static AMOUNT: OnceLock<Regex> = OnceLock::new();
    let caps = re(&AMOUNT, r"(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?").captures(s)?;
    let whole: i64 = caps.get(1)?.as_str().replace(',', "").parse().ok()?;
    let cents: i64 = caps.get(2).map(|m| format!("{:0<2}", m.as_str()).parse().unwrap_or(0)).unwrap_or(0);
    whole.checked_mul(100)?.checked_add(cents)
}

pub fn extract(text: &str) -> ExtractedSummary {
    static DATE: OnceLock<Regex> = OnceLock::new();
    static TOTAL: OnceLock<Regex> = OnceLock::new();
    static SUB: OnceLock<Regex> = OnceLock::new();
    static CURRENCY: OnceLock<Regex> = OnceLock::new();
    static HEADING: OnceLock<Regex> = OnceLock::new();

    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let mut score = 0.0f32;

    // Vendor: first line in the top 5 that is mostly letters and isn't a document heading
    // such as "Invoice" or "Tax invoice".
    let heading = re(
        &HEADING,
        r"(?i)^[^a-z]*((tax|sales|cash|retail|commercial|original|duplicate|customer)\s+)*(invoice|receipt|bill|cash\s+sale|copy|welcome|thank\s+you)[^a-z]*$",
    );
    let vendor = lines.iter().take(5).find(|l| {
        let letters = l.chars().filter(|c| c.is_alphabetic()).count();
        letters >= 3 && letters * 10 >= l.chars().count() * 6 && !heading.is_match(l)
    });
    let vendor = vendor.map(|v| title_case(v));
    if vendor.is_some() {
        score += 0.3;
    }

    // Date: DD/MM/YYYY, DD-MM-YYYY or DD.MM.YY
    let date = re(&DATE, r"\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})\b").captures(text).and_then(|c| {
        let d: u32 = c[1].parse().ok()?;
        let m: u32 = c[2].parse().ok()?;
        let mut y: i32 = c[3].parse().ok()?;
        if y < 100 {
            y += 2000;
        }
        chrono::NaiveDate::from_ymd_opt(y, m, d).map(|nd| nd.format("%Y-%m-%d").to_string())
    });
    if date.is_some() {
        score += 0.3;
    }

    // Total: last line with TOTAL that isn't SUB TOTAL.
    let total_re = re(&TOTAL, r"(?i)\b(grand\s+)?total\b");
    let sub_re = re(&SUB, r"(?i)\bsub\s*-?\s*total\b");
    let total_minor = lines
        .iter()
        .rev()
        .filter(|l| total_re.is_match(l) && !sub_re.is_match(l))
        .find_map(|l| l.rsplit(|c: char| c.is_whitespace()).find_map(parse_amount));
    if total_minor.is_some() {
        score += 0.4;
    }

    let currency = re(&CURRENCY, r"\b(LKR|USD|EUR|GBP|INR)\b")
        .captures(text)
        .map(|c| c[1].to_string())
        .unwrap_or_else(|| "LKR".into());

    ExtractedSummary { vendor, date, total_minor, currency, confidence: score }
}

fn title_case(s: &str) -> String {
    s.split_whitespace()
        .map(|w| {
            let mut c = w.chars();
            match c.next() {
                Some(f) => f.to_uppercase().collect::<String>() + &c.as_str().to_lowercase(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "COLOMBO FRESH GROCERS\nNo. 214, Galle Road, Colombo 03\nReceipt No: 0045821\nDate: 05/12/2026   Time: 18:42\nBASMATI RICE 5KG  1 x 2,450.00  2,450.00\nSUB TOTAL 6,395.00\nDISCOUNT -200.00\nTOTAL 6,195.00\nVISA ****4821 6,195.00\n";

    #[test]
    fn extracts_vendor_date_total() {
        let e = extract(SAMPLE);
        assert_eq!(e.vendor.as_deref(), Some("Colombo Fresh Grocers"));
        assert_eq!(e.date.as_deref(), Some("2026-12-05"));
        assert_eq!(e.total_minor, Some(619_500));
        assert_eq!(e.currency, "LKR");
        assert!((e.confidence - 1.0).abs() < f32::EPSILON);
    }

    #[test]
    fn skips_document_headings_for_vendor() {
        let text = "Invoice\n\nCOMPUTER CABLE LANKA\n\nSHOWROOM : 1F26, 1ST FLOOR, UNITY PLAZA. COLOMBO 04.\nTEL : 0773992091 / 0773752552\nParty Details : CASH Time - 15:01:18\nDate - 13/06/2026\nDue Date - 13/06/2026\nInvoice No - 57261\n750.00 750.00\nItem\nUSB PRINTER 1.5M\n| Total 750.00\n";
        let e = extract(text);
        assert_eq!(e.vendor.as_deref(), Some("Computer Cable Lanka"));
        assert_eq!(e.date.as_deref(), Some("2026-06-13"));
        assert_eq!(e.total_minor, Some(75_000));
        assert_eq!(extract("TAX INVOICE\nKeells Super\nTOTAL 1,200.00").vendor.as_deref(), Some("Keells Super"));
        assert_eq!(extract("Thank You\nCargills Food City").vendor.as_deref(), Some("Cargills Food City"));
    }

    #[test]
    fn parses_amounts_without_floats() {
        assert_eq!(parse_amount("6,195.00"), Some(619_500));
        assert_eq!(parse_amount("12.5"), Some(1_250));
        assert_eq!(parse_amount("999"), Some(99_900));
        assert_eq!(parse_amount("abc"), None);
    }

    #[test]
    fn sniffs_magic_bytes() {
        assert_eq!(sniff_mime(&[0xFF, 0xD8, 0xFF, 0xE0]).unwrap().0, "image/jpeg");
        assert_eq!(sniff_mime(b"%PDF-1.7").unwrap().0, "application/pdf");
        assert_eq!(sniff_mime(b"RIFF\0\0\0\0WEBPVP8 ").unwrap().0, "image/webp");
        assert!(sniff_mime(b"<html>").is_none());
        assert!(sniff_mime(b"MZ\x90\0").is_none());
    }
}
