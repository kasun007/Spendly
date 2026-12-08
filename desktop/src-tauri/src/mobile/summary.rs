//! Spending summary for the phone: today, this week and this month, with like-for-like
//! comparisons, recent days / weeks / months, and top categories. Computed from the desktop's
//! saved expenses (the source of truth); drafts don't count.

use std::collections::HashMap;

use chrono::{Datelike, Duration, NaiveDate};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PeriodTotal {
    pub from: String,
    pub to: String,
    pub total_minor: i64,
    pub count: usize,
    /// The same stretch of the previous period (yesterday; Monday..same weekday last week;
    /// 1st..same day last month).
    pub previous_minor: i64,
    pub categories: Vec<CategoryTotal>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CategoryTotal {
    pub category_id: String,
    pub total_minor: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Point {
    /// First day of the bucket (YYYY-MM-DD).
    pub start: String,
    pub total_minor: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SummaryResponse {
    pub as_of: String,
    pub currency: String,
    pub today: PeriodTotal,
    pub week: PeriodTotal,
    pub month: PeriodTotal,
    /// Oldest first: the last 14 days, 8 weeks (Monday starts) and 6 months.
    pub days: Vec<Point>,
    pub weeks: Vec<Point>,
    pub months: Vec<Point>,
    /// How many saved expenses the figures are based on (0 = nothing approved yet).
    pub expense_count: usize,
}

struct Row {
    date: NaiveDate,
    amount: i64,
    category: String,
}

fn rows(expenses: &[Value]) -> Vec<Row> {
    expenses
        .iter()
        .filter(|e| e.get("status").and_then(Value::as_str) != Some("draft"))
        .filter_map(|e| {
            Some(Row {
                date: NaiveDate::parse_from_str(e.get("date")?.as_str()?, "%Y-%m-%d").ok()?,
                amount: e.get("amountMinor")?.as_i64()?,
                category: e.get("categoryId").and_then(Value::as_str).unwrap_or("cat-other").to_string(),
            })
        })
        .collect()
}

fn sum(rows: &[Row], from: NaiveDate, to: NaiveDate) -> (i64, usize) {
    rows.iter().filter(|r| r.date >= from && r.date <= to).fold((0, 0), |(s, n), r| (s + r.amount, n + 1))
}

fn categories(rows: &[Row], from: NaiveDate, to: NaiveDate) -> Vec<CategoryTotal> {
    let mut m: HashMap<&str, i64> = HashMap::new();
    for r in rows.iter().filter(|r| r.date >= from && r.date <= to) {
        *m.entry(&r.category).or_default() += r.amount;
    }
    let mut v: Vec<CategoryTotal> = m.into_iter().map(|(k, t)| CategoryTotal { category_id: k.to_string(), total_minor: t }).collect();
    v.sort_by(|a, b| b.total_minor.cmp(&a.total_minor).then(a.category_id.cmp(&b.category_id)));
    v.truncate(5);
    v
}

fn period(rows: &[Row], from: NaiveDate, to: NaiveDate, prev_from: NaiveDate, prev_to: NaiveDate) -> PeriodTotal {
    let (total_minor, count) = sum(rows, from, to);
    PeriodTotal {
        from: from.to_string(),
        to: to.to_string(),
        total_minor,
        count,
        previous_minor: sum(rows, prev_from, prev_to).0,
        categories: categories(rows, from, to),
    }
}

fn month_start(d: NaiveDate) -> NaiveDate {
    d.with_day(1).expect("day 1 exists")
}

/// The first of the month `n` months before `d`'s month.
fn months_back(d: NaiveDate, n: u32) -> NaiveDate {
    let total = d.year() * 12 + d.month0() as i32 - n as i32;
    NaiveDate::from_ymd_opt(total.div_euclid(12), total.rem_euclid(12) as u32 + 1, 1).expect("valid month")
}

/// The same day number in another month, clamped to that month's length (31 Mar → 28/29 Feb).
fn same_day_in(month_first: NaiveDate, day: u32) -> NaiveDate {
    (0..4).find_map(|back| month_first.with_day(day - back)).expect("a valid day")
}

pub fn build_summary(expenses: &[Value], today: NaiveDate, currency: &str) -> SummaryResponse {
    let rows = rows(expenses);
    let yesterday = today - Duration::days(1);
    let week_start = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let this_month = month_start(today);
    let last_month = months_back(today, 1);

    let days = (0..14)
        .rev()
        .map(|i| {
            let d = today - Duration::days(i);
            Point { start: d.to_string(), total_minor: sum(&rows, d, d).0 }
        })
        .collect();
    let weeks = (0..8)
        .rev()
        .map(|i| {
            let start = week_start - Duration::weeks(i);
            Point { start: start.to_string(), total_minor: sum(&rows, start, start + Duration::days(6)).0 }
        })
        .collect();
    let months = (0..6)
        .rev()
        .map(|i| {
            let start = months_back(today, i);
            let end = months_back(today, i.saturating_sub(1)).pred_opt().filter(|_| i > 0).unwrap_or(today);
            Point { start: start.to_string(), total_minor: sum(&rows, start, end).0 }
        })
        .collect();

    SummaryResponse {
        as_of: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, true),
        currency: currency.to_string(),
        today: period(&rows, today, today, yesterday, yesterday),
        week: period(&rows, week_start, today, week_start - Duration::weeks(1), today - Duration::weeks(1)),
        month: period(&rows, this_month, today, last_month, same_day_in(last_month, today.day())),
        days,
        weeks,
        months,
        expense_count: rows.len(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn e(date: &str, amount: i64, cat: &str) -> Value {
        json!({ "id": date, "date": date, "amountMinor": amount, "categoryId": cat, "status": "paid" })
    }

    #[test]
    fn totals_for_day_week_and_month_with_like_for_like_comparison() {
        // Wednesday 9 Dec 2026.
        let today = NaiveDate::from_ymd_opt(2026, 12, 9).unwrap();
        let expenses = vec![
            e("2026-12-09", 1_000, "cat-food"),
            e("2026-12-09", 500, "cat-fuel"),
            e("2026-12-08", 700, "cat-food"),   // yesterday, this week
            e("2026-12-07", 300, "cat-food"),   // Monday, this week
            e("2026-12-06", 9_000, "cat-rent"), // Sunday: last week, this month
            e("2026-12-02", 200, "cat-food"),   // last week's Wednesday (counts for comparison)
            e("2026-12-03", 999, "cat-food"),   // last week's Thursday (after the same weekday: excluded)
            e("2026-11-05", 4_000, "cat-food"), // last month, before day 9
            e("2026-11-20", 8_000, "cat-food"), // last month, after day 9: excluded from comparison
            json!({ "id": "d", "date": "2026-12-09", "amountMinor": 77_777, "categoryId": "cat-food", "status": "draft" }),
        ];
        let s = build_summary(&expenses, today, "LKR");
        assert_eq!((s.today.total_minor, s.today.count, s.today.previous_minor), (1_500, 2, 700));
        assert_eq!(s.today.categories[0], CategoryTotal { category_id: "cat-food".into(), total_minor: 1_000 });
        assert_eq!((s.week.from.as_str(), s.week.total_minor, s.week.previous_minor), ("2026-12-07", 2_500, 200));
        assert_eq!((s.month.total_minor, s.month.previous_minor), (2_500 + 9_000 + 200 + 999, 4_000));
        assert_eq!(s.days.len(), 14);
        assert_eq!(s.days.last().unwrap(), &Point { start: "2026-12-09".into(), total_minor: 1_500 });
        assert_eq!(s.weeks.last().unwrap().start, "2026-12-07");
        assert_eq!(s.months.iter().map(|m| m.start.as_str()).collect::<Vec<_>>(), ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"]);
        assert_eq!(s.months[4].total_minor, 12_000, "November in full");
        assert_eq!(s.expense_count, 9, "drafts don't count");
    }

    #[test]
    fn month_comparison_clamps_short_months_and_handles_january() {
        let today = NaiveDate::from_ymd_opt(2027, 3, 31).unwrap();
        let s = build_summary(&[e("2027-02-28", 100, "cat-food")], today, "LKR");
        assert_eq!(s.month.previous_minor, 100);
        let jan = NaiveDate::from_ymd_opt(2027, 1, 15).unwrap();
        let s = build_summary(&[e("2026-12-10", 50, "cat-food")], jan, "LKR");
        assert_eq!(s.month.previous_minor, 50);
        assert_eq!(s.months[0].start, "2026-08-01");
    }

    #[test]
    fn empty_ledger() {
        let s = build_summary(&[], NaiveDate::from_ymd_opt(2026, 12, 9).unwrap(), "LKR");
        assert_eq!(s.expense_count, 0);
        assert_eq!(s.month.total_minor, 0);
        assert!(s.month.categories.is_empty());
    }
}
