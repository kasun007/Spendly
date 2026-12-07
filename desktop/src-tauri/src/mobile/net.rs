//! Network interface selection and peer restrictions. The server is never exposed on
//! public addresses: it binds only to private IPv4 interface addresses and rejects
//! connections from peers outside private/loopback/link-local ranges.

use std::net::{IpAddr, Ipv4Addr};

/// RFC 1918 private IPv4 addresses of interfaces that are up (excludes loopback and link-local).
pub fn private_ipv4_addrs() -> Vec<Ipv4Addr> {
    let mut out: Vec<Ipv4Addr> = if_addrs::get_if_addrs()
        .unwrap_or_default()
        .into_iter()
        .filter(|i| !i.is_loopback() && i.is_oper_up())
        .filter_map(|i| match i.ip() {
            IpAddr::V4(v4) if v4.is_private() && !v4.is_link_local() => Some(v4),
            _ => None,
        })
        .collect();
    out.sort_by_key(|ip| rank(*ip));
    out.dedup();
    out
}

/// Prefer typical home/office Wi-Fi ranges first so the QR code lists the likeliest address first.
fn rank(ip: Ipv4Addr) -> u8 {
    match ip.octets() {
        [192, 168, ..] => 0,
        [10, ..] => 1,
        [172, b, ..] if (16..=31).contains(&b) => 2,
        _ => 3,
    }
}

pub fn is_allowed_peer(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_loopback() || v4.is_private() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return is_allowed_peer(IpAddr::V4(v4));
            }
            // Loopback, unique local (fc00::/7) and link-local (fe80::/10).
            v6.is_loopback() || (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_only_local_peers() {
        assert!(is_allowed_peer("192.168.1.20".parse().unwrap()));
        assert!(is_allowed_peer("10.0.0.5".parse().unwrap()));
        assert!(is_allowed_peer("172.20.1.1".parse().unwrap()));
        assert!(is_allowed_peer("127.0.0.1".parse().unwrap()));
        assert!(is_allowed_peer("::ffff:192.168.1.20".parse().unwrap()));
        assert!(is_allowed_peer("fe80::1".parse().unwrap()));
        assert!(!is_allowed_peer("8.8.8.8".parse().unwrap()));
        assert!(!is_allowed_peer("172.32.0.1".parse().unwrap()));
        assert!(!is_allowed_peer("2001:4860::8888".parse().unwrap()));
    }

    #[test]
    fn ranks_home_networks_first() {
        let mut v = vec!["10.0.0.2".parse::<Ipv4Addr>().unwrap(), "192.168.1.4".parse().unwrap()];
        v.sort_by_key(|ip| rank(*ip));
        assert_eq!(v[0].to_string(), "192.168.1.4");
    }
}
