//! Single-use, short-lived pairing codes and QR rendering.

use std::{
    collections::VecDeque,
    time::{Duration, Instant},
};

use base64::Engine;
use chrono::{DateTime, Utc};
use qrcode::{render::svg, EcLevel, QrCode};
use sha2::{Digest, Sha256};

use super::types::{PairingPayload, PAIRING_TTL_SECONDS};

/// 32 random bytes, base64url without padding (43 chars).
pub fn random_token() -> String {
    let bytes: [u8; 32] = rand::random();
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn digest(s: &str) -> [u8; 32] {
    Sha256::digest(s.as_bytes()).into()
}

/// Constant-time comparison of two digests.
fn ct_eq(a: &[u8; 32], b: &[u8; 32]) -> bool {
    a.iter().zip(b.iter()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[derive(Default)]
pub struct Pairing {
    current: Option<([u8; 32], DateTime<Utc>)>,
    attempts: VecDeque<Instant>,
}

pub const MAX_ATTEMPTS_PER_MINUTE: usize = 10;

impl Pairing {
    /// Create a new code, invalidating any previous one.
    pub fn issue(&mut self) -> (String, DateTime<Utc>) {
        let code = random_token();
        let expires = Utc::now() + chrono::Duration::seconds(PAIRING_TTL_SECONDS);
        self.current = Some((digest(&code), expires));
        (code, expires)
    }

    pub fn clear(&mut self) {
        self.current = None;
    }

    /// Record an attempt; returns false when the rate limit is exceeded.
    pub fn allow_attempt(&mut self) -> bool {
        let now = Instant::now();
        while self.attempts.front().is_some_and(|t| now.duration_since(*t) > Duration::from_secs(60)) {
            self.attempts.pop_front();
        }
        if self.attempts.len() >= MAX_ATTEMPTS_PER_MINUTE {
            return false;
        }
        self.attempts.push_back(now);
        true
    }

    /// Verify and consume the code (single use).
    pub fn redeem(&mut self, code: &str) -> bool {
        let Some((hash, expires)) = &self.current else { return false };
        if Utc::now() > *expires || !ct_eq(hash, &digest(code)) {
            return false;
        }
        self.current = None;
        true
    }

    #[cfg(test)]
    pub fn force_expire(&mut self) {
        if let Some((_, exp)) = &mut self.current {
            *exp = Utc::now() - chrono::Duration::seconds(1);
        }
    }
}

pub fn qr_svg(payload: &PairingPayload) -> String {
    let json = serde_json::to_string(payload).expect("payload serialises");
    let code = QrCode::with_error_correction_level(json.as_bytes(), EcLevel::M).expect("payload fits in a QR code");
    code.render::<svg::Color>()
        .min_dimensions(240, 240)
        .quiet_zone(true)
        .dark_color(svg::Color("#17171B"))
        .light_color(svg::Color("#FFFFFF"))
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn code_is_single_use() {
        let mut p = Pairing::default();
        let (code, _) = p.issue();
        assert!(!p.redeem("wrong"));
        assert!(p.redeem(&code));
        assert!(!p.redeem(&code));
    }

    #[test]
    fn new_code_invalidates_old() {
        let mut p = Pairing::default();
        let (old, _) = p.issue();
        let (new, _) = p.issue();
        assert!(!p.redeem(&old));
        assert!(p.redeem(&new));
    }

    #[test]
    fn expired_code_is_rejected() {
        let mut p = Pairing::default();
        let (code, _) = p.issue();
        p.force_expire();
        assert!(!p.redeem(&code));
    }

    #[test]
    fn rate_limits_attempts() {
        let mut p = Pairing::default();
        for _ in 0..MAX_ATTEMPTS_PER_MINUTE {
            assert!(p.allow_attempt());
        }
        assert!(!p.allow_attempt());
    }

    #[test]
    fn tokens_are_unique_and_url_safe() {
        let a = random_token();
        let b = random_token();
        assert_ne!(a, b);
        assert_eq!(a.len(), 43);
        assert!(a.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
    }
}
