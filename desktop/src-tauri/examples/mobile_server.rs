//! Run the mobile companion server without the desktop UI, for API testing.
//!
//!   cargo run --example mobile_server [data-dir]
//!
//! Prints a pairing payload (the QR contents) as `PAIRING {...}`. Commands on stdin:
//!   pair                         issue a new pairing code
//!   approve <receiptId> <EXP-n>  approve an uploaded receipt
//!   reject <receiptId>           reject an uploaded receipt
//!   accept <quickId> <EXP-n>     accept a quick-expense draft
//!   revoke <deviceId>            revoke a device
//!   devices | inbox | quit
//! Set AUTO_APPROVE=1 to approve receipts automatically once they're ready for review.

use std::path::PathBuf;

use spendly_lib::mobile::{types::MobileEvent, AppState, MobileController};
use tokio::io::{AsyncBufReadExt, BufReader};

#[tokio::main]
async fn main() {
    let dir = std::env::args()
        .nth(1)
        .map(PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("spendly-mobile-dev"));
    let state = AppState::open(&dir, env!("CARGO_PKG_VERSION")).expect("open store");
    let ctl = std::sync::Arc::new(MobileController::new(state));
    ctl.resume_interrupted();
    let info = ctl.start(None, true).await.expect("start server");
    println!("DATA {}", dir.display());
    println!("INFO {}", serde_json::to_string(&info).unwrap());
    println!("PAIRING {}", serde_json::to_string(&ctl.new_pairing().await.unwrap().payload).unwrap());

    let auto = std::env::var("AUTO_APPROVE").is_ok_and(|v| v == "1");
    let mut rx = ctl.state.events.subscribe();
    let ctl2 = ctl.clone();
    tokio::spawn(async move {
        let mut n = 9000;
        while let Ok(ev) = rx.recv().await {
            if let MobileEvent::Receipt { receipt } = &ev {
                println!("EVENT receipt {} {}", receipt.id, receipt.stage.as_str());
                if auto && receipt.stage == spendly_lib::mobile::types::ReceiptStage::ReadyForReview {
                    n += 1;
                    let _ = ctl2.resolve_receipt(&receipt.id, true, Some(&format!("EXP-{n}")));
                }
            } else {
                println!("EVENT {}", serde_json::to_string(&ev).unwrap());
            }
        }
    });

    let mut lines = BufReader::new(tokio::io::stdin()).lines();
    loop {
        tokio::select! {
            _ = tokio::signal::ctrl_c() => break,
            line = lines.next_line() => {
                let Ok(Some(line)) = line else { break };
                let parts: Vec<&str> = line.split_whitespace().collect();
                match parts.as_slice() {
                    ["pair"] => println!("PAIRING {}", serde_json::to_string(&ctl.new_pairing().await.unwrap().payload).unwrap()),
                    ["approve", id, num] => println!("OK {:?}", ctl.resolve_receipt(id, true, Some(num))),
                    ["reject", id] => println!("OK {:?}", ctl.resolve_receipt(id, false, None)),
                    ["accept", id, num] => println!("OK {:?}", ctl.resolve_quick(id, true, Some(num))),
                    ["revoke", id] => println!("OK {:?}", ctl.revoke(id)),
                    ["devices"] => println!("{}", serde_json::to_string_pretty(&ctl.devices().unwrap()).unwrap()),
                    ["inbox"] => println!("{}", serde_json::to_string_pretty(&ctl.inbox().unwrap()).unwrap()),
                    ["quit"] => break,
                    [] => {}
                    _ => println!("unknown command"),
                }
            }
        }
    }
    ctl.stop().await;
    println!("STOPPED");
}
