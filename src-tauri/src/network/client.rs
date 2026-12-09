use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use futures_util::StreamExt;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::State;
use tokio::io::AsyncWriteExt;
use tokio_util::io::ReaderStream;
use walkdir::WalkDir;

use crate::commands::device::get_device_info;
use crate::commands::files::expand_user_path;
use crate::db::default_transfer_dir;
use crate::system::monitor::HardwareStats;
use crate::system::session::{execute_session_control, SessionControlRequest, SessionControlResult};
use crate::system::wol::{parse_mac_address, send_magic_packet};

use super::protocol::{
    compute_sha256_file, decode_header_value, encode_header_value, sanitize_relative_path,
    verify_sha256, ClipboardRequest, DeviceTreeResponse, DiscoveredPeer, FolderManifestResponse,
    MobileDropItemDto, PingResponse, PullRequest, TransferProgressEvent, UploadAckResponse,
};
use super::rbac::generate_mobile_token;
use super::remote_fs::{
    build_roots_response, canonicalize_roots, list_dir_within_roots,
    load_or_init_allowed_remote_roots, pick_unique_dest, save_allowed_remote_roots,
    search_within_roots, RemoteFsListResponse, RemoteFsPullResult, RemoteFsSearchResponse,
    RemoteRootDto,
};
use super::NetworkState;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerSummary {
    pub id: i64,
    pub device_name: String,
    pub os: String,
    pub last_ip: String,
    pub port: u16,
    pub pairing_secret: String,
    pub status: String,
    pub last_seen_at: String,
    pub mac_address: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AccessProfileDto {
    pub id: i64,
    pub name: String,
    pub role: String,
    pub token: String,
    pub allowed_node_ids_json: String,
    pub target_dir: Option<String>,
    pub is_active: bool,
    pub created_at: String,
    pub last_used_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NetworkSettingsDto {
    pub pairing_secret: String,
    pub default_transfer_dir: String,
    pub server_port: u16,
    pub allowed_remote_roots: Vec<String>,
    pub mobile_pin: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferResultDto {
    pub files_transferred: usize,
    pub total_bytes: u64,
    pub target_dir: String,
}

fn http_client() -> Client {
    Client::builder()
        .connect_timeout(Duration::from_secs(4))
        .build()
        .unwrap_or_else(|_| Client::new())
}

/// Periodically pings registered peers and refreshes cache when a peer comes online.
pub async fn run_peer_monitor_loop(state: Arc<NetworkState>) {
    tokio::time::sleep(Duration::from_secs(3)).await;

    loop {
        let peers: Vec<(i64, String, i64, String, String)> = sqlx::query_as(
            "SELECT id, last_ip, port, pairing_secret, status FROM peers ORDER BY id ASC",
        )
        .fetch_all(&state.db_pool)
        .await
        .unwrap_or_default();

        for (peer_id, ip, port, secret, prev_status) in peers {
            let effective_secret = if secret.trim().is_empty() {
                state.get_pairing_secret().await
            } else {
                secret
            };

            match ping_and_sync_peer(&state, peer_id, &ip, port as u16, &effective_secret).await {
                Ok(_) => {
                    if prev_status != "online" {
                        state.emit_event("peers-updated", peer_id);
                    }
                }
                Err(_) => {
                    let _ = sqlx::query("UPDATE peers SET status = 'offline' WHERE id = ?1")
                        .bind(peer_id)
                        .execute(&state.db_pool)
                        .await;
                    if prev_status != "offline" {
                        state.emit_event("peers-updated", peer_id);
                    }
                }
            }
        }

        tokio::time::sleep(Duration::from_secs(10)).await;
    }
}

async fn ping_and_sync_peer(
    state: &NetworkState,
    peer_id: i64,
    ip: &str,
    port: u16,
    secret: &str,
) -> Result<DeviceTreeResponse, String> {
    let client = http_client();
    let ping_url = format!("http://{}:{}/api/ping", ip, port);
    let ping_resp = client
        .get(&ping_url)
        .send()
        .await
        .map_err(|e| format!("Пир {}:{} недоступен: {}", ip, port, e))?;

    if !ping_resp.status().is_success() {
        return Err(format!("Ошибка /api/ping: {}", ping_resp.status()));
    }

    let ping: PingResponse = ping_resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ /api/ping: {}", e))?;

    let tree_url = format!("http://{}:{}/api/tree", ip, port);
    let tree_resp = client
        .get(&tree_url)
        .header("x-jarvis-secret", secret)
        .send()
        .await
        .map_err(|e| format!("Ошибка запроса /api/tree: {}", e))?;

    if tree_resp.status() == reqwest::StatusCode::UNAUTHORIZED {
        return Err("Неверный Pairing-ключ для удалённого устройства".to_string());
    }
    if !tree_resp.status().is_success() {
        return Err(format!("Ошибка /api/tree: {}", tree_resp.status()));
    }

    let tree: DeviceTreeResponse = tree_resp
        .json()
        .await
        .map_err(|e| format!("Ошибка разбора /api/tree: {}", e))?;

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "UPDATE peers SET device_name = ?1, os = ?2, status = 'online', last_seen_at = ?3 WHERE id = ?4",
    )
    .bind(&ping.hostname)
    .bind(&ping.os)
    .bind(&now)
    .bind(peer_id)
    .execute(&state.db_pool)
    .await
    .map_err(|e| format!("Ошибка обновления статуса пира: {}", e))?;

    replace_remote_cache(state, peer_id, &tree).await?;
    state.emit_event("remote-cache-updated", peer_id);

    Ok(tree)
}

async fn replace_remote_cache(
    state: &NetworkState,
    peer_id: i64,
    tree: &DeviceTreeResponse,
) -> Result<(), String> {
    let mut tx = state
        .db_pool
        .begin()
        .await
        .map_err(|e| format!("Ошибка транзакции кэша: {}", e))?;

    sqlx::query("DELETE FROM remote_items_cache WHERE peer_id = ?1")
        .bind(peer_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Ошибка очистки кэша пира: {}", e))?;

    for item in &tree.items {
        let tags_json = serde_json::to_string(&item.tags).unwrap_or_else(|_| "[]".to_string());
        sqlx::query(
            "INSERT INTO remote_items_cache (
                peer_id, remote_item_id, node_path, name, physical_path, item_type, size_bytes, tags, notes, synced_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        )
        .bind(peer_id)
        .bind(item.id)
        .bind(&item.node_path)
        .bind(&item.name)
        .bind(&item.physical_path)
        .bind(&item.item_type)
        .bind(item.size_bytes.map(|s| s as i64))
        .bind(&tags_json)
        .bind(&item.notes)
        .bind(&tree.synced_at)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Ошибка записи кэша элемента: {}", e))?;
    }

    tx.commit()
        .await
        .map_err(|e| format!("Ошибка сохранения транзакции кэша: {}", e))?;

    Ok(())
}

#[tauri::command]
pub async fn get_network_settings(
    state: State<'_, Arc<NetworkState>>,
) -> Result<NetworkSettingsDto, String> {
    let pairing_secret = state.get_pairing_secret().await;

    let transfer_dir_row: Option<(String,)> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'default_transfer_dir' LIMIT 1",
    )
    .fetch_optional(&state.db_pool)
    .await
    .ok()
    .flatten();

    let default_dir = transfer_dir_row
        .map(|(v,)| v)
        .filter(|v| !v.trim().is_empty())
        .unwrap_or_else(|| default_transfer_dir().to_string_lossy().to_string());

    let allowed_remote_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let mobile_pin = state.get_mobile_pin().await;

    Ok(NetworkSettingsDto {
        pairing_secret,
        default_transfer_dir: default_dir,
        server_port: state.port,
        allowed_remote_roots,
        mobile_pin,
    })
}

#[tauri::command]
pub async fn update_network_settings(
    state: State<'_, Arc<NetworkState>>,
    pairing_secret: String,
    default_transfer_dir_val: String,
    allowed_remote_roots: Option<Vec<String>>,
) -> Result<NetworkSettingsDto, String> {
    let clean_secret = pairing_secret.trim().to_string();
    let clean_dir = if default_transfer_dir_val.trim().is_empty() {
        default_transfer_dir().to_string_lossy().to_string()
    } else {
        default_transfer_dir_val.trim().to_string()
    };

    sqlx::query(
        "INSERT INTO app_settings (key, value) VALUES ('pairing_secret', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(&clean_secret)
    .execute(&state.db_pool)
    .await
    .map_err(|e| format!("Не удалось сохранить pairing_secret: {}", e))?;

    sqlx::query(
        "INSERT INTO app_settings (key, value) VALUES ('default_transfer_dir', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(&clean_dir)
    .execute(&state.db_pool)
    .await
    .map_err(|e| format!("Не удалось сохранить папку по умолчанию: {}", e))?;

    state.set_pairing_secret(clean_secret.clone()).await;

    let saved_roots = match allowed_remote_roots {
        Some(roots) => save_allowed_remote_roots(&state.db_pool, &roots).await?,
        None => load_or_init_allowed_remote_roots(&state.db_pool).await,
    };
    let mobile_pin = state.get_mobile_pin().await;

    Ok(NetworkSettingsDto {
        pairing_secret: clean_secret,
        default_transfer_dir: clean_dir,
        server_port: state.port,
        allowed_remote_roots: saved_roots,
        mobile_pin,
    })
}

#[tauri::command]
pub async fn list_discovered_peers(
    state: State<'_, Arc<NetworkState>>,
) -> Result<Vec<DiscoveredPeer>, String> {
    let map = state.discovered_peers.read().await;
    Ok(map.values().cloned().collect())
}

#[tauri::command]
pub async fn connect_peer_manual(
    state: State<'_, Arc<NetworkState>>,
    ip: String,
    port: Option<u16>,
    pairing_secret: String,
    mac_address: Option<String>,
) -> Result<PeerSummary, String> {
    let clean_ip = ip.trim().to_string();
    if clean_ip.is_empty() {
        return Err("Укажите IP-адрес второго устройства".to_string());
    }
    let target_port = port.unwrap_or(state.port);
    let clean_secret = if pairing_secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        pairing_secret.trim().to_string()
    };

    let clean_mac = match mac_address.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(m) => {
            parse_mac_address(m)?;
            Some(m.to_uppercase())
        }
        None => None,
    };

    let client = http_client();
    let ping_url = format!("http://{}:{}/api/ping", clean_ip, target_port);
    let ping_resp = client
        .get(&ping_url)
        .send()
        .await
        .map_err(|e| format!("Не удалось подключиться к {}:{}: {}", clean_ip, target_port, e))?;

    if !ping_resp.status().is_success() {
        return Err(format!("Удалённый узел вернул статус {}", ping_resp.status()));
    }

    let ping: PingResponse = ping_resp
        .json()
        .await
        .map_err(|e| format!("Некорректный ответ /api/ping: {}", e))?;

    let now = Utc::now().to_rfc3339();
    sqlx::query(
        "INSERT INTO peers (device_name, os, last_ip, port, pairing_secret, status, last_seen_at, mac_address)
         VALUES (?1, ?2, ?3, ?4, ?5, 'online', ?6, ?7)
         ON CONFLICT(last_ip, port) DO UPDATE SET
           device_name = excluded.device_name,
           os = excluded.os,
           pairing_secret = excluded.pairing_secret,
           status = 'online',
           last_seen_at = excluded.last_seen_at,
           mac_address = COALESCE(excluded.mac_address, peers.mac_address)",
    )
    .bind(&ping.hostname)
    .bind(&ping.os)
    .bind(&clean_ip)
    .bind(target_port as i64)
    .bind(&clean_secret)
    .bind(&now)
    .bind(&clean_mac)
    .execute(&state.db_pool)
    .await
    .map_err(|e| format!("Не удалось сохранить пир в БД: {}", e))?;

    let (peer_id, saved_mac): (i64, Option<String>) = sqlx::query_as(
        "SELECT id, mac_address FROM peers WHERE last_ip = ?1 AND port = ?2 LIMIT 1",
    )
    .bind(&clean_ip)
    .bind(target_port as i64)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|e| format!("Не удалось прочитать сохранённый пир: {}", e))?;

    ping_and_sync_peer(&state, peer_id, &clean_ip, target_port, &clean_secret).await?;
    state.emit_event("peers-updated", peer_id);

    Ok(PeerSummary {
        id: peer_id,
        device_name: ping.hostname,
        os: ping.os,
        last_ip: clean_ip,
        port: target_port,
        pairing_secret: clean_secret,
        status: "online".to_string(),
        last_seen_at: now,
        mac_address: saved_mac,
    })
}

#[tauri::command]
pub async fn sync_peer(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
) -> Result<PeerSummary, String> {
    let row: (String, String, String, i64, String, String, Option<String>) = sqlx::query_as(
        "SELECT device_name, os, last_ip, port, pairing_secret, last_seen_at, mac_address FROM peers WHERE id = ?1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Устройство не найдено в базе".to_string())?;

    let (device_name, os, ip, port, secret, _last_seen_at, mac_address) = row;
    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    match ping_and_sync_peer(&state, peer_id, &ip, port as u16, &effective_secret).await {
        Ok(tree) => {
            state.emit_event("peers-updated", peer_id);
            Ok(PeerSummary {
                id: peer_id,
                device_name: tree.device.hostname,
                os: tree.device.os,
                last_ip: ip,
                port: port as u16,
                pairing_secret: effective_secret,
                status: "online".to_string(),
                last_seen_at: Utc::now().to_rfc3339(),
                mac_address,
            })
        }
        Err(err) => {
            let _ = sqlx::query("UPDATE peers SET status = 'offline' WHERE id = ?1")
                .bind(peer_id)
                .execute(&state.db_pool)
                .await;
            state.emit_event("peers-updated", peer_id);
            Err(format!(
                "{} ({}) перешёл в Offline (доступен локальный кэш): {}",
                device_name, os, err
            ))
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerTelemetrySnapshot {
    pub peer_id: i64,
    pub device_name: String,
    pub os: String,
    pub ip: String,
    pub port: u16,
    pub status: String,
    pub latency_ms: Option<u64>,
    pub has_mac_address: bool,
    pub stats: Option<HardwareStats>,
    pub checked_at: String,
}

#[tauri::command]
pub async fn get_peer_telemetry(
    state: State<'_, Arc<NetworkState>>,
    peer_id: Option<i64>,
) -> Result<Option<PeerTelemetrySnapshot>, String> {
    let row: Option<(i64, String, String, String, i64, String, String, Option<String>)> =
        if let Some(pid) = peer_id {
            sqlx::query_as(
                "SELECT id, device_name, os, last_ip, port, pairing_secret, status, mac_address FROM peers WHERE id = ?1 LIMIT 1",
            )
            .bind(pid)
            .fetch_optional(&state.db_pool)
            .await
            .map_err(|e| format!("Ошибка чтения пира: {}", e))?
        } else {
            sqlx::query_as(
                "SELECT id, device_name, os, last_ip, port, pairing_secret, status, mac_address FROM peers ORDER BY id ASC LIMIT 1",
            )
            .fetch_optional(&state.db_pool)
            .await
            .map_err(|e| format!("Ошибка чтения пира: {}", e))?
        };

    let Some((id, device_name, os, ip, port, secret, prev_status, mac_address)) = row else {
        return Ok(None);
    };

    let has_mac_address = mac_address
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    let client = Client::builder()
        .timeout(Duration::from_millis(1800))
        .build()
        .unwrap_or_else(|_| http_client());
    let url = format!("http://{}:{}/api/stats", ip, port);
    let started = Instant::now();

    let resp = client
        .get(&url)
        .header("x-jarvis-secret", &effective_secret)
        .send()
        .await;

    let checked_at = Utc::now().to_rfc3339();
    if let Ok(r) = resp {
        if r.status().is_success() {
            let latency_ms = Some(started.elapsed().as_millis().max(1) as u64);
            if let Ok(stats) = r.json::<HardwareStats>().await {
                if prev_status != "online" {
                    let _ = sqlx::query(
                        "UPDATE peers SET status = 'online', last_seen_at = ?1 WHERE id = ?2",
                    )
                    .bind(&checked_at)
                    .bind(id)
                    .execute(&state.db_pool)
                    .await;
                    state.emit_event("peers-updated", id);
                }
                return Ok(Some(PeerTelemetrySnapshot {
                    peer_id: id,
                    device_name,
                    os,
                    ip,
                    port: port as u16,
                    status: "online".to_string(),
                    latency_ms,
                    has_mac_address,
                    stats: Some(stats),
                    checked_at,
                }));
            }
        }
    }

    if prev_status == "online" {
        let _ = sqlx::query("UPDATE peers SET status = 'offline' WHERE id = ?1")
            .bind(id)
            .execute(&state.db_pool)
            .await;
        state.emit_event("peers-updated", id);
    }

    Ok(Some(PeerTelemetrySnapshot {
        peer_id: id,
        device_name,
        os,
        ip,
        port: port as u16,
        status: if has_mac_address {
            "sleep".to_string()
        } else {
            "offline".to_string()
        },
        latency_ms: None,
        has_mac_address,
        stats: None,
        checked_at,
    }))
}

#[tauri::command]
pub async fn fetch_peer_remote_tree(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
) -> Result<DeviceTreeResponse, String> {
    let (ip, port, secret): (String, i64, String) = sqlx::query_as(
        "SELECT last_ip, port, pairing_secret FROM peers WHERE id = ?1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Устройство не найдено".to_string())?;

    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    ping_and_sync_peer(&state, peer_id, &ip, port as u16, &effective_secret).await
}

#[tauri::command]
pub async fn notify_peers_tree_changed(
    state: State<'_, Arc<NetworkState>>,
) -> Result<(), String> {
    state.broadcast_ws("tree_changed");
    Ok(())
}

#[tauri::command]
pub async fn send_clipboard_to_peer(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
    custom_text: Option<String>,
) -> Result<usize, String> {
    let text = match custom_text {
        Some(t) if !t.is_empty() => t,
        _ => tokio::task::spawn_blocking(|| {
            let mut cb = arboard::Clipboard::new()
                .map_err(|e| format!("Не удалось открыть буфер обмена: {}", e))?;
            cb.get_text()
                .map_err(|e| format!("В буфере обмена нет текста: {}", e))
        })
        .await
        .map_err(|e| format!("Ошибка потока буфера обмена: {}", e))??,
    };

    if text.trim().is_empty() {
        return Err("Буфер обмена пуст".to_string());
    }

    let (ip, port, secret): (String, i64, String) = sqlx::query_as(
        "SELECT last_ip, port, pairing_secret FROM peers WHERE id = ?1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Целевой ПК не найден".to_string())?;

    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    let sender = get_device_info()
        .map(|d| d.hostname)
        .unwrap_or_else(|_| "JarvisHub".to_string());

    let url = format!("http://{}:{}/api/clipboard", ip, port);
    let resp = http_client()
        .post(&url)
        .header("x-jarvis-secret", &effective_secret)
        .json(&ClipboardRequest {
            text: text.clone(),
            sender_hostname: Some(sender),
        })
        .send()
        .await
        .map_err(|e| format!("Не удалось отправить буфер обмена: {}", e))?;

    if !resp.status().is_success() {
        return Err(format!("Удалённый ПК отклонил буфер ({})", resp.status()));
    }

    Ok(text.chars().count())
}

#[tauri::command]
pub async fn copy_to_clipboard(text: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        let mut cb = arboard::Clipboard::new()
            .map_err(|e| format!("Не удалось открыть буфер обмена: {}", e))?;
        cb.set_text(text)
            .map_err(|e| format!("Не удалось записать в буфер обмена: {}", e))
    })
    .await
    .map_err(|e| format!("Ошибка потока буфера обмена: {}", e))?
}

#[tauri::command]
pub async fn transfer_to_peer(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
    local_path: String,
    target_dir: String,
    target_node_id: Option<i64>,
) -> Result<TransferResultDto, String> {
    let source = PathBuf::from(local_path.trim());
    if !source.exists() {
        return Err(format!("Локальный путь не найден: {}", local_path));
    }

    let (ip, port, secret): (String, i64, String) = sqlx::query_as(
        "SELECT last_ip, port, pairing_secret FROM peers WHERE id = ?1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Устройство назначения не найдено".to_string())?;

    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    let root_name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("transfer")
        .to_string();

    let is_folder = source.is_dir();
    let mut files_to_send: Vec<(PathBuf, String, u64)> = Vec::new();

    if is_folder {
        for entry in WalkDir::new(&source).follow_links(false) {
            let entry = entry.map_err(|e| format!("Ошибка обхода папки: {}", e))?;
            if !entry.file_type().is_file() {
                continue;
            }
            let abs = entry.path().to_path_buf();
            let rel = abs
                .strip_prefix(&source)
                .map_err(|e| format!("Ошибка пути: {}", e))?;
            let rel_str = Path::new(&root_name)
                .join(rel)
                .to_string_lossy()
                .replace('\\', "/");
            let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
            files_to_send.push((abs, rel_str, size));
        }
        if files_to_send.is_empty() {
            return Err("Выбранная папка не содержит файлов для переноса".to_string());
        }
    } else {
        let size = std::fs::metadata(&source).map(|m| m.len()).unwrap_or(0);
        files_to_send.push((source.clone(), root_name.clone(), size));
    }

    let total_bytes: u64 = files_to_send.iter().map(|(_, _, sz)| *sz).sum();
    let files_total = files_to_send.len();
    let transfer_id = format!("tx-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    let started_at = Instant::now();
    let mut bytes_transferred: u64 = 0;

    let upload_url = format!("http://{}:{}/api/transfer/upload", ip, port);
    let client = http_client();

    for (idx, (abs_path, rel_path, file_size)) in files_to_send.iter().enumerate() {
        let (sha256, _) = compute_sha256_file(abs_path)?;
        let file = tokio::fs::File::open(abs_path)
            .await
            .map_err(|e| format!("Не удалось открыть '{}': {}", abs_path.display(), e))?;

        let stream = ReaderStream::new(file);
        let body = reqwest::Body::wrap_stream(stream);

        let mut req = client
            .post(&upload_url)
            .header("x-jarvis-secret", &effective_secret)
            .header("x-jarvis-relative-path", encode_header_value(rel_path))
            .header("x-jarvis-target-dir", encode_header_value(&target_dir))
            .header("x-jarvis-sha256", &sha256)
            .header("x-jarvis-size", file_size.to_string());

        let is_last = idx + 1 == files_total;
        if is_last {
            if let Some(node_id) = target_node_id {
                req = req.header("x-jarvis-node-id", node_id.to_string());
                if is_folder {
                    req = req
                        .header("x-jarvis-attach-rel", encode_header_value(&root_name))
                        .header("x-jarvis-attach-type", "folder");
                }
            }
        }

        let resp = req
            .body(body)
            .send()
            .await
            .map_err(|e| format!("Ошибка передачи '{}': {}", rel_path, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_text = resp.text().await.unwrap_or_default();
            state.emit_event(
                "transfer-progress",
                TransferProgressEvent {
                    transfer_id: transfer_id.clone(),
                    direction: "upload".to_string(),
                    item_name: root_name.clone(),
                    current_file: rel_path.clone(),
                    files_done: idx,
                    files_total,
                    bytes_transferred,
                    total_bytes,
                    speed_mbps: 0.0,
                    percent: compute_percent(bytes_transferred, total_bytes),
                    status: "error".to_string(),
                    message: Some(format!("HTTP {}: {}", status, err_text)),
                },
            );
            return Err(format!("Удалённый ПК вернул ошибку {}: {}", status, err_text));
        }

        let _ack: UploadAckResponse = resp
            .json()
            .await
            .map_err(|e| format!("Ошибка подтверждения приёма: {}", e))?;

        bytes_transferred += *file_size;
        let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
        let speed_mbps = (bytes_transferred as f64 / (1024.0 * 1024.0)) / elapsed;

        state.emit_event(
            "transfer-progress",
            TransferProgressEvent {
                transfer_id: transfer_id.clone(),
                direction: "upload".to_string(),
                item_name: root_name.clone(),
                current_file: rel_path.clone(),
                files_done: idx + 1,
                files_total,
                bytes_transferred,
                total_bytes,
                speed_mbps,
                percent: if is_last {
                    100.0
                } else {
                    compute_percent(bytes_transferred, total_bytes)
                },
                status: if is_last { "completed" } else { "in_progress" }.to_string(),
                message: None,
            },
        );
    }

    let _ = ping_and_sync_peer(&state, peer_id, &ip, port as u16, &effective_secret).await;

    Ok(TransferResultDto {
        files_transferred: files_total,
        total_bytes,
        target_dir,
    })
}

/// Drops one or more local files/folders directly into a peer's `~/Downloads/JarvisDrop` folder over LAN/Tailscale.
#[tauri::command]
pub async fn drop_paths_to_peer(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
    paths: Vec<String>,
) -> Result<TransferResultDto, String> {
    if paths.is_empty() {
        return Err("Выберите хотя бы один файл или папку для отправки.".to_string());
    }

    let (ip, port, secret): (String, i64, String) = sqlx::query_as(
        "SELECT last_ip, port, pairing_secret FROM peers WHERE id = ?1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Устройство назначения не найдено".to_string())?;

    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    let sender_hostname = get_device_info()
        .map(|d| d.hostname)
        .unwrap_or_else(|_| "JarvisHub".to_string());

    let mut files_to_send: Vec<(PathBuf, String, u64)> = Vec::new();
    for raw_path in &paths {
        let source = PathBuf::from(raw_path.trim());
        if !source.exists() {
            return Err(format!("Путь не найден: {}", raw_path));
        }
        let root_name = source
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("drop")
            .to_string();
        if source.is_dir() {
            for entry in WalkDir::new(&source).follow_links(false) {
                let entry = entry.map_err(|e| format!("Ошибка обхода папки: {}", e))?;
                if !entry.file_type().is_file() {
                    continue;
                }
                let abs = entry.path().to_path_buf();
                let rel = abs
                    .strip_prefix(&source)
                    .map_err(|e| format!("Ошибка пути: {}", e))?;
                let rel_str = Path::new(&root_name)
                    .join(rel)
                    .to_string_lossy()
                    .replace('\\', "/");
                let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                files_to_send.push((abs, rel_str, size));
            }
        } else {
            let size = std::fs::metadata(&source).map(|m| m.len()).unwrap_or(0);
            files_to_send.push((source, root_name, size));
        }
    }

    if files_to_send.is_empty() {
        return Err("В выбранных объектах нет файлов для передачи.".to_string());
    }

    let total_bytes: u64 = files_to_send.iter().map(|(_, _, sz)| *sz).sum();
    let files_total = files_to_send.len();
    let transfer_id = format!("drop-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    let started_at = Instant::now();
    let mut bytes_transferred: u64 = 0;

    let drop_url = format!("http://{}:{}/api/drop/upload", ip, port);
    let client = http_client();

    for (idx, (abs_path, rel_path, file_size)) in files_to_send.iter().enumerate() {
        let (sha256, _) = compute_sha256_file(abs_path)?;
        let file = tokio::fs::File::open(abs_path)
            .await
            .map_err(|e| format!("Не удалось открыть '{}': {}", abs_path.display(), e))?;
        let stream = ReaderStream::new(file);
        let body = reqwest::Body::wrap_stream(stream);

        let resp = client
            .post(&drop_url)
            .header("x-jarvis-secret", &effective_secret)
            .header("x-jarvis-drop", "1")
            .header("x-jarvis-sender", encode_header_value(&sender_hostname))
            .header("x-jarvis-relative-path", encode_header_value(rel_path))
            .header("x-jarvis-sha256", &sha256)
            .header("x-jarvis-size", file_size.to_string())
            .body(body)
            .send()
            .await
            .map_err(|e| format!("Ошибка P2P File Drop '{}': {}", rel_path, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_text = resp.text().await.unwrap_or_default();
            return Err(format!("Удалённый ПК вернул HTTP {}: {}", status, err_text));
        }

        let _ack: UploadAckResponse = resp
            .json()
            .await
            .map_err(|e| format!("Ошибка подтверждения приёма: {}", e))?;

        bytes_transferred += *file_size;
        let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
        let speed_mbps = (bytes_transferred as f64 / (1024.0 * 1024.0)) / elapsed;
        let is_last = idx + 1 == files_total;

        state.emit_event(
            "transfer-progress",
            TransferProgressEvent {
                transfer_id: transfer_id.clone(),
                direction: "upload".to_string(),
                item_name: rel_path.clone(),
                current_file: rel_path.clone(),
                files_done: idx + 1,
                files_total,
                bytes_transferred,
                total_bytes,
                speed_mbps,
                percent: if is_last {
                    100.0
                } else {
                    compute_percent(bytes_transferred, total_bytes)
                },
                status: if is_last { "completed" } else { "in_progress" }.to_string(),
                message: None,
            },
        );
    }

    Ok(TransferResultDto {
        files_transferred: files_total,
        total_bytes,
        target_dir: "~/Downloads/JarvisDrop".to_string(),
    })
}

#[tauri::command]
pub async fn pull_from_peer(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
    remote_path: String,
    item_type: String,
    local_target_dir: String,
    local_node_id: Option<i64>,
) -> Result<TransferResultDto, String> {
    let (ip, port, secret): (String, i64, String) = sqlx::query_as(
        "SELECT last_ip, port, pairing_secret FROM peers WHERE id = ?1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Удалённый ПК не найден".to_string())?;

    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    let dest_root = if local_target_dir.trim().is_empty() {
        default_transfer_dir()
    } else {
        PathBuf::from(local_target_dir.trim())
    };
    tokio::fs::create_dir_all(&dest_root)
        .await
        .map_err(|e| format!("Не удалось создать папку назначения: {}", e))?;

    let client = http_client();
    let pull_url = format!("http://{}:{}/api/transfer/pull", ip, port);
    let transfer_id = format!("tx-{}", Utc::now().timestamp_nanos_opt().unwrap_or(0));
    let started_at = Instant::now();

    if item_type == "folder" {
        let manifest_resp = client
            .post(&pull_url)
            .header("x-jarvis-secret", &effective_secret)
            .json(&PullRequest {
                remote_path: remote_path.clone(),
                mode: Some("manifest".to_string()),
            })
            .send()
            .await
            .map_err(|e| format!("Ошибка запроса списка файлов папки: {}", e))?;

        if !manifest_resp.status().is_success() {
            return Err(format!("Ошибка удалённого ПК: {}", manifest_resp.status()));
        }

        let manifest: FolderManifestResponse = manifest_resp
            .json()
            .await
            .map_err(|e| format!("Ошибка разбора манифеста папки: {}", e))?;

        if manifest.files.is_empty() {
            return Err("Удалённая папка не содержит файлов".to_string());
        }

        let total_bytes = manifest.total_bytes;
        let files_total = manifest.files.len();
        let mut bytes_transferred = 0u64;

        for (idx, entry) in manifest.files.iter().enumerate() {
            let clean_rel = sanitize_relative_path(&entry.relative_path)?;
            let inner_rel = clean_rel
                .strip_prefix(&manifest.root_name)
                .unwrap_or(&clean_rel);
            let file_remote = format!(
                "{}/{}",
                remote_path.trim_end_matches(['/', '\\']),
                inner_rel.to_string_lossy().replace('\\', "/")
            );
            let local_dest = dest_root.join(&clean_rel);

            download_single_file(
                &client,
                &pull_url,
                &effective_secret,
                &file_remote,
                &local_dest,
                Some(&entry.sha256),
            )
            .await?;

            bytes_transferred += entry.size_bytes;
            let is_last = idx + 1 == files_total;
            let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
            let speed_mbps = (bytes_transferred as f64 / (1024.0 * 1024.0)) / elapsed;

            state.emit_event(
                "transfer-progress",
                TransferProgressEvent {
                    transfer_id: transfer_id.clone(),
                    direction: "download".to_string(),
                    item_name: manifest.root_name.clone(),
                    current_file: entry.relative_path.clone(),
                    files_done: idx + 1,
                    files_total,
                    bytes_transferred,
                    total_bytes,
                    speed_mbps,
                    percent: if is_last {
                        100.0
                    } else {
                        compute_percent(bytes_transferred, total_bytes)
                    },
                    status: if is_last { "completed" } else { "in_progress" }.to_string(),
                    message: None,
                },
            );
        }

        let folder_dest = dest_root.join(&manifest.root_name);
        if let Some(node_id) = local_node_id {
            attach_local_item(&state, node_id, &manifest.root_name, &folder_dest, "folder").await;
        }

        return Ok(TransferResultDto {
            files_transferred: files_total,
            total_bytes,
            target_dir: dest_root.to_string_lossy().to_string(),
        });
    }

    let file_name = remote_path
        .replace('\\', "/")
        .split('/')
        .last()
        .filter(|s| !s.is_empty())
        .unwrap_or("downloaded_file")
        .to_string();
    let local_dest = dest_root.join(&file_name);

    let (actual_name, size_bytes) = download_single_file(
        &client,
        &pull_url,
        &effective_secret,
        &remote_path,
        &local_dest,
        None,
    )
    .await?;

    let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
    let speed_mbps = (size_bytes as f64 / (1024.0 * 1024.0)) / elapsed;

    state.emit_event(
        "transfer-progress",
        TransferProgressEvent {
            transfer_id,
            direction: "download".to_string(),
            item_name: actual_name.clone(),
            current_file: actual_name.clone(),
            files_done: 1,
            files_total: 1,
            bytes_transferred: size_bytes,
            total_bytes: size_bytes,
            speed_mbps,
            percent: 100.0,
            status: "completed".to_string(),
            message: None,
        },
    );

    if let Some(node_id) = local_node_id {
        attach_local_item(&state, node_id, &actual_name, &local_dest, "file").await;
    }

    Ok(TransferResultDto {
        files_transferred: 1,
        total_bytes: size_bytes,
        target_dir: dest_root.to_string_lossy().to_string(),
    })
}

async fn download_single_file(
    client: &Client,
    pull_url: &str,
    secret: &str,
    remote_path: &str,
    local_dest: &Path,
    expected_sha: Option<&str>,
) -> Result<(String, u64), String> {
    let resp = client
        .post(pull_url)
        .header("x-jarvis-secret", secret)
        .json(&PullRequest {
            remote_path: remote_path.to_string(),
            mode: Some("file".to_string()),
        })
        .send()
        .await
        .map_err(|e| format!("Ошибка скачивания '{}': {}", remote_path, e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Удалённый ПК вернул {}: {}", status, text));
    }

    let header_sha = resp
        .headers()
        .get("x-jarvis-sha256")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string())
        .or_else(|| expected_sha.map(|s| s.to_string()));

    let header_name = resp
        .headers()
        .get("x-jarvis-name")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| decode_header_value(s).ok())
        .unwrap_or_else(|| {
            local_dest
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("file")
                .to_string()
        });

    if let Some(parent) = local_dest.parent() {
        tokio::fs::create_dir_all(parent)
            .await
            .map_err(|e| format!("Не удалось создать папку '{}': {}", parent.display(), e))?;
    }

    let part_path = local_dest.with_extension("jarvispart");
    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Ошибка создания файла '{}': {}", part_path.display(), e))?;

    let mut hasher = Sha256::new();
    let mut total_bytes = 0u64;
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Ошибка потока скачивания: {}", e))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Ошибка записи скачанного файла: {}", e))?;
        hasher.update(&chunk);
        total_bytes += chunk.len() as u64;
    }

    file.flush()
        .await
        .map_err(|e| format!("Ошибка сброса файла: {}", e))?;
    drop(file);

    let actual_sha = hex::encode(hasher.finalize());
    if let Some(ref exp) = header_sha {
        if !verify_sha256(exp, &actual_sha) {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err("SHA-256 скачанного файла не совпал с источником".to_string());
        }
    }

    tokio::fs::rename(&part_path, local_dest)
        .await
        .map_err(|e| format!("Ошибка сохранения файла: {}", e))?;

    Ok((header_name, total_bytes))
}

async fn attach_local_item(
    state: &NetworkState,
    node_id: i64,
    name: &str,
    path: &Path,
    item_type: &str,
) -> Option<i64> {
    let path_str = path.to_string_lossy().to_string();
    let exists: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM items WHERE node_id = ?1 AND physical_path = ?2 LIMIT 1",
    )
    .bind(node_id)
    .bind(&path_str)
    .fetch_optional(&state.db_pool)
    .await
    .ok()
    .flatten();

    if let Some((id,)) = exists {
        return Some(id);
    }

    let hostname = get_device_info()
        .map(|d| d.hostname)
        .unwrap_or_else(|_| "Local-Device".to_string());

    let inserted_id = sqlx::query(
        "INSERT INTO items (node_id, name, physical_path, item_type, device_name, tags, notes, is_pinned) VALUES (?1, ?2, ?3, ?4, ?5, '[\"transfer\"]', 'Скачано с удалённого ПК', 0)",
    )
    .bind(node_id)
    .bind(name)
    .bind(&path_str)
    .bind(item_type)
    .bind(&hostname)
    .execute(&state.db_pool)
    .await
    .ok()
    .map(|r| r.last_insert_rowid());

    state.emit_event("local-items-updated", path_str);
    inserted_id
}

async fn resolve_peer_connection(
    state: &NetworkState,
    peer_id: i64,
) -> Result<(String, u16, String, String), String> {
    let row: (String, String, i64, String) = sqlx::query_as(
        "SELECT device_name, last_ip, port, pairing_secret FROM peers WHERE id = ?1 LIMIT 1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Устройство не найдено".to_string())?;

    let (device_name, ip, port, secret) = row;
    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };
    Ok((device_name, port as u16, ip, effective_secret))
}

#[tauri::command]
pub async fn remote_fs_roots(
    state: State<'_, Arc<NetworkState>>,
    peer_id: Option<i64>,
) -> Result<Vec<RemoteRootDto>, String> {
    if let Some(pid) = peer_id {
        let (device_name, port, ip, secret) = resolve_peer_connection(&state, pid).await?;
        let url = format!("http://{}:{}/api/p2p/fs/roots", ip, port);
        let resp = http_client()
            .post(&url)
            .header("x-jarvis-secret", &secret)
            .send()
            .await
            .map_err(|e| format!("Устройство {} недоступно: {}", device_name, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Ошибка {} ({}): {}", device_name, status, err_txt));
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Некорректный ответ roots: {}", e))?;
        let roots: Vec<RemoteRootDto> = serde_json::from_value(body["roots"].clone())
            .map_err(|e| format!("Ошибка разбора списка корней: {}", e))?;
        return Ok(roots);
    }

    let raw_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let canon = canonicalize_roots(&raw_roots);
    Ok(build_roots_response(&canon))
}

#[tauri::command]
pub async fn remote_fs_list(
    state: State<'_, Arc<NetworkState>>,
    peer_id: Option<i64>,
    path: String,
) -> Result<RemoteFsListResponse, String> {
    if let Some(pid) = peer_id {
        let (device_name, port, ip, secret) = resolve_peer_connection(&state, pid).await?;
        let url = format!("http://{}:{}/api/p2p/fs/list", ip, port);
        let resp = http_client()
            .post(&url)
            .header("x-jarvis-secret", &secret)
            .json(&serde_json::json!({ "path": path }))
            .send()
            .await
            .map_err(|e| format!("Устройство {} недоступно: {}", device_name, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Ошибка {} ({}): {}", device_name, status, err_txt));
        }

        return resp
            .json::<RemoteFsListResponse>()
            .await
            .map_err(|e| format!("Ошибка разбора списка папки: {}", e));
    }

    let raw_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let canon = canonicalize_roots(&raw_roots);
    list_dir_within_roots(&path, &canon)
}

#[tauri::command]
pub async fn remote_fs_search(
    state: State<'_, Arc<NetworkState>>,
    peer_id: Option<i64>,
    query: String,
    root_path: Option<String>,
    limit: Option<usize>,
) -> Result<RemoteFsSearchResponse, String> {
    if let Some(pid) = peer_id {
        let (device_name, port, ip, secret) = resolve_peer_connection(&state, pid).await?;
        let url = format!("http://{}:{}/api/p2p/fs/search", ip, port);
        let resp = http_client()
            .post(&url)
            .header("x-jarvis-secret", &secret)
            .json(&serde_json::json!({
                "query": query,
                "rootPath": root_path,
                "limit": limit,
            }))
            .send()
            .await
            .map_err(|e| format!("Устройство {} недоступно: {}", device_name, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Ошибка поиска на {} ({}): {}", device_name, status, err_txt));
        }

        return resp
            .json::<RemoteFsSearchResponse>()
            .await
            .map_err(|e| format!("Ошибка разбора результатов поиска: {}", e));
    }

    let raw_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let canon = canonicalize_roots(&raw_roots);
    search_within_roots(&query, root_path.as_deref(), &canon, limit)
}

#[tauri::command]
pub async fn remote_fs_pull(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
    remote_path: String,
    local_dest_dir: Option<String>,
    attach_to_node_id: Option<i64>,
) -> Result<RemoteFsPullResult, String> {
    let (_device_name, port, ip, secret) = resolve_peer_connection(&state, peer_id).await?;
    let pull_url = format!("http://{}:{}/api/p2p/fs/pull", ip, port);

    let dest_root = match local_dest_dir.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(dir) => expand_user_path(dir)?,
        None => {
            let saved: Option<(String,)> = sqlx::query_as(
                "SELECT value FROM app_settings WHERE key = 'default_transfer_dir' LIMIT 1",
            )
            .fetch_optional(&state.db_pool)
            .await
            .ok()
            .flatten();

            saved
                .map(|(v,)| v)
                .filter(|v| !v.trim().is_empty())
                .map(|raw| expand_user_path(&raw).unwrap_or_else(|_| PathBuf::from(raw)))
                .unwrap_or_else(default_transfer_dir)
        }
    };

    tokio::fs::create_dir_all(&dest_root)
        .await
        .map_err(|e| format!("Не удалось создать папку назначения '{}': {}", dest_root.display(), e))?;

    let started_at = Instant::now();
    let transfer_id = format!("rfs-{}", Utc::now().timestamp_millis());
    let fallback_name = remote_path
        .replace('\\', "/")
        .split('/')
        .last()
        .filter(|s| !s.is_empty())
        .unwrap_or("downloaded_file")
        .to_string();

    let resp = http_client()
        .post(&pull_url)
        .header("x-jarvis-secret", &secret)
        .json(&serde_json::json!({ "path": remote_path }))
        .send()
        .await
        .map_err(|e| format!("Ошибка скачивания '{}': {}", remote_path, e))?;

    if !resp.status().is_success() {
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        return Err(format!("Удалённый ПК вернул {}: {}", status, text));
    }

    let header_sha = resp
        .headers()
        .get("x-jarvis-sha256")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());
    let header_size = resp
        .headers()
        .get("x-jarvis-size")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0);
    let actual_name = resp
        .headers()
        .get("x-jarvis-name")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| decode_header_value(s).ok())
        .unwrap_or(fallback_name);

    let safe_name = sanitize_relative_path(&actual_name)
        .ok()
        .and_then(|p| p.file_name().map(|n| PathBuf::from(n)))
        .unwrap_or_else(|| PathBuf::from("downloaded_file"));
    let final_dest = pick_unique_dest(&dest_root, &safe_name);
    let part_path = final_dest.with_extension(format!("jarvispart.{}", Utc::now().timestamp_millis()));

    let mut file = tokio::fs::File::create(&part_path)
        .await
        .map_err(|e| format!("Ошибка создания файла '{}': {}", part_path.display(), e))?;

    let mut hasher = Sha256::new();
    let mut downloaded_bytes = 0u64;
    let mut stream = resp.bytes_stream();
    let mut last_emit = Instant::now();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| format!("Ошибка потока скачивания: {}", e))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Ошибка записи файла: {}", e))?;
        hasher.update(&chunk);
        downloaded_bytes += chunk.len() as u64;

        if last_emit.elapsed().as_millis() >= 180 {
            let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
            let speed_mbps = (downloaded_bytes as f64 / (1024.0 * 1024.0)) / elapsed;
            state.emit_event(
                "transfer-progress",
                TransferProgressEvent {
                    transfer_id: transfer_id.clone(),
                    direction: "download".to_string(),
                    item_name: actual_name.clone(),
                    current_file: actual_name.clone(),
                    files_done: 0,
                    files_total: 1,
                    bytes_transferred: downloaded_bytes,
                    total_bytes: header_size.max(downloaded_bytes),
                    speed_mbps,
                    percent: compute_percent(downloaded_bytes, header_size),
                    status: "in_progress".to_string(),
                    message: None,
                },
            );
            last_emit = Instant::now();
        }
    }

    file.flush()
        .await
        .map_err(|e| format!("Ошибка сброса файла: {}", e))?;
    drop(file);

    let actual_sha = hex::encode(hasher.finalize());
    if let Some(ref exp) = header_sha {
        if !verify_sha256(exp, &actual_sha) {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err("SHA-256 скачанного файла не совпал с источником".to_string());
        }
    }

    tokio::fs::rename(&part_path, &final_dest)
        .await
        .map_err(|e| format!("Ошибка сохранения файла: {}", e))?;

    let elapsed = started_at.elapsed().as_secs_f64().max(0.001);
    let speed_mbps = (downloaded_bytes as f64 / (1024.0 * 1024.0)) / elapsed;

    state.emit_event(
        "transfer-progress",
        TransferProgressEvent {
            transfer_id,
            direction: "download".to_string(),
            item_name: actual_name.clone(),
            current_file: actual_name.clone(),
            files_done: 1,
            files_total: 1,
            bytes_transferred: downloaded_bytes,
            total_bytes: downloaded_bytes,
            speed_mbps,
            percent: 100.0,
            status: "completed".to_string(),
            message: None,
        },
    );

    let attached_item_id = if let Some(nid) = attach_to_node_id {
        let id = attach_local_item(&state, nid, &actual_name, &final_dest, "file").await;
        if id.is_some() {
            state.broadcast_ws("tree_changed");
        }
        id
    } else {
        None
    };

    Ok(RemoteFsPullResult {
        saved_path: final_dest.to_string_lossy().to_string(),
        file_name: actual_name,
        size_bytes: downloaded_bytes,
        sha256: actual_sha,
        attached_item_id,
    })
}

fn compute_percent(done: u64, total: u64) -> f64 {
    if total == 0 {
        100.0
    } else {
        ((done as f64 / total as f64) * 100.0).min(100.0)
    }
}

#[tauri::command]
pub async fn update_peer_mac(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
    mac_address: String,
) -> Result<(), String> {
    let trimmed = mac_address.trim();
    let stored = if trimmed.is_empty() {
        None
    } else {
        parse_mac_address(trimmed)?;
        Some(trimmed.to_uppercase())
    };

    sqlx::query("UPDATE peers SET mac_address = ?1 WHERE id = ?2")
        .bind(&stored)
        .bind(peer_id)
        .execute(&state.db_pool)
        .await
        .map_err(|e| format!("Не удалось обновить MAC-адрес: {}", e))?;

    state.emit_event("peers-updated", peer_id);
    Ok(())
}

#[tauri::command]
pub async fn wake_peer(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
) -> Result<String, String> {
    let row: (String, String, Option<String>) = sqlx::query_as(
        "SELECT device_name, last_ip, mac_address FROM peers WHERE id = ?1 LIMIT 1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Устройство не найдено в базе".to_string())?;

    let (device_name, last_ip, mac_opt) = row;
    let mac = mac_opt
        .filter(|m| !m.trim().is_empty())
        .ok_or_else(|| format!("У устройства {} не задан MAC-адрес", device_name))?;

    send_magic_packet(&mac, Some(&last_ip))?;
    Ok(format!("Magic Packet отправлен на {} ({})", device_name, mac))
}

#[tauri::command]
pub async fn control_local_session(
    action: String,
    duration_minutes: Option<u64>,
    kids_username: Option<String>,
) -> Result<SessionControlResult, String> {
    execute_session_control(SessionControlRequest {
        action,
        duration_minutes,
        kids_username,
    })
    .await
}

#[tauri::command]
pub async fn control_peer_session(
    state: State<'_, Arc<NetworkState>>,
    peer_id: i64,
    action: String,
    duration_minutes: Option<u64>,
    kids_username: Option<String>,
) -> Result<SessionControlResult, String> {
    let (ip, port, secret): (String, i64, String) = sqlx::query_as(
        "SELECT last_ip, port, pairing_secret FROM peers WHERE id = ?1 LIMIT 1",
    )
    .bind(peer_id)
    .fetch_one(&state.db_pool)
    .await
    .map_err(|_| "Устройство не найдено".to_string())?;

    let effective_secret = if secret.trim().is_empty() {
        state.get_pairing_secret().await
    } else {
        secret
    };

    let url = format!("http://{}:{}/api/session/control", ip, port);
    let resp = http_client()
        .post(&url)
        .header("x-jarvis-secret", &effective_secret)
        .json(&SessionControlRequest {
            action,
            duration_minutes,
            kids_username,
        })
        .send()
        .await
        .map_err(|e| format!("Ошибка связи с удалённым ПК: {}", e))?;

    if !resp.status().is_success() {
        let err_txt = resp.text().await.unwrap_or_default();
        return Err(format!("Удалённый ПК отклонил команду: {}", err_txt));
    }

    resp.json::<SessionControlResult>()
        .await
        .map_err(|e| format!("Некорректный ответ сессии: {}", e))
}

#[tauri::command]
pub async fn list_access_profiles(
    state: State<'_, Arc<NetworkState>>,
) -> Result<Vec<AccessProfileDto>, String> {
    let rows: Vec<(
        i64,
        String,
        String,
        String,
        String,
        Option<String>,
        i64,
        String,
        Option<String>,
    )> = sqlx::query_as(
        "SELECT id, name, role, token, allowed_node_ids_json, target_dir, is_active, created_at, last_used_at FROM access_profiles ORDER BY id ASC",
    )
    .fetch_all(&state.db_pool)
    .await
    .map_err(|e| format!("Ошибка чтения профилей доступа: {}", e))?;

    Ok(rows
        .into_iter()
        .map(
            |(
                id,
                name,
                role,
                token,
                allowed_node_ids_json,
                target_dir,
                is_active,
                created_at,
                last_used_at,
            )| AccessProfileDto {
                id,
                name,
                role,
                token,
                allowed_node_ids_json,
                target_dir,
                is_active: is_active != 0,
                created_at,
                last_used_at,
            },
        )
        .collect())
}

#[tauri::command]
pub async fn create_access_profile(
    state: State<'_, Arc<NetworkState>>,
    name: String,
    role: String,
    allowed_node_ids: Vec<i64>,
    target_dir: Option<String>,
) -> Result<AccessProfileDto, String> {
    let clean_name = name.trim().to_string();
    if clean_name.is_empty() {
        return Err("Введите название профиля".to_string());
    }
    let normalized_role = match role.trim().to_lowercase().as_str() {
        "admin" => "admin",
        "guest" => "guest",
        "backup" => "backup",
        other => return Err(format!("Некорректная роль '{}'", other)),
    };

    let clean_target_dir = if normalized_role == "backup" {
        target_dir
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|raw| {
                expand_user_path(raw)
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_else(|_| raw.to_string())
            })
    } else {
        None
    };

    let token = generate_mobile_token();
    let allowed_json = if normalized_role == "admin" {
        "\"*\"".to_string()
    } else {
        serde_json::to_string(&allowed_node_ids).unwrap_or_else(|_| "[]".to_string())
    };
    let now = Utc::now().to_rfc3339();

    let res = sqlx::query(
        "INSERT INTO access_profiles (name, role, token, allowed_node_ids_json, target_dir, is_active, created_at) VALUES (?1, ?2, ?3, ?4, ?5, 1, ?6)",
    )
    .bind(&clean_name)
    .bind(normalized_role)
    .bind(&token)
    .bind(&allowed_json)
    .bind(&clean_target_dir)
    .bind(&now)
    .execute(&state.db_pool)
    .await
    .map_err(|e| format!("Ошибка создания профиля доступа: {}", e))?;

    Ok(AccessProfileDto {
        id: res.last_insert_rowid(),
        name: clean_name,
        role: normalized_role.to_string(),
        token,
        allowed_node_ids_json: allowed_json,
        target_dir: clean_target_dir,
        is_active: true,
        created_at: now,
        last_used_at: None,
    })
}

#[tauri::command]
pub async fn toggle_access_profile(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
    is_active: bool,
) -> Result<(), String> {
    sqlx::query("UPDATE access_profiles SET is_active = ?1 WHERE id = ?2")
        .bind(if is_active { 1 } else { 0 })
        .bind(id)
        .execute(&state.db_pool)
        .await
        .map_err(|e| format!("Ошибка обновления статуса профиля: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn delete_access_profile(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
) -> Result<(), String> {
    sqlx::query("DELETE FROM access_profiles WHERE id = ?1")
        .bind(id)
        .execute(&state.db_pool)
        .await
        .map_err(|e| format!("Ошибка удаления профиля: {}", e))?;
    Ok(())
}

#[tauri::command]
pub async fn get_local_node_capabilities(
    state: State<'_, Arc<NetworkState>>,
) -> Result<super::distributed::NodeCapabilitiesDto, String> {
    Ok(super::distributed::load_local_capabilities(&state.db_pool).await)
}

#[tauri::command]
pub async fn set_local_node_capabilities(
    state: State<'_, Arc<NetworkState>>,
    input: super::distributed::UpdateNodeCapabilitiesInput,
) -> Result<super::distributed::NodeCapabilitiesDto, String> {
    super::distributed::save_local_capabilities(&state.db_pool, input).await
}

#[tauri::command]
pub async fn get_peer_capabilities(
    state: State<'_, Arc<NetworkState>>,
    peer_id: Option<i64>,
) -> Result<super::distributed::NodeCapabilitiesDto, String> {
    if let Some(pid) = peer_id {
        let (device_name, port, ip, secret) = resolve_peer_connection(&state, pid).await?;
        let url = format!("http://{}:{}/api/p2p/capabilities", ip, port);
        let resp = http_client()
            .get(&url)
            .header("x-jarvis-secret", &secret)
            .send()
            .await
            .map_err(|e| format!("Устройство {} недоступно: {}", device_name, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Ошибка {} ({}): {}", device_name, status, err_txt));
        }

        return resp
            .json::<super::distributed::NodeCapabilitiesDto>()
            .await
            .map_err(|e| format!("Некорректный ответ capabilities: {}", e));
    }

    Ok(super::distributed::load_local_capabilities(&state.db_pool).await)
}

#[tauri::command]
pub async fn run_distributed_task(
    state: State<'_, Arc<NetworkState>>,
    target_node: String,
    request: super::distributed::DistributedTaskRequest,
) -> Result<super::distributed::DistributedTaskResult, String> {
    let secret = state.get_pairing_secret().await;
    crate::commands::jobs::dispatch_distributed_task(
        &state.db_pool,
        &secret,
        &target_node,
        request,
    )
    .await
}

fn guess_mime_from_ext(path: &Path) -> String {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "mp3" => "audio/mpeg",
        "m4a" | "aac" => "audio/mp4",
        "wav" => "audio/wav",
        "pdf" => "application/pdf",
        "txt" | "md" | "log" | "csv" | "rs" | "ts" | "tsx" | "js" | "py" | "json" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
    .to_string()
}

/// Regenerates the 6-digit pairing PIN used for quick mobile PWA authentication over LAN.
#[tauri::command]
pub async fn regenerate_mobile_pin(state: State<'_, Arc<NetworkState>>) -> Result<String, String> {
    let pin = super::generate_mobile_pin();
    sqlx::query(
        "INSERT INTO app_settings (key, value) VALUES ('mobile_pairing_pin', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(&pin)
    .execute(&state.db_pool)
    .await
    .map_err(|e| format!("Не удалось обновить PIN: {}", e))?;
    state.set_mobile_pin(pin.clone()).await;
    Ok(pin)
}

/// Queues one or more local files for instant download/preview in connected Mobile PWA clients.
#[tauri::command]
pub async fn push_file_to_mobile(
    state: State<'_, Arc<NetworkState>>,
    paths: Vec<String>,
) -> Result<Vec<MobileDropItemDto>, String> {
    if paths.is_empty() {
        return Err("Выберите хотя бы один файл для отправки на телефон.".to_string());
    }

    let sender_hostname = get_device_info()
        .map(|d| d.hostname)
        .unwrap_or_else(|_| "JarvisHub".to_string());

    let mut pushed = Vec::new();
    for raw in &paths {
        let p = PathBuf::from(raw.trim());
        if !p.exists() || !p.is_file() {
            return Err(format!("Файл не найден: {}", raw));
        }
        let size_bytes = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
        let name = p
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("file")
            .to_string();
        let item = MobileDropItemDto {
            id: format!(
                "mdrop-{}-{}",
                Utc::now().timestamp_millis(),
                rand::random::<u32>()
            ),
            name,
            physical_path: p.to_string_lossy().to_string(),
            size_bytes,
            mime_type: guess_mime_from_ext(&p),
            sender_hostname: sender_hostname.clone(),
            created_at: Utc::now().to_rfc3339(),
        };
        state.push_mobile_drop(item.clone()).await;
        state.broadcast_ws(
            &serde_json::json!({
                "type": "mobile_drop_pushed",
                "drop": item,
            })
            .to_string(),
        );
        pushed.push(item);
    }

    Ok(pushed)
}

#[tauri::command]
pub async fn list_mobile_drops_cmd(
    state: State<'_, Arc<NetworkState>>,
) -> Result<Vec<MobileDropItemDto>, String> {
    Ok(state.list_mobile_drops().await)
}

#[tauri::command]
pub async fn browser_companion_status(
    state: State<'_, Arc<NetworkState>>,
) -> Result<Vec<super::ExtensionClientInfo>, String> {
    Ok(state.list_extension_clients().await)
}

#[tauri::command]
pub async fn browser_companion_command(
    state: State<'_, Arc<NetworkState>>,
    command: String,
    args: Option<serde_json::Value>,
    target_browser: Option<String>,
) -> Result<serde_json::Value, String> {
    state
        .request_extension_command(
            command.trim(),
            args.unwrap_or_else(|| serde_json::json!({})),
            target_browser.as_deref(),
        )
        .await
}
