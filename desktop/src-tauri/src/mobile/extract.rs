//! Rules-based extraction from OCR text: vendor, date, time, receipt number, payment method,
//! subtotal, discount, total and line items. This is the "rules first" step of design §5 step 4;
//! everything it finds is a suggestion the user confirms on the desktop.
//!
//! OCR runs twice on each photo (see `pipeline`): page-segmentation mode 4 reads headers well,
//! mode 6 keeps table rows together. The texts are stored joined by [`PASS_SEPARATOR`]; header
//! fields come from the first pass that has them, and items from whichever pass adds up best.

use std::sync::OnceLock;

use regex::Regex;

use super::types::{ExtractedItem, ExtractedSummary};

/// Bump when the extraction rules (or OCR passes) change: receipts still waiting for review
/// are processed again at the next start-up.
pub const EXTRACTOR_VERSION: &str = "4";

/// Joins the OCR passes in the stored text.
pub const PASS_SEPARATOR: &str = "\n<<<spendly:table-pass>>>\n";

fn re(cell: &'static OnceLock<Regex>, pat: &str) -> &'static Regex {
    cell.get_or_init(|| Regex::new(pat).expect("valid regex"))
}

/// Well-known Sri Lankan retail chains, matched anywhere in the text (logos often OCR badly,
/// but the name usually appears again in a footer, email or web address). (pattern, display name)
const KNOWN_CHAINS: &[(&str, &str)] = &[
    ("spar", "SPAR"),
    ("keells", "Keells"),
    ("cargills", "Cargills Food City"),
    ("food city", "Cargills Food City"),
    ("arpico", "Arpico"),
    ("glomark", "Glomark"),
    ("laugfs", "Laugfs"),
    ("sathosa", "Lanka Sathosa"),
    ("softlogic", "Softlogic"),
    ("abans", "Abans"),
    ("singer", "Singer"),
    ("odel", "Odel"),
    ("healthguard", "Healthguard"),
    ("lanka ioc", "Lanka IOC"),
    ("ceypetco", "Ceypetco"),
    ("kfc", "KFC"),
    ("pizza hut", "Pizza Hut"),
    ("mcdonald", "McDonald's"),
    ("burger king", "Burger King"),
    ("dialog", "Dialog"),
    ("mobitel", "SLT-Mobitel"),
];

pub fn extract(text: &str) -> ExtractedSummary {
    extract_with(text, &[])
}

/// `known_vendors` are the user's vendor names; a whole-word match anywhere in the text beats
/// the "first line of letters" guess.
pub fn extract_with(text: &str, known_vendors: &[String]) -> ExtractedSummary {
    let passes: Vec<Vec<&str>> = text
        .split(PASS_SEPARATOR)
        .map(|t| t.lines().map(str::trim).filter(|l| !l.is_empty()).collect())
        .collect();
    let first = |f: &dyn Fn(&[&str]) -> Option<String>| passes.iter().find_map(|p| f(p));
    let first_minor = |f: &dyn Fn(&[&str]) -> Option<i64>| passes.iter().find_map(|p| f(p));

    let vendor = known_vendor(text, known_vendors).or_else(|| first(&heading_vendor));
    let date = first(&|l| find_date(&l.join("\n")));
    let time = first(&find_time);
    let receipt_number = first(&find_receipt_number);
    let payment_method = first(&find_payment_method);
    let total_minor = first_minor(&find_total);
    let subtotal_minor = first_minor(&find_subtotal);
    let discount_minor = first_minor(&find_discount).or_else(|| match (subtotal_minor, total_minor) {
        (Some(s), Some(t)) if s > t => Some(s - t),
        _ => None,
    });

    // Items: the pass whose items add up closest to the subtotal (or total); ties go to more items.
    let target = subtotal_minor.or(total_minor);
    let items = passes
        .iter()
        .map(|p| parse_items(p, target))
        .min_by_key(|items| {
            let sum: i64 = items.iter().map(line_value).sum();
            (target.map_or(0, |t| (t - sum).abs()), std::cmp::Reverse(items.len()))
        })
        .unwrap_or_default();

    let mut score = 0.0f32;
    for (found, weight) in [(vendor.is_some(), 0.3), (date.is_some(), 0.3), (total_minor.is_some(), 0.4)] {
        if found {
            score += weight;
        }
    }

    let currency = {
        static CURRENCY: OnceLock<Regex> = OnceLock::new();
        re(&CURRENCY, r"\b(LKR|USD|EUR|GBP|INR)\b").captures(text).map(|c| c[1].to_string()).unwrap_or_else(|| "LKR".into())
    };

    ExtractedSummary {
        vendor,
        date,
        total_minor,
        currency,
        confidence: score,
        receipt_number,
        time,
        payment_method,
        subtotal_minor,
        discount_minor,
        items,
        vat_minor: None,
    }
}

/* ---------- Header fields ---------- */

fn known_vendor(text: &str, known_vendors: &[String]) -> Option<String> {
    let lower = text.to_lowercase();
    let mut best: Option<(usize, String)> = None;
    let user = known_vendors.iter().map(|n| (n.to_lowercase(), n.clone()));
    let chains = KNOWN_CHAINS.iter().map(|(p, n)| (p.to_string(), n.to_string()));
    for (pattern, name) in user.chain(chains) {
        if pattern.len() < 3 {
            continue;
        }
        let Ok(rx) = Regex::new(&format!(r"\b{}\b", regex::escape(&pattern))) else { continue };
        if let Some(m) = rx.find(&lower) {
            // Earliest mention wins: the header is more reliable than an ad in the footer.
            if best.as_ref().is_none_or(|(pos, _)| m.start() < *pos) {
                best = Some((m.start(), name));
            }
        }
    }
    best.map(|(_, name)| name)
}

/// First line in the top 5 that is mostly letters and isn't a document heading like "Invoice".
fn heading_vendor(lines: &[&str]) -> Option<String> {
    static HEADING: OnceLock<Regex> = OnceLock::new();
    let heading = re(
        &HEADING,
        r"(?i)^[^a-z]*((tax|sales|cash|retail|commercial|original|duplicate|customer)\s+)*(invoice|receipt|bill|cash\s+sale|copy|welcome|thank\s+you)[^a-z]*$",
    );
    lines
        .iter()
        .take(5)
        .find(|l| {
            let letters = l.chars().filter(|c| c.is_alphabetic()).count();
            letters >= 3 && letters * 10 >= l.chars().count() * 6 && !heading.is_match(l)
        })
        .map(|v| title_case(v))
}

/// First valid date in DD/MM/YYYY (also - and .) or YYYY-MM-DD order, whichever appears first.
pub(crate) fn find_date(text: &str) -> Option<String> {
    static DMY: OnceLock<Regex> = OnceLock::new();
    static YMD: OnceLock<Regex> = OnceLock::new();
    let valid = |y: i32, m: u32, d: u32| {
        (2000..=2100)
            .contains(&y)
            .then(|| chrono::NaiveDate::from_ymd_opt(y, m, d))
            .flatten()
            .map(|nd| nd.format("%Y-%m-%d").to_string())
    };
    let dmy = re(&DMY, r"\b(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})\b").captures_iter(text).find_map(|c| {
        let mut y: i32 = c[3].parse().ok()?;
        if y < 100 {
            y += 2000;
        }
        Some((c.get(0)?.start(), valid(y, c[2].parse().ok()?, c[1].parse().ok()?)?))
    });
    let ymd = re(&YMD, r"\b(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})\b")
        .captures_iter(text)
        .find_map(|c| Some((c.get(0)?.start(), valid(c[1].parse().ok()?, c[2].parse().ok()?, c[3].parse().ok()?)?)));
    [dmy, ymd].into_iter().flatten().min_by_key(|(pos, _)| *pos).map(|(_, d)| d)
}

/// "HH:mm" from a line mentioning the time, else the first clock-like value.
fn find_time(lines: &[&str]) -> Option<String> {
    static CLOCK: OnceLock<Regex> = OnceLock::new();
    static LABEL: OnceLock<Regex> = OnceLock::new();
    let clock = re(&CLOCK, r"\b([01]?\d|2[0-3]):([0-5]\d)\b");
    let label = re(&LABEL, r"(?i)\btime\b");
    let in_line = |l: &&str| clock.captures(l).map(|c| format!("{:0>2}:{}", &c[1], &c[2]));
    lines.iter().filter(|l| label.is_match(l)).find_map(in_line).or_else(|| lines.iter().find_map(in_line))
}

fn find_receipt_number(lines: &[&str]) -> Option<String> {
    static NUMBER: OnceLock<Regex> = OnceLock::new();
    re(
        &NUMBER,
        r"(?i)\b(?:invoice|inv|receipt|rcpt|bill|txn|transaction)\.?\s*(?:no|num|number|#)\.?\s*[:#+\-.]*\s*([A-Z0-9][A-Z0-9\-/]{2,})",
    )
    .captures(&lines.join("\n"))
    .map(|c| c[1].to_string())
}

fn find_payment_method(lines: &[&str]) -> Option<String> {
    static CARD: OnceLock<Regex> = OnceLock::new();
    static CASH: OnceLock<Regex> = OnceLock::new();
    static BANK: OnceLock<Regex> = OnceLock::new();
    static CHEQUE: OnceLock<Regex> = OnceLock::new();
    let text = lines.join("\n");
    if re(&CARD, r"(?i)\b(visa|master\s*card|amex|american\s+express|debit\s+card|credit\s+card|card\s+payment|cards?)\b").is_match(&text) {
        Some("Card".into())
    } else if re(&CASH, r"(?i)\bcash\b").is_match(&text) {
        Some("Cash".into())
    } else if re(&BANK, r"(?i)\b(bank|online)\s+transfer\b").is_match(&text) {
        Some("Bank transfer".into())
    } else if re(&CHEQUE, r"(?i)\bcheque\b").is_match(&text) {
        Some("Cheque".into())
    } else {
        None
    }
}

/* ---------- Totals ---------- */

/// The amount actually paid. Checks labels from most to least specific, so "NET AMOUNT" beats
/// "GROSS AMOUNT", and "TOTAL QUANTITY" or "TOTAL DISCOUNT" are never mistaken for the total.
pub(crate) fn find_total(lines: &[&str]) -> Option<i64> {
    static STRONG: OnceLock<Regex> = OnceLock::new();
    static TOTAL: OnceLock<Regex> = OnceLock::new();
    static NOT_TOTAL: OnceLock<Regex> = OnceLock::new();
    static PAYMENT: OnceLock<Regex> = OnceLock::new();
    let strong = re(
        &STRONG,
        r"(?i)\b(net\s+(amount|total|payable)|grand\s+total|amount\s+(due|payable)|balance\s+due|total\s+(due|payable|amount)|bill\s+total)\b",
    );
    let total = re(&TOTAL, r"(?i)\btotal\b");
    let not_total = re(&NOT_TOTAL, r"(?i)\b(sub\s*-?\s*total|discount|quantity|qty|items?|savings?|saved|tax|vat|points)\b");
    let payment = re(&PAYMENT, r"(?i)\b(visa|master\s*card|amex|card|cash|paid|tendered)\b");

    let amount_on = |l: &&str| line_amount(l).filter(|v| *v > 0);
    let last_match = |pred: &dyn Fn(&str) -> bool| lines.iter().rev().filter(|l| pred(l)).find_map(amount_on);

    last_match(&|l| strong.is_match(l))
        .or_else(|| last_match(&|l| total.is_match(l) && !not_total.is_match(l)))
        .or_else(|| last_match(&|l| payment.is_match(l) && !not_total.is_match(l)))
}

fn find_subtotal(lines: &[&str]) -> Option<i64> {
    static SUB: OnceLock<Regex> = OnceLock::new();
    let sub = re(&SUB, r"(?i)\b(sub\s*-?\s*total|gross\s+(amount|total|value)|total\s+before\s+discount)\b");
    lines.iter().filter(|l| sub.is_match(l)).find_map(|l| line_amount(l)).filter(|v| *v > 0)
}

/// An explicit discount line in the totals block ("TOTAL DISCOUNT 48.24", "DISCOUNT -200.00").
fn find_discount(lines: &[&str]) -> Option<i64> {
    static DISC: OnceLock<Regex> = OnceLock::new();
    let disc = re(&DISC, r"(?i)^\W*(total\s+)?(bill\s+)?discounts?\b");
    lines.iter().rev().filter(|l| disc.is_match(l)).find_map(|l| line_amount(l)).map(i64::abs).filter(|v| *v > 0)
}

/// The right-most money value on a line.
fn line_amount(line: &str) -> Option<i64> {
    money_tokens(line).last().map(|m| m.minor)
}

struct Money {
    start: usize,
    end: usize,
    minor: i64,
}

/// Money-shaped values: two decimals, "." or "," as the decimal mark ("4,671.00", "48,22").
/// Values like "0.804" (a weight) or a bare "10" don't count.
fn money_tokens(line: &str) -> Vec<Money> {
    static MONEY: OnceLock<Regex> = OnceLock::new();
    re(&MONEY, r"\b(\d{1,3}(?:,\d{3})+|\d+)[.,](\d{2})\b")
        .captures_iter(line)
        .filter_map(|c| {
            let m = c.get(0)?;
            let whole: i64 = c[1].replace(',', "").parse().ok()?;
            let cents: i64 = c[2].parse().ok()?;
            let negative = line[..m.start()].ends_with('-');
            let minor = whole.checked_mul(100)?.checked_add(cents)?;
            Some(Money { start: m.start() - usize::from(negative), end: m.end(), minor: if negative { -minor } else { minor } })
        })
        .collect()
}

/* ---------- Line items ---------- */

/// What a line contributes to the subtotal, as the desktop computes it (qty × unit).
fn line_value(i: &ExtractedItem) -> i64 {
    mul_qty(i.unit_minor, i.qty_milli)
}

fn mul_qty(unit_minor: i64, qty_milli: i64) -> i64 {
    // Round half away from zero, integer-only.
    let p = unit_minor * qty_milli;
    (p + p.signum() * 500) / 1000
}

struct Candidate {
    item: ExtractedItem,
    /// For qty-1 lines whose price and amount disagree: the other reading of the unit price.
    alt_unit: Option<i64>,
}

/// Items between the table header (or the date line) and the first totals line. Handles
/// one-line items ("RICE 5KG  1 x 2,450.00  2,450.00") and two-line items where the name is
/// on its own line and the code, price, qty and amount follow on the next.
fn parse_items(lines: &[&str], target: Option<i64>) -> Vec<ExtractedItem> {
    static HEADER: OnceLock<Regex> = OnceLock::new();
    static SUMMARY: OnceLock<Regex> = OnceLock::new();
    static SKIP: OnceLock<Regex> = OnceLock::new();
    let header = re(
        &HEADER,
        r"(?i)(\b(items?|product|description|particulars|qty|quantity)\b.*\b(amount|total|price|value|rs|lkr)\b)|^\W*(item|items|product|description)\W*$",
    );
    let summary = re(
        &SUMMARY,
        r"(?i)^\W*(sub\s*-?\s*total|gross|net\s+(amount|total|payable)|grand\s+total|total|amount\s+(due|payable)|balance|bill\s+(amount|total))\b",
    );
    let skip = re(
        &SKIP,
        r"(?i)\b(discount|promotion|promo|you\s+saved|savings?|change|tendered|visa|master\s*card|tel|phone|fax|date|time|invoice\s+no|receipt\s+no|bill\s+no|cashier|terminal)\b",
    );

    let end = lines.iter().position(|l| summary.is_match(l)).unwrap_or(lines.len());
    let start = lines[..end]
        .iter()
        .position(|l| header.is_match(l))
        .or_else(|| lines[..end].iter().position(|l| find_date(l).is_some()).filter(|i| *i < lines.len() / 2))
        .map_or(0, |i| i + 1);

    let mut found: Vec<Candidate> = Vec::new();
    let mut pending: Option<String> = None;
    for l in &lines[start..end] {
        if skip.is_match(l) || header.is_match(l) {
            pending = None;
            continue;
        }
        let monies = money_tokens(l);
        let Some(first) = monies.first() else {
            if let Some(name) = clean_name(l).0 {
                pending = Some(name); // probably the name line of a two-line item
            }
            continue;
        };
        let (name, prefix_qty) = clean_name(&l[..first.start]);
        let Some(name) = name.or_else(|| pending.take()) else { continue };
        pending = None;
        found.push(build_item(name, l, &monies, prefix_qty));
    }

    // Where a qty-1 line's price and amount disagree, pick the combination of readings that brings
    // the items closest to the subtotal (fewest changes on ties). Few lines disagree, so try them all.
    if let Some(target) = target {
        let alts: Vec<(usize, i64)> = found
            .iter()
            .enumerate()
            .filter_map(|(i, c)| c.alt_unit.map(|a| (i, mul_qty(a - c.item.unit_minor, c.item.qty_milli))))
            .take(12)
            .collect();
        let base = target - found.iter().map(|c| line_value(&c.item)).sum::<i64>();
        let best = (0u32..1 << alts.len())
            .min_by_key(|mask| {
                let delta: i64 = alts.iter().enumerate().filter(|(b, _)| mask & (1 << b) != 0).map(|(_, (_, d))| d).sum();
                ((base - delta).abs(), mask.count_ones())
            })
            .unwrap_or(0);
        for (b, (i, _)) in alts.iter().enumerate() {
            if best & (1 << b) != 0 {
                let c = &mut found[*i];
                let alt = c.alt_unit.unwrap_or(c.item.unit_minor);
                c.item.flag = Some(format!("Price read as {}; used the line amount {} instead. Check this line.", fmt(c.item.unit_minor), fmt(alt)));
                c.item.unit_minor = alt;
            }
        }
    }
    found.into_iter().map(|c| c.item).collect()
}

/// Work out qty and unit price for one item line and flag anything that doesn't add up.
fn build_item(name: String, line: &str, monies: &[Money], prefix_qty: Option<i64>) -> Candidate {
    let total = monies.last().map_or(0, |m| m.minor);
    let (unit, middle) = match monies {
        [first, .., last] if monies.len() >= 2 => (Some(first.minor), &line[first.end..last.start]),
        _ => (None, ""),
    };
    // Qty candidates in order of reliability: between price and amount, then before the price.
    let mut qtys: Vec<i64> = middle.split_whitespace().filter_map(parse_qty).collect();
    qtys.extend(prefix_qty);
    let item = |qty_milli: i64, unit_minor: i64, flag: Option<String>| ExtractedItem { name: name.clone(), qty_milli, unit_minor, total_minor: total, flag };
    let near = |a: i64, b: i64| (a - b).abs() <= 1;

    let Some(unit) = unit else {
        // Only an amount. A decimal qty before it is a weight ("0,372  137.64"): derive the price.
        return match qtys.first().copied().filter(|q| *q > 0 && *q % 1000 != 0) {
            Some(q) => Candidate { item: item(q, div_round(total * 1000, q), None), alt_unit: None },
            None => Candidate { item: item(1000, total, None), alt_unit: None },
        };
    };

    // 1. A qty that makes price × qty = amount.
    if let Some(q) = qtys.iter().copied().find(|q| *q > 0 && near(mul_qty(unit, *q), total)) {
        return Candidate { item: item(q, unit, None), alt_unit: None };
    }
    if unit == total {
        return Candidate { item: item(1000, unit, None), alt_unit: None };
    }
    // 2. A qty was read but doesn't fit: the price or the qty was misread. Prefer fixing the price
    //    when amount ÷ qty is exact, else the qty when amount ÷ price is exact.
    if let Some(q) = qtys.iter().copied().find(|q| *q > 0 && *q != 1000) {
        if (total * 1000) % q == 0 {
            let fixed = total * 1000 / q;
            return Candidate { item: item(q, fixed, Some(format!("Price read as {}; adjusted to {} to match the amount.", fmt(unit), fmt(fixed)))), alt_unit: None };
        }
        if unit != 0 && (total * 1000) % unit == 0 {
            let fixed = total * 1000 / unit;
            return Candidate { item: item(fixed, unit, Some(format!("Quantity read as {}; adjusted to {} to match the amount.", fmt_qty(q), fmt_qty(fixed)))), alt_unit: None };
        }
    }
    // 3. No usable qty: infer it from amount ÷ price.
    if unit > 0 && total > unit {
        let ratio_milli = total * 1000 / unit;
        let whole = (ratio_milli + 500) / 1000;
        if whole >= 2 && (ratio_milli - whole * 1000).abs() <= 20 {
            let q = whole * 1000;
            if (total * 1000) % q == 0 && !near(mul_qty(unit, q), total) {
                let fixed = total * 1000 / q;
                return Candidate { item: item(q, fixed, Some(format!("Price read as {}; adjusted to {} for qty {}.", fmt(unit), fmt(fixed), whole))), alt_unit: None };
            }
            return Candidate { item: item(q, unit, None), alt_unit: None };
        }
    }
    if unit > 0 && total > 0 && total < unit {
        // Sold by weight without a readable qty.
        let q = div_round(total * 1000, unit);
        return Candidate { item: item(q, unit, Some("Quantity worked out from price and amount. Check it.".into())), alt_unit: None };
    }
    // 4. Qty 1 but price and amount disagree: keep the price, offer the amount as the other reading.
    Candidate {
        item: item(1000, unit, Some(format!("Price {} and amount {} don't match. Check this line.", fmt(unit), fmt(total)))),
        alt_unit: Some(total),
    }
}

fn div_round(n: i64, d: i64) -> i64 {
    if d == 0 {
        return 0;
    }
    (2 * n + d.signum() * n.signum() * d.abs()) / (2 * d)
}

/// A quantity token: "2", "0.804", "0,372", or OCR's take on "1" ("|", "!", "l", "I", "}").
fn parse_qty(token: &str) -> Option<i64> {
    static QTY: OnceLock<Regex> = OnceLock::new();
    if matches!(token, "|" | "!" | "l" | "I" | "}" | "{" | "]" | "[") {
        return Some(1000);
    }
    let c = re(&QTY, r"^-?(\d{1,4})(?:[.,](\d{1,3}))?$").captures(token)?;
    let whole: i64 = c[1].parse().ok()?;
    let frac: i64 = c.get(2).map_or(Some(0), |m| format!("{:0<3}", m.as_str()).parse().ok())?;
    let q = whole * 1000 + frac;
    (q > 0 && q <= 9_999_000).then_some(q)
}

/// Clean the text before the first amount into an item name. Returns the name (if it has enough
/// letters) and a trailing qty-looking token, which is dropped from the name.
fn clean_name(prefix: &str) -> (Option<String>, Option<i64>) {
    let mut tokens: Vec<&str> = prefix.split_whitespace().collect();
    // Leading row numbers ("1", "93"), OCR noise ("|", "i") and product codes ("00025271", "QU0N01").
    static SIZE: OnceLock<Regex> = OnceLock::new();
    let size = re(&SIZE, r"(?i)^\d+([.,]\d+)?(mg|g|kg|ml|l|ltr|m|cm|mm|pcs|pc|s|x\d+)$");
    let is_code = |t: &str| {
        let digits = t.chars().filter(|c| c.is_ascii_digit()).count();
        t.len() >= 5 && digits * 2 >= t.len() && !t.contains(['.', ',']) && !size.is_match(t)
    };
    tokens.retain(|t| !is_code(t));
    while let Some(t) = tokens.first() {
        let is_index = t.len() <= 3 && t.chars().all(|c| c.is_ascii_digit());
        if is_index || t.chars().count() == 1 {
            tokens.remove(0);
        } else {
            break;
        }
    }
    // Trailing "x", "@", noise, and a qty.
    let mut qty = None;
    while let Some(t) = tokens.last() {
        if matches!(*t, "x" | "X" | "@" | "*") || t.chars().all(|c| !c.is_alphanumeric()) {
            tokens.pop();
        } else if qty.is_none() && parse_qty(t).is_some() && !matches!(*t, "l" | "I") {
            qty = parse_qty(t);
            tokens.pop();
        } else {
            break;
        }
    }
    let name = tokens.join(" ");
    let letters = name.chars().filter(|c| c.is_alphabetic()).count();
    let ok = letters >= 3 && letters * 10 >= name.chars().filter(|c| !c.is_whitespace()).count() * 4;
    (ok.then(|| item_case(&name)), qty)
}

/// Abbreviations that stay in capitals when item names are title-cased.
const ACRONYMS: &[&str] = &[
    "USB", "LED", "LCD", "HDMI", "UPS", "SIM", "ATM", "VAT", "DVD", "CPU", "SSD", "HDD", "RAM", "GPS", "TV", "PC", "AC", "KG",
    "ML", "MG", "XL", "XXL", "UHT", "BBQ", "SL", "LK",
];

/// "CHEESE & ONION BREAD" → "Cheese & Onion Bread", keeping "USB", "5KG" or "1.5M" as they are.
fn item_case(s: &str) -> String {
    let word = |w: &str| -> String {
        let letters: String = w.chars().filter(|c| c.is_alphabetic()).collect();
        let shout = letters.chars().count() >= 2 && !letters.chars().any(|c| c.is_lowercase()) && !w.chars().any(|c| c.is_ascii_digit());
        if !shout || ACRONYMS.contains(&letters.as_str()) {
            return w.to_string();
        }
        let mut first = true;
        w.chars()
            .map(|c| {
                if c.is_alphabetic() {
                    let out = if first { c } else { c.to_lowercase().next().unwrap_or(c) };
                    first = false;
                    out
                } else {
                    c
                }
            })
            .collect()
    };
    s.split_whitespace().map(|w| w.split('-').map(word).collect::<Vec<_>>().join("-")).collect::<Vec<_>>().join(" ")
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

fn fmt(minor: i64) -> String {
    let sign = if minor < 0 { "-" } else { "" };
    let m = minor.abs();
    let whole = (m / 100).to_string();
    let mut grouped = String::new();
    for (i, ch) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i) % 3 == 0 {
            grouped.push(',');
        }
        grouped.push(ch);
    }
    format!("{sign}{grouped}.{:02}", m % 100)
}

fn fmt_qty(milli: i64) -> String {
    if milli % 1000 == 0 {
        (milli / 1000).to_string()
    } else {
        format!("{}.{:03}", milli / 1000, milli % 1000).trim_end_matches('0').to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "COLOMBO FRESH GROCERS\nNo. 214, Galle Road, Colombo 03\nReceipt No: 0045821\nDate: 05/12/2026   Time: 18:42\nBASMATI RICE 5KG  1 x 2,450.00  2,450.00\nSUB TOTAL 6,395.00\nDISCOUNT -200.00\nTOTAL 6,195.00\nVISA ****4821 6,195.00\n";
    /// Real OCR output (both passes) of a supermarket receipt and a printed invoice table.
    const SUPERMARKET: &str = include_str!("fixtures/supermarket.txt");
    const INVOICE_TABLE: &str = include_str!("fixtures/invoice-table.txt");

    fn names(e: &ExtractedSummary) -> Vec<&str> {
        e.items.iter().map(|i| i.name.as_str()).collect()
    }

    #[test]
    fn extracts_header_fields() {
        let e = extract(SAMPLE);
        assert_eq!(e.vendor.as_deref(), Some("Colombo Fresh Grocers"));
        assert_eq!(e.date.as_deref(), Some("2026-12-05"));
        assert_eq!(e.time.as_deref(), Some("18:42"));
        assert_eq!(e.receipt_number.as_deref(), Some("0045821"));
        assert_eq!(e.payment_method.as_deref(), Some("Card"));
        assert_eq!(e.total_minor, Some(619_500));
        assert_eq!(e.subtotal_minor, Some(639_500));
        assert_eq!(e.discount_minor, Some(20_000));
        assert_eq!(e.currency, "LKR");
        assert!((e.confidence - 1.0).abs() < f32::EPSILON);
        assert_eq!(e.items, vec![ExtractedItem { name: "Basmati Rice 5KG".into(), qty_milli: 1000, unit_minor: 245_000, total_minor: 245_000, flag: None }]);
    }

    #[test]
    fn reads_supermarket_receipt() {
        let e = extract(SUPERMARKET);
        assert_eq!(e.vendor.as_deref(), Some("SPAR"));
        assert_eq!(e.date.as_deref(), Some("2026-12-06"));
        assert_eq!(e.time.as_deref(), Some("18:22"));
        assert_eq!(e.receipt_number.as_deref(), Some("0100404150140"));
        assert_eq!(e.payment_method.as_deref(), Some("Card"));
        assert_eq!(e.total_minor, Some(467_100));
        assert_eq!(e.subtotal_minor, Some(471_924));
        assert_eq!(e.discount_minor, Some(4_824));

        assert_eq!(e.items.len(), 10, "{:#?}", e.items);
        assert!(names(&e)[0].starts_with("Munchee Malt Up Original"), "{:?}", names(&e));
        assert!(names(&e)[2].starts_with("Cheese & Onion Bread"));
        let by_name = |p: &str| e.items.iter().find(|i| i.name.contains(p)).unwrap_or_else(|| panic!("no item {p}: {:?}", names(&e)));
        // Two eggs at 658.00: the price was misread as 654.00 and fixed from the amount.
        let eggs = by_name("Happy Hen");
        assert_eq!((eggs.qty_milli, eggs.unit_minor), (2000, 65_800));
        assert!(eggs.flag.is_some());
        // Bread: price misread as 540.00; the line amount 590.00 makes the items add up.
        assert_eq!(by_name("Bread").unit_minor, 59_000);
        // Malt drink: the amount was misread (100.09); the price 100.00 is kept, but flagged.
        assert_eq!(by_name("Munchee").unit_minor, 10_000);
        assert!(by_name("Munchee").flag.is_some());
        // Sold by weight.
        assert_eq!((by_name("Long Bea").qty_milli, by_name("Long Bea").unit_minor), (372, 37_000));
        assert_eq!(by_name("Pakistan").unit_minor, 84_000);
        assert_eq!(by_name("Keeri Samba").qty_milli, 784);
        assert_eq!((by_name("Basmatht").qty_milli, by_name("Basmatht").unit_minor), (1190, 56_000));
        assert_eq!((by_name("Tuna").qty_milli, by_name("Tuna").unit_minor), (1000, 75_000));
    }

    #[test]
    fn reads_invoice_table() {
        let e = extract(INVOICE_TABLE);
        assert_eq!(e.vendor.as_deref(), Some("Computer Cable Lanka"));
        assert_eq!(e.date.as_deref(), Some("2026-06-13"));
        assert_eq!(e.time.as_deref(), Some("15:01"));
        assert_eq!(e.receipt_number.as_deref(), Some("57261"));
        assert_eq!(e.payment_method.as_deref(), Some("Cash"));
        assert_eq!(e.total_minor, Some(75_000));
        assert_eq!(e.items, vec![ExtractedItem { name: "USB Printer 1.5M".into(), qty_milli: 1000, unit_minor: 75_000, total_minor: 75_000, flag: None }]);
    }

    #[test]
    fn skips_document_headings_for_vendor() {
        assert_eq!(extract("TAX INVOICE\nNimal Stores\nTOTAL 1,200.00").vendor.as_deref(), Some("Nimal Stores"));
        assert_eq!(extract("Thank You\nRathna Bakers").vendor.as_deref(), Some("Rathna Bakers"));
        let e = extract_with("xx\nwelcome to nimal stores pvt\nTOTAL 10.00", &["Nimal Stores".into()]);
        assert_eq!(e.vendor.as_deref(), Some("Nimal Stores"));
    }

    #[test]
    fn total_label_priority() {
        assert_eq!(find_total(&["TOTAL DISCOUNT 50.00", "Total 750.00", "TOTAL QTY 3"]), Some(75_000));
        assert_eq!(find_total(&["ITEM 1 200.00", "CASH 500.00", "CHANGE 300.00"]), Some(50_000));
        assert_eq!(find_total(&["TOTAL ITEMS 4"]), None);
    }

    #[test]
    fn parses_dates_in_both_orders() {
        assert_eq!(find_date("Date: 05/12/2026"), Some("2026-12-05".into()));
        assert_eq!(find_date("2026-12-06 18:22"), Some("2026-12-06".into()));
        assert_eq!(find_date("2026-12-96 then 07.01.26"), Some("2026-01-07".into()));
        assert_eq!(find_date("Phone 07/05/95910"), None);
    }

    #[test]
    fn simple_item_lines() {
        let lines = ["Date 01/02/2026", "Coffee 450.00", "Sandwich  2  300.00  600.00", "Panadol 500mg 120.00", "TOTAL 1,170.00"];
        let items = parse_items(&lines, Some(117_000));
        let got: Vec<_> = items.iter().map(|i| (i.name.as_str(), i.qty_milli, i.unit_minor)).collect();
        assert_eq!(got, vec![("Coffee", 1000, 45_000), ("Sandwich", 2000, 30_000), ("Panadol 500mg", 1000, 12_000)]);
    }

    #[test]
    fn money_tokens_ignore_weights_and_bare_numbers() {
        let v: Vec<i64> = money_tokens("00001755 3/0.0N. 0,372 137.64 10 48,22 -10.00").iter().map(|m| m.minor).collect();
        assert_eq!(v, vec![13_764, 4_822, -1_000]);
        assert_eq!(fmt(123_456_789), "1,234,567.89");
        assert_eq!(fmt_qty(372), "0.372");
        assert_eq!(item_case("HAPPY HEN EX-LARGE 10'S"), "Happy Hen Ex-Large 10'S");
        assert_eq!(item_case("USB PRINTER 1.5M (WHITE) 5KG"), "USB Printer 1.5M (White) 5KG");
    }
}
