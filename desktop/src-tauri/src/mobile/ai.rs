//! Optional AI assist (FR-24): improve receipt extraction with Claude.
//!
//! Off by default. When the user turns it on and saves an API key (kept in the OS keychain),
//! only the OCR text of a receipt is sent to the Claude API - never the image. The answer is
//! constrained to a JSON schema and merged with the rules-based result, which remains the
//! fallback whenever the call fails. Rust has no official Anthropic SDK, so this is a plain
//! HTTPS request to the Messages API.

use std::time::Duration;

use serde::Deserialize;
use serde_json::{json, Value};

use super::types::{ExtractedItem, ExtractedSummary};

const API_URL: &str = "https://api.anthropic.com/v1/messages";
const MODEL: &str = "claude-opus-5-5";
const KEYCHAIN_SERVICE: &str = "Spendly";
const KEYCHAIN_ACCOUNT: &str = "anthropic-api-key";

/* ---------- API key in the OS keychain ---------- */

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).map_err(|e| e.to_string())
}

pub fn api_key() -> Option<String> {
    entry().ok()?.get_password().ok().filter(|k| !k.trim().is_empty())
}

pub fn set_api_key(key: &str) -> Result<(), String> {
    let key = key.trim();
    if !key.starts_with("sk-ant-") || key.len() < 20 || key.chars().any(char::is_whitespace) {
        return Err("That doesn't look like an Anthropic API key (it starts with sk-ant-).".into());
    }
    entry()?.set_password(key).map_err(|e| e.to_string())
}

pub fn clear_api_key() -> Result<(), String> {
    match entry()?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/* ---------- Request ---------- */

const SYSTEM: &str = "You read OCR text from a single shopping receipt, bill or invoice (often from Sri Lanka, \
amounts usually in LKR) and return its details. The OCR text can contain misread characters; \
fix an obvious misread only when other numbers on the receipt confirm it (for example price x \
quantity = line amount). Use null for anything that isn't on the receipt. Write amounts as plain \
decimal strings without thousands separators (\"4719.24\"). Write dates as YYYY-MM-DD; printed \
dates are usually DD/MM/YYYY. The vendor is the shop or business that issued the receipt, not a \
heading like \"Invoice\". Total is the amount actually paid after discounts.";

fn nullable(t: &str) -> Value {
    json!({ "anyOf": [{ "type": t }, { "type": "null" }] })
}

fn schema() -> Value {
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["vendor", "date", "time", "receipt_number", "payment_method", "currency", "subtotal", "discount", "vat", "total", "items"],
        "properties": {
            "vendor": nullable("string"),
            "date": nullable("string"),
            "time": nullable("string"),
            "receipt_number": nullable("string"),
            "payment_method": { "anyOf": [{ "type": "string", "enum": ["Cash", "Card", "Bank transfer", "Cheque"] }, { "type": "null" }] },
            "currency": nullable("string"),
            "subtotal": nullable("string"),
            "discount": nullable("string"),
            "vat": nullable("string"),
            "total": nullable("string"),
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["name", "quantity", "unit_price", "amount"],
                    "properties": {
                        "name": { "type": "string" },
                        "quantity": { "type": "string" },
                        "unit_price": nullable("string"),
                        "amount": { "type": "string" }
                    }
                }
            }
        }
    })
}

fn request_body(ocr_text: &str) -> Value {
    json!({
        "model": MODEL,
        "max_tokens": 16000,
        // Simple extraction: low effort is plenty and keeps it quick and cheap.
        "output_config": { "effort": "low", "format": { "type": "json_schema", "schema": schema() } },
        // If the request is declined, let the API retry it on Anthropic's recommended fallback model.
        "fallbacks": "default",
        "system": SYSTEM,
        "messages": [{ "role": "user", "content": format!("OCR text of the receipt:\n\n{ocr_text}") }]
    })
}

#[derive(Debug, Deserialize)]
struct AiReceipt {
    vendor: Option<String>,
    date: Option<String>,
    time: Option<String>,
    receipt_number: Option<String>,
    payment_method: Option<String>,
    currency: Option<String>,
    subtotal: Option<String>,
    discount: Option<String>,
    vat: Option<String>,
    total: Option<String>,
    items: Vec<AiItem>,
}

#[derive(Debug, Deserialize)]
struct AiItem {
    name: String,
    quantity: String,
    unit_price: Option<String>,
    amount: String,
}

/// Ask Claude to read the receipt text. Errors are short, user-facing messages.
pub async fn read_receipt(api_key: &str, ocr_text: &str) -> Result<ExtractedSummary, String> {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(120)).build().map_err(|e| e.to_string())?;
    let res = client
        .post(API_URL)
        .header("x-api-key", api_key)
        .header("anthropic-version", "2023-06-01")
        .header("anthropic-beta", "server-side-fallback-2026-07-01")
        .json(&request_body(ocr_text))
        .send()
        .await
        .map_err(|e| if e.is_timeout() { "AI assist timed out.".to_string() } else { "AI assist couldn't reach the Claude API (no internet?).".to_string() })?;
    let status = res.status();
    let body: Value = res.json().await.map_err(|_| "AI assist returned an unreadable answer.".to_string())?;
    if !status.is_success() {
        let msg = body.pointer("/error/message").and_then(Value::as_str).unwrap_or("unknown error");
        return Err(match status.as_u16() {
            401 => "AI assist: the API key was rejected. Check it in Settings.".to_string(),
            429 => "AI assist is rate limited right now; rules were used instead.".to_string(),
            _ => format!("AI assist failed ({status}): {msg}"),
        });
    }
    parse_response(&body)
}

/// Turn a Messages API response into an extraction result.
fn parse_response(body: &Value) -> Result<ExtractedSummary, String> {
    match body.get("stop_reason").and_then(Value::as_str) {
        Some("refusal") => return Err("AI assist declined to read this receipt; rules were used instead.".into()),
        Some("max_tokens") => return Err("AI assist's answer was cut short; rules were used instead.".into()),
        _ => {}
    }
    let text: String = body
        .get("content")
        .and_then(Value::as_array)
        .map(|blocks| blocks.iter().filter(|b| b.get("type").and_then(Value::as_str) == Some("text")).filter_map(|b| b.get("text")?.as_str()).collect())
        .unwrap_or_default();
    let ai: AiReceipt = serde_json::from_str(text.trim()).map_err(|_| "AI assist returned an unexpected answer.".to_string())?;
    Ok(to_summary(ai))
}

/// "4,719.24" / "4719.2" / "-10" → minor units. None for anything else.
fn minor(s: &str) -> Option<i64> {
    let s = s.trim().replace(',', "");
    let (neg, s) = s.strip_prefix('-').map_or((false, s.as_str()), |r| (true, r));
    let (whole, frac) = s.split_once('.').unwrap_or((s, ""));
    if whole.is_empty() || !whole.chars().all(|c| c.is_ascii_digit()) || frac.len() > 2 || !frac.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let v = whole.parse::<i64>().ok()?.checked_mul(100)?.checked_add(format!("{frac:0<2}").parse::<i64>().ok()?)?;
    Some(if neg { -v } else { v })
}

/// "2" / "0.804" → quantity × 1000.
fn milli(s: &str) -> Option<i64> {
    let s = s.trim();
    let (whole, frac) = s.split_once('.').unwrap_or((s, ""));
    if whole.is_empty() || !whole.chars().all(|c| c.is_ascii_digit()) || frac.len() > 3 || !frac.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    whole.parse::<i64>().ok()?.checked_mul(1000)?.checked_add(format!("{frac:0<3}").parse::<i64>().ok()?)
}

fn valid_date(s: &str) -> Option<String> {
    chrono::NaiveDate::parse_from_str(s.trim(), "%Y-%m-%d").ok().map(|d| d.to_string())
}

fn to_summary(ai: AiReceipt) -> ExtractedSummary {
    let items = ai
        .items
        .into_iter()
        .filter_map(|i| {
            let total_minor = minor(&i.amount)?;
            let qty_milli = milli(&i.quantity).filter(|q| *q > 0).unwrap_or(1000);
            let unit_minor = i.unit_price.as_deref().and_then(minor).unwrap_or_else(|| total_minor * 1000 / qty_milli);
            let name = i.name.trim().to_string();
            (!name.is_empty()).then_some(ExtractedItem { name, qty_milli, unit_minor, total_minor, flag: None })
        })
        .collect();
    let vendor = ai.vendor.filter(|v| !v.trim().is_empty());
    let date = ai.date.as_deref().and_then(valid_date);
    let total_minor = ai.total.as_deref().and_then(minor).filter(|v| *v > 0);
    let confidence = [vendor.is_some(), date.is_some(), total_minor.is_some()].iter().zip([0.3f32, 0.3, 0.4]).filter(|(ok, _)| **ok).map(|(_, w)| w).sum();
    ExtractedSummary {
        vendor,
        date,
        total_minor,
        currency: ai.currency.filter(|c| c.len() == 3 && c.chars().all(|x| x.is_ascii_uppercase())).unwrap_or_else(|| "LKR".into()),
        confidence,
        receipt_number: ai.receipt_number.filter(|r| !r.trim().is_empty()),
        time: ai.time.filter(|t| t.len() >= 4 && t.len() <= 8),
        payment_method: ai.payment_method,
        subtotal_minor: ai.subtotal.as_deref().and_then(minor),
        discount_minor: ai.discount.as_deref().and_then(minor).map(i64::abs).filter(|d| *d > 0),
        items,
        vat_minor: ai.vat.as_deref().and_then(minor).filter(|v| *v > 0),
    }
}

/// Combine the AI answer with the rules-based one: AI fills and corrects header fields, and its
/// items are used when they add up better to the subtotal (or total) than the rules' items.
pub fn merge(rules: ExtractedSummary, ai: ExtractedSummary) -> ExtractedSummary {
    let target = ai.subtotal_minor.or(rules.subtotal_minor).or(ai.total_minor).or(rules.total_minor);
    let off = |items: &[ExtractedItem]| target.map_or(i64::MAX, |t| (t - items.iter().map(|i| i.qty_milli * i.unit_minor / 1000).sum::<i64>()).abs());
    let items = if !ai.items.is_empty() && (rules.items.is_empty() || off(&ai.items) <= off(&rules.items)) { ai.items } else { rules.items };
    let pick = |a: Option<String>, r: Option<String>| a.or(r);
    let vendor = pick(ai.vendor, rules.vendor);
    let date = pick(ai.date, rules.date);
    let total_minor = ai.total_minor.or(rules.total_minor);
    let confidence = [vendor.is_some(), date.is_some(), total_minor.is_some()].iter().zip([0.3f32, 0.3, 0.4]).filter(|(ok, _)| **ok).map(|(_, w)| w).sum();
    ExtractedSummary {
        vendor,
        date,
        total_minor,
        currency: ai.currency,
        confidence,
        receipt_number: pick(ai.receipt_number, rules.receipt_number),
        time: pick(ai.time, rules.time),
        payment_method: pick(ai.payment_method, rules.payment_method),
        subtotal_minor: ai.subtotal_minor.or(rules.subtotal_minor),
        discount_minor: ai.discount_minor.or(rules.discount_minor),
        items,
        vat_minor: ai.vat_minor.or(rules.vat_minor),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_uses_structured_output_and_fallbacks() {
        let b = request_body("TOTAL 100.00");
        assert_eq!(b["model"], MODEL);
        assert_eq!(b["output_config"]["format"]["type"], "json_schema");
        assert_eq!(b["output_config"]["format"]["schema"]["additionalProperties"], false);
        assert_eq!(b["fallbacks"], "default");
        assert!(b.get("thinking").is_none() && b.get("temperature").is_none());
    }

    #[test]
    fn parses_a_response_and_handles_refusals() {
        let answer = json!({
            "vendor": "SPAR", "date": "2026-12-06", "time": "18:22", "receipt_number": "0100404150140",
            "payment_method": "Card", "currency": "LKR", "subtotal": "4,719.24", "discount": "-48.24", "vat": null,
            "total": "4671.00",
            "items": [{ "name": "Long Beans", "quantity": "0.372", "unit_price": "370.00", "amount": "137.64" },
                      { "name": "Bags", "quantity": "2", "unit_price": null, "amount": "-10.00" }]
        });
        let body = json!({ "stop_reason": "end_turn", "content": [{ "type": "text", "text": answer.to_string() }] });
        let s = parse_response(&body).unwrap();
        assert_eq!((s.vendor.as_deref(), s.date.as_deref(), s.total_minor), (Some("SPAR"), Some("2026-12-06"), Some(467_100)));
        assert_eq!((s.subtotal_minor, s.discount_minor, s.vat_minor), (Some(471_924), Some(4_824), None));
        assert_eq!((s.items[0].qty_milli, s.items[0].unit_minor), (372, 37_000));
        assert_eq!((s.items[1].qty_milli, s.items[1].unit_minor, s.items[1].total_minor), (2000, -500, -1000));
        assert!((s.confidence - 1.0).abs() < f32::EPSILON);

        assert!(parse_response(&json!({ "stop_reason": "refusal", "content": [] })).unwrap_err().contains("declined"));
        assert!(parse_response(&json!({ "stop_reason": "end_turn", "content": [{ "type": "text", "text": "not json" }] })).is_err());
    }

    #[test]
    fn merge_prefers_ai_fields_and_the_items_that_add_up() {
        let rules = ExtractedSummary {
            vendor: Some("Ps Pari".into()),
            date: None,
            total_minor: Some(467_100),
            currency: "LKR".into(),
            confidence: 0.7,
            receipt_number: Some("123".into()),
            time: None,
            payment_method: None,
            subtotal_minor: Some(10_000),
            discount_minor: None,
            items: vec![ExtractedItem { name: "A".into(), qty_milli: 1000, unit_minor: 10_000, total_minor: 10_000, flag: None }],
            vat_minor: None,
        };
        let ai = ExtractedSummary {
            vendor: Some("SPAR".into()),
            date: Some("2026-12-06".into()),
            total_minor: None,
            currency: "LKR".into(),
            confidence: 0.6,
            receipt_number: None,
            time: Some("18:22".into()),
            payment_method: Some("Card".into()),
            subtotal_minor: None,
            discount_minor: None,
            items: vec![ExtractedItem { name: "B".into(), qty_milli: 1000, unit_minor: 9_000, total_minor: 9_000, flag: None }],
            vat_minor: None,
        };
        let m = merge(rules, ai);
        assert_eq!((m.vendor.as_deref(), m.date.as_deref(), m.total_minor), (Some("SPAR"), Some("2026-12-06"), Some(467_100)));
        assert_eq!(m.receipt_number.as_deref(), Some("123"));
        assert_eq!(m.items[0].name, "A", "rules' items add up to the subtotal exactly");
    }

    #[test]
    fn money_and_quantity_parsing() {
        assert_eq!(minor("1,316.00"), Some(131_600));
        assert_eq!(minor("12.5"), Some(1_250));
        assert_eq!(minor("abc"), None);
        assert_eq!(minor("1.234"), None);
        assert_eq!(milli("0.804"), Some(804));
        assert_eq!(milli("2"), Some(2000));
        assert_eq!(milli("x"), None);
    }
}
