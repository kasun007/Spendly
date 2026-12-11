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
    /// Income and balance figures (added later; older phones ignore it).
    #[serde(default)]
    pub income: IncomeSummary,
}

/// Income next to spending, for balance, savings and income-vs-expense charts on the phone.
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IncomeSummary {
    /// Income this month so far, and over the same days last month.
    pub month_minor: i64,
    pub previous_month_minor: i64,
    /// Oldest first, the same 6 months as `SummaryResponse::months`.
    pub months: Vec<Point>,
    /// All-time totals, for the overall balance.
    pub total_minor: i64,
    pub expense_total_minor: i64,
    /// Income this month by category, largest first (top 5).
    pub categories: Vec<CategoryTotal>,
}

/// Income figures from the saved income records (deleted ones excluded), lined up with the
/// expense summary's months.
pub fn income_summary(expenses: &[Value], income: &[Value], today: NaiveDate) -> IncomeSummary {
    let inc = rows(&income.iter().filter(|i| i.get("deleted").is_none()).cloned().collect::<Vec<_>>());
    let exp = rows(expenses);
    let this_month = month_start(today);
    let last_month = months_back(today, 1);
    let months = (0..6)
        .rev()
        .map(|i| {
            let start = months_back(today, i);
            let end = months_back(today, i.saturating_sub(1)).pred_opt().filter(|_| i > 0).unwrap_or(today);
            Point { start: start.to_string(), total_minor: sum(&inc, start, end).0 }
        })
        .collect();
    IncomeSummary {
        month_minor: sum(&inc, this_month, today).0,
        previous_month_minor: sum(&inc, last_month, same_day_in(last_month, today.day())).0,
        months,
        total_minor: inc.iter().filter(|r| r.date <= today).map(|r| r.amount).sum(),
        expense_total_minor: exp.iter().filter(|r| r.date <= today).map(|r| r.amount).sum(),
        categories: categories(&inc, this_month, today),
    }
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
        income: IncomeSummary::default(),
    }
}

/// An expense as it currently is on the desktop.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopExpense {
    pub id: String,
    pub number: Option<String>,
    pub date: String,
    pub vendor_name: String,
    pub amount_minor: i64,
    pub currency: String,
    pub category_id: String,
    pub status: String,
    pub project_name: Option<String>,
}

/// The desktop's current version of something this phone sent (linked through the record's
/// `origin: { deviceId, kind, id }`) (after approval), so edits and
/// deletions on the desktop show on the phone.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LinkedRecord {
    /// "quick" | "receipt" | "income": what the phone sent.
    pub kind: String,
    /// The phone-side record's server id (quick expense, receipt or income draft id).
    pub source_id: String,
    pub number: Option<String>,
    pub date: String,
    pub title: String,
    pub amount_minor: i64,
    pub currency: String,
    pub category_id: String,
    pub status: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopData {
    pub recent: Vec<DesktopExpense>,
    pub linked: Vec<LinkedRecord>,
    /// Every saved expense number, so the phone can tell an expense was deleted on the desktop.
    pub numbers: Vec<String>,
    /// Recent income on the desktop, newest first (added later; older phones ignore it).
    #[serde(default)]
    pub recent_income: Vec<DesktopIncome>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DesktopIncome {
    pub id: String,
    pub date: String,
    pub source: String,
    pub amount_minor: i64,
    pub currency: String,
    pub category_id: String,
}

fn str_of(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).map(str::to_string)
}

/// Recent saved expenses (drafts excluded) and the records that came from `device_id`.
pub fn desktop_data(expenses: &[Value], income: &[Value], device_id: &str, limit: usize) -> DesktopData {
    let mut recent: Vec<DesktopExpense> = expenses
        .iter()
        .filter(|e| str_of(e, "status").as_deref() != Some("draft"))
        .filter_map(|e| {
            Some(DesktopExpense {
                id: str_of(e, "id")?,
                number: str_of(e, "number"),
                date: str_of(e, "date")?,
                vendor_name: str_of(e, "vendorName").unwrap_or_default(),
                amount_minor: e.get("amountMinor")?.as_i64()?,
                currency: str_of(e, "currency").unwrap_or_else(|| "LKR".into()),
                category_id: str_of(e, "categoryId").unwrap_or_default(),
                status: str_of(e, "status").unwrap_or_else(|| "paid".into()),
                project_name: str_of(e, "projectName"),
            })
        })
        .collect();
    recent.sort_by(|a, b| b.date.cmp(&a.date).then(b.number.cmp(&a.number)));
    recent.truncate(limit);

    let mine = |r: &&Value| r.pointer("/origin/deviceId").and_then(Value::as_str) == Some(device_id);
    let mut linked: Vec<LinkedRecord> = expenses
        .iter()
        .filter(mine)
        .filter_map(|e| {
            Some(LinkedRecord {
                kind: e.pointer("/origin/kind")?.as_str()?.to_string(),
                source_id: e.pointer("/origin/id")?.as_str()?.to_string(),
                number: str_of(e, "number"),
                date: str_of(e, "date")?,
                title: str_of(e, "vendorName").unwrap_or_default(),
                amount_minor: e.get("amountMinor")?.as_i64()?,
                currency: str_of(e, "currency").unwrap_or_else(|| "LKR".into()),
                category_id: str_of(e, "categoryId").unwrap_or_default(),
                status: str_of(e, "status").unwrap_or_else(|| "paid".into()),
            })
        })
        .collect();
    linked.extend(income.iter().filter(mine).filter(|i| i.get("deleted").is_none()).filter_map(|i| {
        Some(LinkedRecord {
            kind: "income".into(),
            source_id: i.pointer("/origin/id")?.as_str()?.to_string(),
            number: None,
            date: str_of(i, "date")?,
            title: str_of(i, "source").unwrap_or_default(),
            amount_minor: i.get("amountMinor")?.as_i64()?,
            currency: str_of(i, "currency").unwrap_or_else(|| "LKR".into()),
            category_id: str_of(i, "categoryId").unwrap_or_default(),
            status: "saved".into(),
        })
    }));
    let numbers = expenses.iter().filter_map(|e| str_of(e, "number")).collect();
    let mut recent_income: Vec<DesktopIncome> = income
        .iter()
        .filter(|i| i.get("deleted").is_none())
        .filter_map(|i| {
            Some(DesktopIncome {
                id: str_of(i, "id")?,
                date: str_of(i, "date")?,
                source: str_of(i, "source").unwrap_or_default(),
                amount_minor: i.get("amountMinor")?.as_i64()?,
                currency: str_of(i, "currency").unwrap_or_else(|| "LKR".into()),
                category_id: str_of(i, "categoryId").unwrap_or_default(),
            })
        })
        .collect();
    recent_income.sort_by(|a, b| b.date.cmp(&a.date).then(b.id.cmp(&a.id)));
    recent_income.truncate(limit);
    DesktopData { recent, linked, numbers, recent_income }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BudgetUse {
    /// None = overall budget.
    pub category_id: Option<String>,
    pub name: String,
    pub limit_minor: i64,
    pub spent_minor: i64,
    /// ok (< 90%), near (90–100%), over (> 100%), the desktop's rule.
    pub status: String,
}

/// This month's use of each budget the user set on the desktop (sample budgets aren't saved).
pub fn budget_uses(budgets: &[Value], expenses: &[Value], categories: &[super::types::Category], today: NaiveDate) -> Vec<BudgetUse> {
    let rows = rows(expenses);
    let from = month_start(today);
    let month_end = months_back(today, 0).checked_add_months(chrono::Months::new(1)).map(|d| d - Duration::days(1)).unwrap_or(today);
    let mut out: Vec<BudgetUse> = budgets
        .iter()
        .filter(|b| b.get("deleted").and_then(Value::as_bool) != Some(true))
        .filter_map(|b| {
            let limit = b.get("limitMinor")?.as_i64()?;
            let category_id = b.get("categoryId").and_then(Value::as_str).map(str::to_string);
            let spent: i64 = rows
                .iter()
                .filter(|r| r.date >= from && r.date <= month_end && category_id.as_deref().is_none_or(|c| c == r.category))
                .map(|r| r.amount)
                .sum();
            let name = match &category_id {
                None => "Overall".to_string(),
                Some(id) => categories.iter().find(|c| &c.id == id).map(|c| c.name.clone()).unwrap_or_else(|| "Category".into()),
            };
            let status = if spent > limit {
                "over"
            } else if limit > 0 && spent * 10 >= limit * 9 {
                "near"
            } else {
                "ok"
            };
            Some(BudgetUse { category_id, name, limit_minor: limit, spent_minor: spent, status: status.into() })
        })
        .collect();
    // Overall first, then the most used.
    out.sort_by(|a, b| {
        b.category_id.is_none().cmp(&a.category_id.is_none()).then((b.spent_minor * 1000 / b.limit_minor.max(1)).cmp(&(a.spent_minor * 1000 / a.limit_minor.max(1))))
    });
    out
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
    fn budget_use_this_month() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 9).unwrap();
        let cats = vec![super::super::types::Category { id: "cat-food".into(), name: "Food".into(), color: "#000".into(), kind: "expense".into(), archived: false }];
        let budgets = vec![
            json!({ "id": "b1", "categoryId": "cat-food", "limitMinor": 2_000 }),
            json!({ "id": "b0", "categoryId": null, "limitMinor": 10_000 }),
            json!({ "id": "gone", "deleted": true }),
        ];
        let expenses = vec![e("2026-12-02", 1_850, "cat-food"), e("2026-12-03", 500, "cat-fuel"), e("2026-11-30", 9_999, "cat-food")];
        let u = budget_uses(&budgets, &expenses, &cats, today);
        assert_eq!(u.len(), 2);
        assert_eq!((u[0].name.as_str(), u[0].spent_minor, u[0].status.as_str()), ("Overall", 2_350, "ok"));
        assert_eq!((u[1].name.as_str(), u[1].spent_minor, u[1].status.as_str()), ("Food", 1_850, "near"));
    }

    #[test]
    fn desktop_data_lists_recent_and_this_phones_records() {
        let expenses = vec![
            json!({ "id": "a", "number": "EXP-5001", "date": "2026-12-01", "vendorName": "Keells", "amountMinor": 100, "currency": "LKR", "categoryId": "cat-food", "status": "paid",
                    "origin": { "deviceId": "phone-1", "kind": "quick", "id": "q1" } }),
            json!({ "id": "b", "number": "EXP-5002", "date": "2026-12-05", "vendorName": "Fuel", "amountMinor": 200, "categoryId": "cat-fuel", "status": "unpaid" }),
            json!({ "id": "c", "date": "2026-12-06", "vendorName": "Draft", "amountMinor": 300, "categoryId": "cat-food", "status": "draft" }),
            json!({ "id": "d", "number": "EXP-5003", "date": "2026-12-02", "vendorName": "Other phone", "amountMinor": 50, "categoryId": "cat-food", "status": "paid",
                    "origin": { "deviceId": "phone-2", "kind": "quick", "id": "q9" } }),
        ];
        // Income entered on the desktop (not linked) and one approved from this phone.
        let income = vec![
            json!({ "id": "i", "date": "2026-12-03", "source": "Client", "amountMinor": 900, "categoryId": "cat-client" }),
        ];
        let income_linked = vec![json!({ "id": "i2", "date": "2026-12-03", "source": "Client", "origin": { "deviceId": "phone-1", "kind": "income", "id": "inc1" }, "amountMinor": 900, "categoryId": "cat-client" })];
        let d = desktop_data(&expenses, &income, "phone-1", 2);
        assert_eq!(d.recent.iter().map(|e| e.id.as_str()).collect::<Vec<_>>(), ["b", "d"], "newest first, drafts excluded, limited");
        assert_eq!(d.linked.len(), 1);
        assert_eq!((d.linked[0].kind.as_str(), d.linked[0].source_id.as_str(), d.linked[0].title.as_str()), ("quick", "q1", "Keells"));
        let d2 = desktop_data(&expenses, &income_linked, "phone-1", 10);
        assert!(d2.linked.iter().any(|l| l.kind == "income" && l.source_id == "inc1"));
        assert_eq!(d.numbers, ["EXP-5001", "EXP-5002", "EXP-5003"]);
    }

    #[test]
    fn empty_ledger() {
        let s = build_summary(&[], NaiveDate::from_ymd_opt(2026, 12, 9).unwrap(), "LKR");
        assert_eq!(s.expense_count, 0);
        assert_eq!(s.month.total_minor, 0);
        assert!(s.month.categories.is_empty());
    }

    #[test]
    fn income_summary_totals_and_months() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 10).unwrap();
        let inc = |d: &str, a: i64| serde_json::json!({ "id": d, "date": d, "amountMinor": a, "categoryId": "cat-client" });
        let income = vec![inc("2026-12-03", 500), inc("2026-11-05", 300), inc("2026-11-20", 999), serde_json::json!({ "id": "x", "deleted": true })];
        let expenses = vec![e("2026-12-01", 200, "cat-food"), e("2026-10-01", 100, "cat-food")];
        let s = income_summary(&expenses, &income, today);
        assert_eq!(s.month_minor, 500);
        assert_eq!(s.previous_month_minor, 300); // 1–10 Nov only
        assert_eq!(s.total_minor, 1799);
        assert_eq!(s.expense_total_minor, 300);
        assert_eq!(s.months.len(), 6);
        assert_eq!(s.months.last().unwrap().total_minor, 500);
        assert_eq!(s.months[4].total_minor, 1299);
        assert_eq!(s.categories[0].category_id, "cat-client");
    }
}
