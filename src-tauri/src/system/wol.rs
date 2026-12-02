use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};

/// Parses a MAC address (`AA:BB:CC:DD:EE:FF`, `AA-BB-CC-DD-EE-FF`, `AABB.CCDD.EEFF`, or `AABBCCDDEEFF`).
pub fn parse_mac_address(raw: &str) -> Result<[u8; 6], String> {
    let hex_only: String = raw.chars().filter(|c| c.is_ascii_hexdigit()).collect();
    if hex_only.len() != 12 {
        return Err(format!(
            "Некорректный MAC-адрес '{}': ожидается 12 hex-символов",
            raw
        ));
    }

    let mut mac = [0u8; 6];
    for (idx, chunk) in hex_only.as_bytes().chunks(2).enumerate() {
        let pair = std::str::from_utf8(chunk).map_err(|_| "Ошибка разбора MAC".to_string())?;
        mac[idx] = u8::from_str_radix(pair, 16)
            .map_err(|_| format!("Некорректный байт MAC '{}'", pair))?;
    }
    Ok(mac)
}

/// Builds a 102-byte Wake-on-LAN Magic Packet: 6x `0xFF` + 16x MAC address.
pub fn build_magic_packet(mac: [u8; 6]) -> [u8; 102] {
    let mut packet = [0u8; 102];
    packet[..6].fill(0xFF);
    for i in 0..16 {
        let start = 6 + i * 6;
        packet[start..start + 6].copy_from_slice(&mac);
    }
    packet
}

/// Sends a Wake-on-LAN UDP Magic Packet on port 9 to global and subnet broadcast addresses.
pub fn send_magic_packet(mac_str: &str, peer_ip: Option<&str>) -> Result<(), String> {
    let mac = parse_mac_address(mac_str)?;
    let packet = build_magic_packet(mac);

    let socket = UdpSocket::bind("0.0.0.0:0")
        .map_err(|e| format!("Не удалось открыть UDP-сокет для Wake-on-LAN: {}", e))?;
    socket
        .set_broadcast(true)
        .map_err(|e| format!("Не удалось включить SO_BROADCAST: {}", e))?;

    let mut targets = vec![SocketAddr::new(IpAddr::V4(Ipv4Addr::BROADCAST), 9)];

    if let Some(ip_str) = peer_ip {
        if let Ok(v4) = ip_str.trim().parse::<Ipv4Addr>() {
            let octets = v4.octets();
            let subnet_bcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
            targets.push(SocketAddr::new(IpAddr::V4(subnet_bcast), 9));
        }
    }

    if let Ok(IpAddr::V4(local_v4)) = local_ip_address::local_ip() {
        let octets = local_v4.octets();
        let subnet_bcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
        targets.push(SocketAddr::new(IpAddr::V4(subnet_bcast), 9));
    }

    targets.sort();
    targets.dedup();

    let mut sent_any = false;
    let mut last_err = String::new();
    for target in targets {
        match socket.send_to(&packet, target) {
            Ok(_) => sent_any = true,
            Err(e) => last_err = e.to_string(),
        }
    }

    if sent_any {
        Ok(())
    } else {
        Err(format!("Не удалось отправить Magic Packet: {}", last_err))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_mac_accepts_common_formats_and_rejects_invalid() {
        assert_eq!(
            parse_mac_address("AA:BB:CC:DD:EE:FF").unwrap(),
            [0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF]
        );
        assert_eq!(
            parse_mac_address("aa-bb-cc-dd-ee-ff").unwrap(),
            [0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF]
        );
        assert_eq!(
            parse_mac_address("aabb.ccdd.eeff").unwrap(),
            [0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF]
        );
        assert!(parse_mac_address("AA:BB:CC").is_err());
        assert!(parse_mac_address("ZZ:BB:CC:DD:EE:FF").is_err());
    }

    #[test]
    fn build_magic_packet_has_header_and_16_repetitions() {
        let mac = [0x01, 0x23, 0x45, 0x67, 0x89, 0xAB];
        let packet = build_magic_packet(mac);
        assert_eq!(packet.len(), 102);
        assert_eq!(&packet[..6], &[0xFF; 6]);
        for i in 0..16 {
            let offset = 6 + i * 6;
            assert_eq!(&packet[offset..offset + 6], &mac);
        }
    }
}
