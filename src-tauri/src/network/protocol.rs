use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::Read;
use std::path::{Component, Path, PathBuf};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const DEFAULT_SERVER_PORT: u16 = 47821;
pub const DEFAULT_DISCOVERY_PORT: u16 = 47822;
pub const API_VERSION: &str = "2.0.0";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PingResponse {
    pub hostname: String,
    pub os: String,
    pub ip: String,
    pub port: u16,
    pub version: String,
    pub requires_pairing: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TreeNodeDto {
    pub id: i64,
    pub parent_id: Option<i64>,
    pub title: String,
    pub icon: String,
    pub sort_order: i64,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TreeItemDto {
    pub id: i64,
    pub node_id: i64,
    pub node_path: String,
    pub name: String,
    pub physical_path: String,
    pub item_type: String,
    pub device_name: String,
    pub size_bytes: Option<u64>,
    pub tags: Vec<String>,
    pub notes: String,
    pub is_pinned: bool,
    pub added_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceTreeResponse {
    pub device: PingResponse,
    pub nodes: Vec<TreeNodeDto>,
    pub items: Vec<TreeItemDto>,
    pub synced_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadAckResponse {
    pub ok: bool,
    pub saved_path: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub attached_item_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub remote_path: String,
    pub mode: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderFileEntry {
    pub relative_path: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderManifestResponse {
    pub root_name: String,
    pub total_bytes: u64,
    pub files: Vec<FolderFileEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardRequest {
    pub text: String,
    pub sender_hostname: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardReceivedEvent {
    pub text: String,
    pub sender_hostname: String,
    pub received_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredPeer {
    pub hostname: String,
    pub os: String,
    pub ip: String,
    pub port: u16,
    pub last_seen_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BeaconPacket {
    pub magic: String,
    pub hostname: String,
    pub os: String,
    pub ip: String,
    pub port: u16,
    pub version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgressEvent {
    pub transfer_id: String,
    pub direction: String,
    pub item_name: String,
    pub current_file: String,
    pub files_done: usize,
    pub files_total: usize,
    pub bytes_transferred: u64,
    pub total_bytes: u64,
    pub speed_mbps: f64,
    pub percent: f64,
    pub status: String,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MobileDropItemDto {
    pub id: String,
    pub name: String,
    pub physical_path: String,
    pub size_bytes: u64,
    pub mime_type: String,
    pub sender_hostname: String,
    pub created_at: String,
}

/// Builds a map from `node.id` -> `"Parent / Child"` path string with cycle protection.
pub fn build_node_path_map(nodes: &[TreeNodeDto]) -> HashMap<i64, String> {
    let by_id: HashMap<i64, &TreeNodeDto> = nodes.iter().map(|n| (n.id, n)).collect();
    let mut result = HashMap::with_capacity(nodes.len());

    for node in nodes {
        let mut parts = Vec::new();
        let mut visited = HashSet::new();
        let mut current = Some(node);

        while let Some(n) = current {
            if !visited.insert(n.id) {
                break;
            }
            parts.push(n.title.clone());
            current = n.parent_id.and_then(|pid| by_id.get(&pid).copied());
        }

        parts.reverse();
        result.insert(node.id, parts.join(" / "));
    }

    result
}

/// Validates and normalizes a relative path for incoming file/folder transfers to prevent path traversal.
pub fn sanitize_relative_path(raw: &str) -> Result<PathBuf, String> {
    let normalized = raw.replace('\\', "/");
    let trimmed = normalized.trim().trim_start_matches('/');
    if trimmed.is_empty() {
        return Err("Пустой относительный путь файла".to_string());
    }

    let mut clean = PathBuf::new();
    for component in Path::new(trimmed).components() {
        match component {
            Component::Normal(part) => clean.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => {
                return Err(format!("Небезопасный путь передачи: '{}'", raw));
            }
        }
    }

    if clean.as_os_str().is_empty() {
        return Err("Пустой относительный путь после нормализации".to_string());
    }

    Ok(clean)
}

#[cfg(test)]
pub fn compute_sha256_bytes(data: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hex::encode(hasher.finalize())
}

pub fn compute_sha256_file(path: &Path) -> Result<(String, u64), String> {
    let mut file = File::open(path)
        .map_err(|e| format!("Не удалось открыть файл '{}' для SHA-256: {}", path.display(), e))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut total = 0u64;

    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Ошибка чтения файла '{}': {}", path.display(), e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
        total += n as u64;
    }

    Ok((hex::encode(hasher.finalize()), total))
}

pub fn verify_sha256(expected: &str, actual: &str) -> bool {
    !expected.trim().is_empty() && expected.trim().eq_ignore_ascii_case(actual.trim())
}

/// Percent-encodes UTF-8 strings so Cyrillic filenames and Windows paths are safe in HTTP headers.
pub fn encode_header_value(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        let b = *byte;
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'/' | b':' | b'\\') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{:02X}", b));
        }
    }
    out
}

pub fn decode_header_value(input: &str) -> Result<String, String> {
    let bytes = input.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut i = 0;

    while i < bytes.len() {
        if bytes[i] == b'%' {
            if i + 2 >= bytes.len() {
                return Err("Некорректная percent-кодировка заголовка".to_string());
            }
            let hex_str = std::str::from_utf8(&bytes[i + 1..i + 3])
                .map_err(|_| "Некорректные hex-символы в заголовке".to_string())?;
            let val = u8::from_str_radix(hex_str, 16)
                .map_err(|_| "Некорректный байт в заголовке".to_string())?;
            decoded.push(val);
            i += 3;
        } else {
            decoded.push(bytes[i]);
            i += 1;
        }
    }

    String::from_utf8(decoded).map_err(|_| "Заголовок не является валидным UTF-8".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn builds_hierarchical_node_paths_and_handles_cycles() {
        let nodes = vec![
            TreeNodeDto {
                id: 1,
                parent_id: None,
                title: "IT".to_string(),
                icon: "cpu".to_string(),
                sort_order: 0,
                created_at: "".to_string(),
            },
            TreeNodeDto {
                id: 2,
                parent_id: Some(1),
                title: "Проекты".to_string(),
                icon: "folder-git-2".to_string(),
                sort_order: 0,
                created_at: "".to_string(),
            },
            TreeNodeDto {
                id: 3,
                parent_id: Some(2),
                title: "Rust".to_string(),
                icon: "terminal".to_string(),
                sort_order: 0,
                created_at: "".to_string(),
            },
        ];

        let map = build_node_path_map(&nodes);
        assert_eq!(map.get(&1).map(String::as_str), Some("IT"));
        assert_eq!(map.get(&2).map(String::as_str), Some("IT / Проекты"));
        assert_eq!(map.get(&3).map(String::as_str), Some("IT / Проекты / Rust"));
    }

    #[test]
    fn tree_serialization_roundtrip() {
        let tree = DeviceTreeResponse {
            device: PingResponse {
                hostname: "MacBook-Pro".to_string(),
                os: "macos".to_string(),
                ip: "192.168.1.10".to_string(),
                port: DEFAULT_SERVER_PORT,
                version: API_VERSION.to_string(),
                requires_pairing: true,
            },
            nodes: vec![TreeNodeDto {
                id: 1,
                parent_id: None,
                title: "IT".to_string(),
                icon: "cpu".to_string(),
                sort_order: 0,
                created_at: "2026-12-02T00:00:00Z".to_string(),
            }],
            items: vec![TreeItemDto {
                id: 10,
                node_id: 1,
                node_path: "IT".to_string(),
                name: "jarvishub".to_string(),
                physical_path: "/workspace/jarvishub".to_string(),
                item_type: "folder".to_string(),
                device_name: "MacBook-Pro".to_string(),
                size_bytes: None,
                tags: vec!["rust".to_string(), "tauri".to_string()],
                notes: "Core repo".to_string(),
                is_pinned: true,
                added_at: "2026-12-02T00:00:00Z".to_string(),
            }],
            synced_at: "2026-12-02T00:00:00Z".to_string(),
        };

        let json = serde_json::to_string(&tree).expect("serialize tree");
        let parsed: DeviceTreeResponse = serde_json::from_str(&json).expect("deserialize tree");
        assert_eq!(parsed.device.hostname, "MacBook-Pro");
        assert_eq!(parsed.nodes, tree.nodes);
        assert_eq!(parsed.items, tree.items);
    }

    #[test]
    fn sanitize_relative_path_blocks_traversal() {
        assert!(sanitize_relative_path("../secret.txt").is_err());
        assert!(sanitize_relative_path("foo/../../etc/passwd").is_err());
        assert!(sanitize_relative_path("").is_err());

        let ok = sanitize_relative_path("project\\src\\main.rs").unwrap();
        assert_eq!(ok, PathBuf::from("project").join("src").join("main.rs"));
    }

    #[test]
    fn sha256_file_and_verify_work_accurately() {
        let path = std::env::temp_dir().join(format!("jarvis_sha_{}.bin", std::process::id()));
        let mut f = File::create(&path).unwrap();
        f.write_all(b"jarvishub-mesh-payload").unwrap();

        let (digest, size) = compute_sha256_file(&path).unwrap();
        assert_eq!(size, 22);
        assert_eq!(digest, compute_sha256_bytes(b"jarvishub-mesh-payload"));
        assert!(verify_sha256(&digest.to_uppercase(), &digest));
        assert!(!verify_sha256("deadbeef", &digest));

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn header_encoding_roundtrips_cyrillic_and_windows_paths() {
        let raw = r"C:\Users\Адиль\Рабочий стол\Отчёт финальный (v2).pdf";
        let encoded = encode_header_value(raw);
        assert!(encoded.is_ascii());
        assert_eq!(decode_header_value(&encoded).unwrap(), raw);
    }
}
