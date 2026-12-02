use std::net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket};
use std::sync::Arc;
use std::time::Duration;

use chrono::Utc;
use tokio::net::UdpSocket as TokioUdpSocket;

use super::protocol::{BeaconPacket, DiscoveredPeer, API_VERSION, DEFAULT_DISCOVERY_PORT};
use super::{local_device_ping, NetworkState};

const BEACON_MAGIC: &str = "JARVISHUB_BEACON_V2";

pub async fn run_discovery_loop(state: Arc<NetworkState>) {
    let listener_state = Arc::clone(&state);
    tokio::spawn(async move {
        listen_beacons(listener_state).await;
    });

    broadcast_loop(state).await;
}

async fn listen_beacons(state: Arc<NetworkState>) {
    let bind_addr = format!("0.0.0.0:{}", DEFAULT_DISCOVERY_PORT);
    let socket = match TokioUdpSocket::bind(&bind_addr).await {
        Ok(s) => s,
        Err(e) => {
            eprintln!("[JarvisHub Discovery] UDP bind {} failed: {}", bind_addr, e);
            return;
        }
    };
    let _ = socket.set_broadcast(true);

    let mut buf = [0u8; 2048];
    loop {
        let Ok((len, src_addr)) = socket.recv_from(&mut buf).await else {
            tokio::time::sleep(Duration::from_secs(1)).await;
            continue;
        };

        let Ok(packet) = serde_json::from_slice::<BeaconPacket>(&buf[..len]) else {
            continue;
        };

        if packet.magic != BEACON_MAGIC {
            continue;
        }

        let self_ping = local_device_ping(state.port, false);
        let peer_ip = match src_addr.ip() {
            IpAddr::V4(v4) if !v4.is_unspecified() => v4.to_string(),
            _ => packet.ip.clone(),
        };

        if packet.hostname == self_ping.hostname && (peer_ip == self_ping.ip || peer_ip == "127.0.0.1") {
            continue;
        }

        let peer = DiscoveredPeer {
            hostname: packet.hostname,
            os: packet.os,
            ip: peer_ip.clone(),
            port: packet.port,
            last_seen_at: Utc::now().to_rfc3339(),
        };

        {
            let mut map = state.discovered_peers.write().await;
            map.insert(format!("{}:{}", peer.ip, peer.port), peer.clone());
        }

        state.emit_event("peer-discovered", peer);
    }
}

async fn broadcast_loop(state: Arc<NetworkState>) {
    let std_sock = match UdpSocket::bind("0.0.0.0:0") {
        Ok(s) => s,
        Err(e) => {
            eprintln!("[JarvisHub Discovery] Failed to create broadcast socket: {}", e);
            return;
        }
    };
    let _ = std_sock.set_broadcast(true);
    let _ = std_sock.set_nonblocking(true);

    let socket = match TokioUdpSocket::from_std(std_sock) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("[JarvisHub Discovery] Tokio UDP wrap error: {}", e);
            return;
        }
    };

    loop {
        let info = local_device_ping(state.port, false);
        let packet = BeaconPacket {
            magic: BEACON_MAGIC.to_string(),
            hostname: info.hostname,
            os: info.os,
            ip: info.ip.clone(),
            port: state.port,
            version: API_VERSION.to_string(),
        };

        if let Ok(payload) = serde_json::to_vec(&packet) {
            let mut targets = vec![SocketAddr::new(
                IpAddr::V4(Ipv4Addr::BROADCAST),
                DEFAULT_DISCOVERY_PORT,
            )];

            if let Ok(v4) = info.ip.parse::<Ipv4Addr>() {
                let octets = v4.octets();
                let subnet_bcast = Ipv4Addr::new(octets[0], octets[1], octets[2], 255);
                targets.push(SocketAddr::new(
                    IpAddr::V4(subnet_bcast),
                    DEFAULT_DISCOVERY_PORT,
                ));
            }

            for target in targets {
                let _ = socket.send_to(&payload, target).await;
            }
        }

        tokio::time::sleep(Duration::from_secs(5)).await;
    }
}
