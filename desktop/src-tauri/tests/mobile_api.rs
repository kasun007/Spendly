//! In-memory tests of the mobile API router (no sockets).

use std::{io::Cursor, time::Duration};

use axum::{
    body::Body,
    http::{header, Method, Request, StatusCode},
    Router,
};
use http_body_util::BodyExt;
use serde_json::{json, Value};
use spendly_lib::mobile::{api, store::Store, types::ReceiptStage, AppState};
use tower::ServiceExt;

struct Ctx {
    app: Router,
    state: AppState,
    _dir: tempfile::TempDir,
}

fn setup() -> Ctx {
    let dir = tempfile::tempdir().unwrap();
    let state = AppState::with_store(Store::open_in_memory().unwrap(), dir.path().join("receipts"), "test", None).unwrap();
    Ctx { app: api::router(state.clone()), state, _dir: dir }
}

async fn send(app: &Router, req: Request<Body>) -> (StatusCode, Value) {
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    let body = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, body)
}

fn json_req(method: Method, uri: &str, token: Option<&str>, body: Value) -> Request<Body> {
    let mut b = Request::builder().method(method).uri(uri).header(header::CONTENT_TYPE, "application/json");
    if let Some(t) = token {
        b = b.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    b.body(Body::from(body.to_string())).unwrap()
}

fn get(uri: &str, token: Option<&str>) -> Request<Body> {
    let mut b = Request::builder().uri(uri);
    if let Some(t) = token {
        b = b.header(header::AUTHORIZATION, format!("Bearer {t}"));
    }
    b.body(Body::empty()).unwrap()
}

async fn pair(ctx: &Ctx, device_id: &str) -> String {
    let (code, _) = ctx.state.pairing.lock().unwrap().issue();
    let (status, body) = send(
        &ctx.app,
        json_req(
            Method::POST,
            "/api/v1/pair",
            None,
            json!({ "code": code, "deviceId": device_id, "deviceName": "Test Phone", "platform": "ios" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::OK, "{body}");
    body["token"].as_str().unwrap().to_string()
}

fn png_bytes(seed: u8) -> Vec<u8> {
    let img = image::RgbImage::from_fn(64, 48, |x, y| image::Rgb([x as u8 ^ seed, y as u8, seed]));
    let mut out = Cursor::new(Vec::new());
    image::DynamicImage::ImageRgb8(img).write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

fn multipart(token: &str, upload_id: &str, file: &[u8], idem: Option<&str>) -> Request<Body> {
    multipart_with(token, upload_id, file, idem, None)
}

fn multipart_with(token: &str, upload_id: &str, file: &[u8], idem: Option<&str>, attach_to: Option<&str>) -> Request<Body> {
    let boundary = "----spendlytestboundary";
    let mut body = Vec::new();
    let mut text = |name: &str, value: &str| {
        body.extend_from_slice(format!("--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n{value}\r\n").as_bytes());
    };
    text("uploadId", upload_id);
    text("note", "Lunch with client");
    text("capturedAt", "2026-12-07T10:00:00Z");
    if let Some(a) = attach_to {
        text("attachTo", a);
    }
    body.extend_from_slice(
        format!("--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"../../etc/IMG 1.png\"\r\nContent-Type: image/png\r\n\r\n")
            .as_bytes(),
    );
    body.extend_from_slice(file);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    let mut b = Request::builder()
        .method(Method::POST)
        .uri("/api/v1/receipts/upload")
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::CONTENT_TYPE, format!("multipart/form-data; boundary={boundary}"));
    if let Some(k) = idem {
        b = b.header("Idempotency-Key", k);
    }
    b.body(Body::from(body)).unwrap()
}

async fn wait_for_stage(state: &AppState, id: &str, stage: ReceiptStage) {
    for _ in 0..100 {
        if state.store.get_receipt(id).unwrap().unwrap().summary.stage == stage {
            return;
        }
        tokio::time::sleep(Duration::from_millis(30)).await;
    }
    panic!("receipt {id} never reached {stage:?}");
}

#[tokio::test(flavor = "multi_thread")]
async fn pairing_is_single_use_and_tokens_authenticate() {
    let ctx = setup();
    let (code, _) = ctx.state.pairing.lock().unwrap().issue();
    let req = || json_req(Method::POST, "/api/v1/pair", None, json!({ "code": code, "deviceId": "phone-1", "deviceName": "Pixel", "platform": "android" }));

    let (s1, body) = send(&ctx.app, req()).await;
    assert_eq!(s1, StatusCode::OK);
    let token = body["token"].as_str().unwrap();
    assert_eq!(body["deviceId"], "phone-1");

    let (s2, body2) = send(&ctx.app, req()).await;
    assert_eq!(s2, StatusCode::UNAUTHORIZED);
    assert_eq!(body2["error"]["code"], "invalid_pairing_code");

    let (s3, status) = send(&ctx.app, get("/api/v1/status", Some(token))).await;
    assert_eq!(s3, StatusCode::OK);
    assert_eq!(status["device"]["name"], "Pixel");

    let (s4, e) = send(&ctx.app, get("/api/v1/status", None)).await;
    assert_eq!(s4, StatusCode::UNAUTHORIZED);
    assert_eq!(e["error"]["code"], "unauthorized");

    let (s5, _) = send(&ctx.app, get("/api/v1/status", Some("not-a-real-token"))).await;
    assert_eq!(s5, StatusCode::UNAUTHORIZED);
}

#[tokio::test(flavor = "multi_thread")]
async fn pairing_is_rate_limited() {
    let ctx = setup();
    ctx.state.pairing.lock().unwrap().issue();
    let mut last = StatusCode::OK;
    for _ in 0..11 {
        let (s, _) = send(
            &ctx.app,
            json_req(Method::POST, "/api/v1/pair", None, json!({ "code": "guess", "deviceId": "x", "deviceName": "x", "platform": "ios" })),
        )
        .await;
        last = s;
    }
    assert_eq!(last, StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test(flavor = "multi_thread")]
async fn upload_is_processed_and_idempotent() {
    let ctx = setup();
    let token = pair(&ctx, "phone-1").await;
    let file = png_bytes(7);

    let (s, body) = send(&ctx.app, multipart(&token, "up-1", &file, Some("up-1"))).await;
    assert_eq!(s, StatusCode::CREATED, "{body}");
    assert_eq!(body["duplicate"], false);
    let id = body["receipt"]["id"].as_str().unwrap().to_string();
    assert_eq!(body["receipt"]["mime"], "image/png");
    assert_eq!(body["receipt"]["note"], "Lunch with client");
    // Client-supplied path components are stripped.
    assert_eq!(body["receipt"]["fileName"], "IMG 1.png");

    wait_for_stage(&ctx.state, &id, ReceiptStage::ReadyForReview).await;
    let row = ctx.state.store.get_receipt(&id).unwrap().unwrap();
    assert!(row.enhanced_path.is_some(), "enhanced image saved");
    assert!(!row.summary.ocr_available, "no tesseract in tests");
    assert!(row.stored_path.ends_with(".png") && row.stored_path.contains(&id));

    // Same uploadId → same receipt, not re-processed.
    let (s2, again) = send(&ctx.app, multipart(&token, "up-1", &file, None)).await;
    assert_eq!(s2, StatusCode::OK);
    assert_eq!(again["duplicate"], true);
    assert_eq!(again["receipt"]["id"], id.as_str());

    // Same bytes under a new uploadId → reported as duplicate.
    let (s3, dup) = send(&ctx.app, multipart(&token, "up-2", &file, None)).await;
    assert_eq!(s3, StatusCode::OK);
    assert_eq!(dup["duplicate"], true);

    let (_, list) = send(&ctx.app, get("/api/v1/receipts", Some(&token))).await;
    assert_eq!(list.as_array().unwrap().len(), 1);

    let (s4, st) = send(&ctx.app, get(&format!("/api/v1/receipts/{id}/status"), Some(&token))).await;
    assert_eq!(s4, StatusCode::OK);
    assert_eq!(st["stage"], "ready_for_review");
}

#[tokio::test(flavor = "multi_thread")]
async fn upload_validation() {
    let ctx = setup();
    let token = pair(&ctx, "phone-1").await;

    let (s, e) = send(&ctx.app, multipart(&token, "u-html", b"<html><script>alert(1)</script></html>", None)).await;
    assert_eq!(s, StatusCode::UNSUPPORTED_MEDIA_TYPE);
    assert_eq!(e["error"]["code"], "unsupported_media_type");

    // PNG signature with garbage after it.
    let mut fake = vec![0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    fake.extend_from_slice(&[0u8; 64]);
    let (s, _) = send(&ctx.app, multipart(&token, "u-corrupt", &fake, None)).await;
    assert_eq!(s, StatusCode::UNSUPPORTED_MEDIA_TYPE);

    let (s, _) = send(&ctx.app, multipart(&token, "u-1", &png_bytes(1), Some("different"))).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let (s, _) = send(&ctx.app, multipart(&token, "../evil", &png_bytes(2), None)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let big = vec![0xFFu8; 16 * 1024 * 1024];
    let (s, e) = send(&ctx.app, multipart(&token, "u-big", &big, None)).await;
    assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE, "{e}");

    // JSON endpoints have a small body limit.
    let huge = json!({ "code": "x".repeat(70 * 1024), "deviceId": "a", "deviceName": "b", "platform": "ios" });
    let (s, _) = send(&ctx.app, json_req(Method::POST, "/api/v1/pair", None, huge)).await;
    assert_eq!(s, StatusCode::PAYLOAD_TOO_LARGE);
}

#[tokio::test(flavor = "multi_thread")]
async fn receipts_are_scoped_to_their_device() {
    let ctx = setup();
    let a = pair(&ctx, "phone-a").await;
    let b = pair(&ctx, "phone-b").await;
    let (_, body) = send(&ctx.app, multipart(&a, "u-a", &png_bytes(3), None)).await;
    let id = body["receipt"]["id"].as_str().unwrap();

    let (s, _) = send(&ctx.app, get(&format!("/api/v1/receipts/{id}/status"), Some(&b))).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    let (_, list) = send(&ctx.app, get("/api/v1/receipts", Some(&b))).await;
    assert!(list.as_array().unwrap().is_empty());
}

#[tokio::test(flavor = "multi_thread")]
async fn quick_expenses_are_drafts_and_idempotent() {
    let ctx = setup();
    let token = pair(&ctx, "phone-1").await;
    let body = json!({
        "clientId": "q-1", "amountMinor": 125050, "currency": "LKR", "date": "2026-12-07",
        "vendor": "Galle Road Café", "categoryId": "cat-food", "paymentMethod": "Card", "note": "Team lunch"
    });

    let (s, r) = send(&ctx.app, json_req(Method::POST, "/api/v1/expenses/quick", Some(&token), body.clone())).await;
    assert_eq!(s, StatusCode::CREATED, "{r}");
    assert_eq!(r["expense"]["status"], "draft");
    assert_eq!(r["expense"]["expenseNumber"], Value::Null);

    let (s, r2) = send(&ctx.app, json_req(Method::POST, "/api/v1/expenses/quick", Some(&token), body.clone())).await;
    assert_eq!(s, StatusCode::OK);
    assert_eq!(r2["duplicate"], true);
    assert_eq!(r2["expense"]["id"], r["expense"]["id"]);

    let mut bad = body.clone();
    bad["clientId"] = json!("q-2");
    bad["categoryId"] = json!("cat-client"); // income category
    let (s, _) = send(&ctx.app, json_req(Method::POST, "/api/v1/expenses/quick", Some(&token), bad)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let mut neg = body.clone();
    neg["clientId"] = json!("q-3");
    neg["amountMinor"] = json!(-5);
    let (s, _) = send(&ctx.app, json_req(Method::POST, "/api/v1/expenses/quick", Some(&token), neg)).await;
    assert_eq!(s, StatusCode::BAD_REQUEST);

    let (_, list) = send(&ctx.app, get("/api/v1/expenses/quick", Some(&token))).await;
    assert_eq!(list.as_array().unwrap().len(), 1);

    // Desktop accepts it → phone sees the expense number.
    let id = r["expense"]["id"].as_str().unwrap();
    ctx.state.store.resolve_quick(id, true, Some("EXP-1500")).unwrap();
    let (_, list) = send(&ctx.app, get("/api/v1/expenses/quick", Some(&token))).await;
    assert_eq!(list[0]["status"], "accepted");
    assert_eq!(list[0]["expenseNumber"], "EXP-1500");
}

#[tokio::test(flavor = "multi_thread")]
async fn revoked_device_loses_access() {
    let ctx = setup();
    let token = pair(&ctx, "phone-1").await;
    assert!(ctx.state.store.revoke_device("phone-1").unwrap());
    let (s, _) = send(&ctx.app, get("/api/v1/status", Some(&token))).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
    // Re-pairing issues a new working token.
    let fresh = pair(&ctx, "phone-1").await;
    let (s, _) = send(&ctx.app, get("/api/v1/status", Some(&fresh))).await;
    assert_eq!(s, StatusCode::OK);
    let (s, _) = send(&ctx.app, get("/api/v1/status", Some(&token))).await;
    assert_eq!(s, StatusCode::UNAUTHORIZED);
}

#[tokio::test(flavor = "multi_thread")]
async fn reference_data_and_unknown_routes() {
    let ctx = setup();
    let token = pair(&ctx, "phone-1").await;
    let (_, cats) = send(&ctx.app, get("/api/v1/categories", Some(&token))).await;
    assert!(cats.as_array().unwrap().iter().any(|c| c["id"] == "cat-food"));
    let (_, vendors) = send(&ctx.app, get("/api/v1/vendors", Some(&token))).await;
    assert!(vendors.as_array().unwrap().len() >= 10);
    let (s, e) = send(&ctx.app, get("/api/v1/nope", Some(&token))).await;
    assert_eq!(s, StatusCode::NOT_FOUND);
    assert_eq!(e["error"]["code"], "not_found");
}

#[tokio::test]
async fn projects_are_upserted_and_link_expenses() {
    let ctx = setup();
    let token = pair(&ctx, "phone-proj").await;
    let push = |body: Value| json_req(Method::POST, "/api/v1/projects", Some(&token), body);

    let (status, body) = send(&ctx.app, push(json!({ "clientId": "proj-1", "name": "  House   paint ", "budgetMinor": 5_000_000 }))).await;
    assert_eq!(status, StatusCode::CREATED, "{body}");
    assert_eq!(body["project"]["name"], "House paint");
    assert_eq!(body["created"], true);
    let id = body["project"]["id"].as_str().unwrap().to_string();

    // Pushing again updates the same project instead of duplicating it.
    let (status, body) = send(&ctx.app, push(json!({ "clientId": "proj-1", "name": "House painting", "note": "Ground floor" }))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!((body["project"]["id"].as_str(), body["created"].as_bool()), (Some(id.as_str()), Some(false)));
    assert_eq!(body["project"]["budgetMinor"], Value::Null);

    for bad in [json!({ "clientId": "p 2", "name": "x" }), json!({ "clientId": "p2", "name": "   " }), json!({ "clientId": "p2", "name": "x", "budgetMinor": 0 })] {
        assert_eq!(send(&ctx.app, push(bad.clone())).await.0, StatusCode::BAD_REQUEST, "{bad}");
    }

    let expense = |client: &str, project: Option<&str>| {
        json_req(
            Method::POST,
            "/api/v1/expenses/quick",
            Some(&token),
            json!({ "clientId": client, "amountMinor": 120_000, "currency": "LKR", "date": "2026-12-08", "vendor": "Paint House",
                    "categoryId": "cat-other", "paymentMethod": "Cash", "projectId": project }),
        )
    };
    assert_eq!(send(&ctx.app, expense("e1", Some("proj-1"))).await.0, StatusCode::CREATED);
    assert_eq!(send(&ctx.app, expense("e2", Some("proj-1"))).await.0, StatusCode::CREATED);
    assert_eq!(send(&ctx.app, expense("e3", None)).await.0, StatusCode::CREATED);
    assert_eq!(send(&ctx.app, expense("e4", Some("bad id!"))).await.0, StatusCode::BAD_REQUEST);

    let linked = ctx.state.store.quick_for_project(&ctx.state.store.list_projects(None).unwrap()[0].device_id, "proj-1").unwrap();
    assert_eq!(linked.len(), 2);
    assert!(linked.iter().all(|q| q.project_id.as_deref() == Some("proj-1")));

    let (status, body) = send(&ctx.app, get("/api/v1/projects", Some(&token))).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(body.as_array().unwrap().len(), 1);

    // Another phone doesn't see it.
    let other = pair(&ctx, "phone-other").await;
    let (_, body) = send(&ctx.app, get("/api/v1/projects", Some(&other))).await;
    assert!(body.as_array().unwrap().is_empty());
}

#[tokio::test]
async fn summary_reads_the_desktop_ledger() {
    let dir = tempfile::tempdir().unwrap();
    let ledger = std::sync::Arc::new(spendly_lib::ledger::Ledger::open(&dir.path().join("ledger.db")).unwrap());
    let today = chrono::Local::now().date_naive().to_string();
    ledger
        .put(
            "expense",
            &[
                json!({ "id": "a", "date": today, "amountMinor": 150_000, "categoryId": "cat-food", "status": "paid" }),
                json!({ "id": "b", "date": today, "amountMinor": 99_999, "categoryId": "cat-food", "status": "draft" }),
            ],
        )
        .unwrap();
    let mut state = AppState::with_store(Store::open_in_memory().unwrap(), dir.path().join("receipts"), "test", None).unwrap();
    state.ledger = Some(ledger);
    let ctx = Ctx { app: api::router(state.clone()), state, _dir: dir };
    let token = pair(&ctx, "phone-sum").await;

    assert_eq!(send(&ctx.app, get("/api/v1/summary", None)).await.0, StatusCode::UNAUTHORIZED);
    let (status, body) = send(&ctx.app, get("/api/v1/summary", Some(&token))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["today"]["totalMinor"], 150_000);
    assert_eq!(body["month"]["totalMinor"], 150_000);
    assert_eq!(body["expenseCount"], 1);
    assert_eq!(body["days"].as_array().unwrap().len(), 14);
}

#[tokio::test]
async fn desktop_categories_and_vendors_reach_the_phone() {
    use spendly_lib::mobile::types::{Category, Vendor};
    let ctx = setup();
    let token = pair(&ctx, "phone-ref").await;
    let mut events = ctx.state.events.subscribe();
    let cat = |id: &str, archived: bool| Category { id: id.into(), name: id.into(), color: "#000000".into(), kind: "expense".into(), archived };
    ctx.state.set_reference(vec![cat("cat-pets", false), cat("cat-old", true)], vec![Vendor { id: "v1".into(), name: "Pet Corner".into(), default_category_id: Some("cat-pets".into()) }]);
    assert!(matches!(events.try_recv(), Ok(spendly_lib::mobile::types::MobileEvent::ReferenceChanged)));

    let (_, cats) = send(&ctx.app, get("/api/v1/categories", Some(&token))).await;
    assert_eq!(cats.as_array().unwrap().len(), 2);
    assert_eq!(cats[1]["archived"], true);
    let (_, vendors) = send(&ctx.app, get("/api/v1/vendors", Some(&token))).await;
    assert_eq!(vendors[0]["name"], "Pet Corner");

    let quick = |cat: &str| {
        json_req(
            Method::POST,
            "/api/v1/expenses/quick",
            Some(&token),
            json!({ "clientId": format!("q-{cat}"), "amountMinor": 500, "currency": "LKR", "date": "2026-12-08", "vendor": "Pet Corner", "categoryId": cat, "paymentMethod": "Cash" }),
        )
    };
    assert_eq!(send(&ctx.app, quick("cat-pets")).await.0, StatusCode::CREATED, "a new desktop category is accepted");
    assert_eq!(send(&ctx.app, quick("cat-food")).await.0, StatusCode::BAD_REQUEST, "categories no longer on the desktop are rejected");

    // Sending the same lists again doesn't notify phones.
    while events.try_recv().is_ok() {}
    ctx.state.set_reference(vec![cat("cat-pets", false), cat("cat-old", true)], vec![Vendor { id: "v1".into(), name: "Pet Corner".into(), default_category_id: Some("cat-pets".into()) }]);
    assert!(events.try_recv().is_err());
}

#[tokio::test]
async fn income_drafts_from_the_phone() {
    let ctx = setup();
    let token = pair(&ctx, "phone-inc").await;
    let body = |client: &str, cat: &str| json!({ "clientId": client, "amountMinor": 4_100_000, "currency": "LKR", "date": "2026-12-03", "source": "Northwind", "categoryId": cat });
    let (status, res) = send(&ctx.app, json_req(Method::POST, "/api/v1/income/quick", Some(&token), body("i1", "cat-client"))).await;
    assert_eq!(status, StatusCode::CREATED, "{res}");
    assert_eq!(res["income"]["status"], "draft");
    let (status, res) = send(&ctx.app, json_req(Method::POST, "/api/v1/income/quick", Some(&token), body("i1", "cat-client"))).await;
    assert_eq!((status, res["duplicate"].as_bool()), (StatusCode::OK, Some(true)));
    // Expense categories aren't income categories.
    assert_eq!(send(&ctx.app, json_req(Method::POST, "/api/v1/income/quick", Some(&token), body("i2", "cat-food"))).await.0, StatusCode::BAD_REQUEST);
    let id = ctx.state.store.list_income(None, Some("draft")).unwrap()[0].id.clone();
    ctx.state.store.resolve_income(&id, true).unwrap();
    let (_, list) = send(&ctx.app, get("/api/v1/income/quick", Some(&token))).await;
    assert_eq!(list[0]["status"], "accepted");
}

#[tokio::test]
async fn photos_attach_to_expenses_and_skip_review() {
    let ctx = setup();
    let token = pair(&ctx, "phone-photo").await;
    // Photo first (the queue may send it before the expense), then the expense.
    let (status, res) = send(&ctx.app, multipart_with(&token, "up-photo", &png_bytes(7), None, Some("exp-1"))).await;
    assert_eq!(status, StatusCode::CREATED, "{res}");
    assert_eq!(res["receipt"]["attachedTo"], "exp-1");
    let photo_id = res["receipt"]["id"].as_str().unwrap().to_string();
    let (status, res) = send(
        &ctx.app,
        json_req(
            Method::POST,
            "/api/v1/expenses/quick",
            Some(&token),
            json!({ "clientId": "exp-1", "amountMinor": 9_900, "currency": "LKR", "date": "2026-12-08", "vendor": "Cafe", "categoryId": "cat-food", "paymentMethod": "Card" }),
        ),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{res}");
    assert_eq!(res["expense"]["photoId"], photo_id.as_str());
    wait_for_stage(&ctx.state, &photo_id, ReceiptStage::ReadyForReview).await;
    // Attached photos aren't offered for receipt review on their own.
    let review: Vec<_> = ctx.state.store.receipts_in_stage(ReceiptStage::ReadyForReview).unwrap().into_iter().filter(|r| r.attached_to.is_none()).collect();
    assert!(review.is_empty());
    assert_eq!(send(&ctx.app, multipart_with(&token, "up-bad", &png_bytes(8), None, Some("no spaces allowed"))).await.0, StatusCode::BAD_REQUEST);
}

/// macOS can render a PDF's first page with the built-in `sips`, so PDF receipts get an image to read.
#[cfg(target_os = "macos")]
#[tokio::test]
async fn pdf_receipts_are_rendered_to_an_image() {
    let ctx = setup();
    let token = pair(&ctx, "phone-pdf").await;
    // Make a real one-page PDF from a PNG with sips.
    let dir = tempfile::tempdir().unwrap();
    let png = dir.path().join("r.png");
    let pdf = dir.path().join("r.pdf");
    std::fs::write(&png, png_bytes(3)).unwrap();
    let ok = std::process::Command::new("/usr/bin/sips").args(["-s", "format", "pdf"]).arg(&png).arg("--out").arg(&pdf).status().unwrap();
    assert!(ok.success());
    let (status, res) = send(&ctx.app, multipart(&token, "up-pdf", &std::fs::read(&pdf).unwrap(), None)).await;
    assert_eq!(status, StatusCode::CREATED, "{res}");
    assert_eq!(res["receipt"]["mime"], "application/pdf");
    let id = res["receipt"]["id"].as_str().unwrap().to_string();
    wait_for_stage(&ctx.state, &id, ReceiptStage::ReadyForReview).await;
    let row = ctx.state.store.get_receipt(&id).unwrap().unwrap();
    let enhanced = row.enhanced_path.expect("the first page was rendered and enhanced");
    assert!(std::path::Path::new(&enhanced).exists());
}

#[tokio::test]
async fn desktop_data_follows_desktop_edits_and_deletions() {
    let dir = tempfile::tempdir().unwrap();
    let ledger = std::sync::Arc::new(spendly_lib::ledger::Ledger::open(&dir.path().join("ledger.db")).unwrap());
    let mut state = AppState::with_store(Store::open_in_memory().unwrap(), dir.path().join("receipts"), "test", None).unwrap();
    state.ledger = Some(ledger.clone());
    let ctx = Ctx { app: api::router(state.clone()), state, _dir: dir };
    let token = pair(&ctx, "phone-sync").await;
    let device_id = ctx.state.store.list_devices().unwrap().into_iter().find(|d| d.name == "Test Phone").unwrap().id;

    // Approved from this phone, then edited on the desktop.
    ledger
        .put(
            "expense",
            &[json!({ "id": "e1", "number": "EXP-5001", "date": "2026-12-08", "vendorName": "Keells (edited)", "amountMinor": 2_500, "currency": "LKR",
                      "categoryId": "cat-food", "status": "paid", "origin": { "deviceId": device_id, "kind": "quick", "id": "q1" } })],
        )
        .unwrap();
    let (status, body) = send(&ctx.app, get("/api/v1/desktop-data", Some(&token))).await;
    assert_eq!(status, StatusCode::OK, "{body}");
    assert_eq!(body["linked"][0]["sourceId"], "q1");
    assert_eq!(body["linked"][0]["title"], "Keells (edited)");
    assert_eq!(body["recent"][0]["number"], "EXP-5001");
    assert_eq!(body["numbers"], json!(["EXP-5001"]));

    // Deleted on the desktop: gone from both lists.
    ledger.delete("expense", &["e1".into()]).unwrap();
    let (_, body) = send(&ctx.app, get("/api/v1/desktop-data", Some(&token))).await;
    assert!(body["linked"].as_array().unwrap().is_empty());
    assert!(body["numbers"].as_array().unwrap().is_empty());
    assert_eq!(send(&ctx.app, get("/api/v1/desktop-data", None)).await.0, StatusCode::UNAUTHORIZED);
}
