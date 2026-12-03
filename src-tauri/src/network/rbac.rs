use std::collections::{HashMap, HashSet};

use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use chrono::Utc;
use rand::RngCore;
use serde::Serialize;
use sqlx::SqlitePool;

use super::protocol::{DeviceTreeResponse, TreeNodeDto};
use super::NetworkState;

#[derive(Debug, Clone, PartialEq)]
pub enum AuthIdentity {
    PeerMesh,
    MobileAdmin {
        profile_id: i64,
        name: String,
    },
    MobileGuest {
        profile_id: i64,
        name: String,
        allowed_node_ids: HashSet<i64>,
    },
    MobileBackup {
        profile_id: i64,
        name: String,
        allowed_node_ids: HashSet<i64>,
        default_node_id: Option<i64>,
        target_dir: Option<String>,
    },
}

#[derive(Serialize)]
struct AuthErrorBody {
    error: String,
}

fn auth_err(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(AuthErrorBody { error: msg.into() })).into_response()
}

/// Generates a 128-bit cryptographically secure mobile RBAC token (`jhm-<32 hex chars>`).
pub fn generate_mobile_token() -> String {
    let mut bytes = [0u8; 16];
    rand::rng().fill_bytes(&mut bytes);
    format!("jhm-{}", hex::encode(bytes))
}

/// Ensures at least one initial Admin mobile access profile exists on first startup.
pub async fn ensure_default_admin_profile(pool: &SqlitePool) {
    let _ = sqlx::query(
        "CREATE TABLE IF NOT EXISTS access_profiles (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            role TEXT NOT NULL CHECK (role IN ('admin', 'guest', 'backup')),
            token TEXT NOT NULL UNIQUE,
            allowed_node_ids_json TEXT NOT NULL DEFAULT '[]',
            target_dir TEXT NULL,
            is_active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
            last_used_at TEXT NULL
        )",
    )
    .execute(pool)
    .await;

    let existing: Result<Option<(i64,)>, _> =
        sqlx::query_as("SELECT id FROM access_profiles LIMIT 1")
            .fetch_optional(pool)
            .await;

    if matches!(existing, Ok(Some(_))) {
        return;
    }

    let token = generate_mobile_token();
    let _ = sqlx::query(
        "INSERT OR IGNORE INTO access_profiles (name, role, token, allowed_node_ids_json, is_active) VALUES ('Мой iPhone (Admin)', 'admin', ?1, '\"*\"', 1)",
    )
    .bind(token)
    .execute(pool)
    .await;
}

pub fn extract_token_from_request(headers: &HeaderMap, query_token: Option<&str>) -> Option<String> {
    if let Some(secret) = headers
        .get("x-jarvis-secret")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(secret.to_string());
    }

    if let Some(bearer) = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer ").or_else(|| v.strip_prefix("bearer ")))
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return Some(bearer.to_string());
    }

    query_token
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    let max_len = ab.len().max(bb.len());
    let mut diff = ab.len() ^ bb.len();
    for i in 0..max_len {
        let x = ab.get(i).copied().unwrap_or(0);
        let y = bb.get(i).copied().unwrap_or(0);
        diff |= (x ^ y) as usize;
    }
    diff == 0
}

pub async fn authenticate_request(
    state: &NetworkState,
    headers: &HeaderMap,
    query_token: Option<&str>,
) -> Result<AuthIdentity, Response> {
    let pairing_secret = state.get_pairing_secret().await;
    let token = extract_token_from_request(headers, query_token);

    let Some(token_val) = token else {
        return Err(auth_err(
            StatusCode::UNAUTHORIZED,
            "Требуется токен доступа (Bearer jhm-... или x-jarvis-secret)",
        ));
    };

    if !pairing_secret.trim().is_empty() && constant_time_eq(&token_val, &pairing_secret) {
        return Ok(AuthIdentity::PeerMesh);
    }

    let profile: Option<(i64, String, String, String, Option<String>, i64)> = sqlx::query_as(
        "SELECT id, name, role, allowed_node_ids_json, target_dir, is_active FROM access_profiles WHERE token = ?1 LIMIT 1",
    )
    .bind(&token_val)
    .fetch_optional(&state.db_pool)
    .await
    .map_err(|e| auth_err(StatusCode::INTERNAL_SERVER_ERROR, format!("Ошибка БД: {}", e)))?;

    let Some((id, name, role, allowed_json, target_dir, is_active)) = profile else {
        return Err(auth_err(
            StatusCode::UNAUTHORIZED,
            "Неверный токен доступа или ключ пары",
        ));
    };

    if is_active == 0 {
        return Err(auth_err(
            StatusCode::FORBIDDEN,
            "Доступ для этого профиля временно заблокирован администратором",
        ));
    }

    let now = Utc::now().to_rfc3339();
    let _ = sqlx::query("UPDATE access_profiles SET last_used_at = ?1 WHERE id = ?2")
        .bind(&now)
        .bind(id)
        .execute(&state.db_pool)
        .await;

    if role == "admin" {
        return Ok(AuthIdentity::MobileAdmin {
            profile_id: id,
            name,
        });
    }

    let explicit_ids: Vec<i64> = serde_json::from_str(&allowed_json).unwrap_or_default();
    let nodes: Vec<(i64, Option<i64>)> =
        sqlx::query_as("SELECT id, parent_id FROM nodes")
            .fetch_all(&state.db_pool)
            .await
            .unwrap_or_default();

    let expanded = expand_allowed_node_ids(&explicit_ids, &nodes);

    if role == "backup" {
        return Ok(AuthIdentity::MobileBackup {
            profile_id: id,
            name,
            allowed_node_ids: expanded,
            default_node_id: explicit_ids.first().copied(),
            target_dir: target_dir
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
        });
    }

    Ok(AuthIdentity::MobileGuest {
        profile_id: id,
        name,
        allowed_node_ids: expanded,
    })
}

pub fn require_admin(identity: &AuthIdentity) -> Result<(), Response> {
    match identity {
        AuthIdentity::PeerMesh | AuthIdentity::MobileAdmin { .. } => Ok(()),
        AuthIdentity::MobileGuest { .. } | AuthIdentity::MobileBackup { .. } => Err(auth_err(
            StatusCode::FORBIDDEN,
            "Доступ запрещён: операция доступна только профилю Admin",
        )),
    }
}

/// Expands explicitly selected node IDs to include all their child/descendant node IDs.
pub fn expand_allowed_node_ids(explicit_ids: &[i64], all_nodes: &[(i64, Option<i64>)]) -> HashSet<i64> {
    let mut allowed: HashSet<i64> = explicit_ids.iter().copied().collect();
    let mut changed = true;
    while changed {
        changed = false;
        for (id, parent_id) in all_nodes {
            if let Some(pid) = parent_id {
                if allowed.contains(pid) && !allowed.contains(id) {
                    allowed.insert(*id);
                    changed = true;
                }
            }
        }
    }
    allowed
}

/// Filters `DeviceTreeResponse` strictly by `allowed_node_ids` when identity is `MobileGuest`.
pub fn filter_tree_for_identity(
    mut tree: DeviceTreeResponse,
    identity: &AuthIdentity,
) -> DeviceTreeResponse {
    let allowed_node_ids = match identity {
        AuthIdentity::MobileGuest {
            allowed_node_ids, ..
        }
        | AuthIdentity::MobileBackup {
            allowed_node_ids, ..
        } => allowed_node_ids,
        _ => return tree,
    };

    tree.items.retain(|item| allowed_node_ids.contains(&item.node_id));

    let parent_map: HashMap<i64, Option<i64>> =
        tree.nodes.iter().map(|n| (n.id, n.parent_id)).collect();
    let mut visible_nodes = allowed_node_ids.clone();

    for id in allowed_node_ids {
        let mut cur = parent_map.get(id).copied().flatten();
        let mut guard = 0;
        while let Some(pid) = cur {
            if guard > 16 {
                break;
            }
            visible_nodes.insert(pid);
            cur = parent_map.get(&pid).copied().flatten();
            guard += 1;
        }
    }

    let nodes: Vec<TreeNodeDto> = tree
        .nodes
        .into_iter()
        .filter(|n| visible_nodes.contains(&n.id))
        .collect();
    tree.nodes = nodes;
    tree
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::network::protocol::{PingResponse, TreeItemDto};

    #[test]
    fn guest_filter_restricts_items_and_nodes_and_expands_children() {
        let all_nodes = vec![(1, None), (2, Some(1)), (3, Some(1)), (10, None), (11, Some(10))];
        // Guest allowed only root node 10 ("Медиа") -> should expand to child 11 ("Музыка"), exclude 1,2,3
        let expanded = expand_allowed_node_ids(&[10], &all_nodes);
        assert!(expanded.contains(&10));
        assert!(expanded.contains(&11));
        assert!(!expanded.contains(&1));
        assert!(!expanded.contains(&2));

        let tree = DeviceTreeResponse {
            device: PingResponse {
                hostname: "Hub".to_string(),
                os: "macos".to_string(),
                ip: "127.0.0.1".to_string(),
                port: 47821,
                version: "2.0.0".to_string(),
                requires_pairing: true,
            },
            nodes: vec![
                TreeNodeDto {
                    id: 1,
                    parent_id: None,
                    title: "IT".to_string(),
                    icon: "cpu".to_string(),
                    sort_order: 0,
                    created_at: "".to_string(),
                },
                TreeNodeDto {
                    id: 10,
                    parent_id: None,
                    title: "Медиа".to_string(),
                    icon: "film".to_string(),
                    sort_order: 1,
                    created_at: "".to_string(),
                },
                TreeNodeDto {
                    id: 11,
                    parent_id: Some(10),
                    title: "Музыка".to_string(),
                    icon: "music".to_string(),
                    sort_order: 0,
                    created_at: "".to_string(),
                },
            ],
            items: vec![
                TreeItemDto {
                    id: 100,
                    node_id: 1,
                    node_path: "IT".to_string(),
                    name: "secret.env".to_string(),
                    physical_path: "/tmp/secret.env".to_string(),
                    item_type: "file".to_string(),
                    device_name: "Hub".to_string(),
                    size_bytes: Some(10),
                    tags: vec![],
                    notes: "".to_string(),
                    is_pinned: false,
                    added_at: "".to_string(),
                },
                TreeItemDto {
                    id: 101,
                    node_id: 11,
                    node_path: "Медиа / Музыка".to_string(),
                    name: "track.mp3".to_string(),
                    physical_path: "/tmp/track.mp3".to_string(),
                    item_type: "file".to_string(),
                    device_name: "Hub".to_string(),
                    size_bytes: Some(200),
                    tags: vec![],
                    notes: "".to_string(),
                    is_pinned: false,
                    added_at: "".to_string(),
                },
            ],
            synced_at: "".to_string(),
        };

        let guest = AuthIdentity::MobileGuest {
            profile_id: 2,
            name: "Гость".to_string(),
            allowed_node_ids: expanded,
        };
        let filtered = filter_tree_for_identity(tree.clone(), &guest);
        assert_eq!(filtered.items.len(), 1);
        assert_eq!(filtered.items[0].name, "track.mp3");
        assert_eq!(filtered.nodes.len(), 2);

        assert!(require_admin(&guest).is_err());
        let admin = AuthIdentity::MobileAdmin {
            profile_id: 1,
            name: "Admin".to_string(),
        };
        assert!(require_admin(&admin).is_ok());
        assert_eq!(filter_tree_for_identity(tree, &admin).items.len(), 2);
    }

    #[test]
    fn generated_mobile_tokens_have_jhm_prefix_and_entropy() {
        let t1 = generate_mobile_token();
        let t2 = generate_mobile_token();
        assert!(t1.starts_with("jhm-"));
        assert_eq!(t1.len(), 36);
        assert_ne!(t1, t2);
    }

    #[test]
    fn constant_time_eq_compares_bytes_accurately() {
        assert!(constant_time_eq("jh-abc-123", "jh-abc-123"));
        assert!(!constant_time_eq("jh-abc-123", "jh-abc-124"));
        assert!(!constant_time_eq("jh-abc", "jh-abc-123"));
    }

    #[test]
    fn backup_role_restricts_admin_and_filters_tree() {
        let mut allowed = HashSet::new();
        allowed.insert(10);
        let backup = AuthIdentity::MobileBackup {
            profile_id: 5,
            name: "iPhone SSD Backup".to_string(),
            allowed_node_ids: allowed,
            default_node_id: Some(10),
            target_dir: Some("/tmp/ssd".to_string()),
        };
        assert!(require_admin(&backup).is_err());

        let tree = DeviceTreeResponse {
            device: PingResponse {
                hostname: "Hub".to_string(),
                os: "macos".to_string(),
                ip: "127.0.0.1".to_string(),
                port: 47821,
                version: "2.0.0".to_string(),
                requires_pairing: true,
            },
            nodes: vec![
                TreeNodeDto {
                    id: 1,
                    parent_id: None,
                    title: "IT".to_string(),
                    icon: "cpu".to_string(),
                    sort_order: 0,
                    created_at: "".to_string(),
                },
                TreeNodeDto {
                    id: 10,
                    parent_id: None,
                    title: "Загрузки с Айфона".to_string(),
                    icon: "smartphone".to_string(),
                    sort_order: 1,
                    created_at: "".to_string(),
                },
            ],
            items: vec![
                TreeItemDto {
                    id: 100,
                    node_id: 1,
                    node_path: "IT".to_string(),
                    name: "secret.env".to_string(),
                    physical_path: "/tmp/secret.env".to_string(),
                    item_type: "file".to_string(),
                    device_name: "Hub".to_string(),
                    size_bytes: None,
                    tags: vec![],
                    notes: "".to_string(),
                    is_pinned: false,
                    added_at: "".to_string(),
                },
                TreeItemDto {
                    id: 101,
                    node_id: 10,
                    node_path: "Загрузки с Айфона".to_string(),
                    name: "IMG_001.jpg".to_string(),
                    physical_path: "/tmp/ssd/IMG_001.jpg".to_string(),
                    item_type: "file".to_string(),
                    device_name: "Hub".to_string(),
                    size_bytes: None,
                    tags: vec![],
                    notes: "".to_string(),
                    is_pinned: false,
                    added_at: "".to_string(),
                },
            ],
            synced_at: "".to_string(),
        };

        let filtered = filter_tree_for_identity(tree, &backup);
        assert_eq!(filtered.nodes.len(), 1);
        assert_eq!(filtered.items.len(), 1);
        assert_eq!(filtered.items[0].name, "IMG_001.jpg");
    }
}
