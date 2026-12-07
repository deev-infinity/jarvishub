use std::fs;
use std::io::SeekFrom;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{Path as AxumPath, Query, State};
use axum::http::{HeaderMap, HeaderValue, Method, Request, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio_util::io::ReaderStream;
use walkdir::WalkDir;

use crate::commands::device::get_device_info;
use crate::commands::files::expand_user_path;
use crate::commands::jarvis::{jarvis_gemini_generate, load_gemini_api_key};
use crate::commands::projects::{
    list_projects_from_pool, toggle_project_task_in_pool, upsert_project_in_pool,
    UpsertProjectInput,
};
use crate::db::default_transfer_dir;
use crate::system::session::{execute_session_control, SessionControlRequest};
use crate::system::wol::send_magic_packet;

use super::distributed::{
    execute_local_distributed_task, load_local_capabilities, DistributedTaskRequest,
};
use super::mobile_ui::{MOBILE_MANIFEST_JSON, MOBILE_PWA_HTML};
use super::protocol::{
    build_node_path_map, compute_sha256_file, decode_header_value, encode_header_value,
    sanitize_relative_path, verify_sha256, ClipboardReceivedEvent, ClipboardRequest,
    DeviceTreeResponse, FolderFileEntry, FolderManifestResponse, PullRequest, TreeItemDto,
    TreeNodeDto, UploadAckResponse,
};
use super::rbac::{authenticate_request, filter_tree_for_identity, require_admin, AuthIdentity};
use super::remote_fs::{
    build_roots_response, canonicalize_roots, list_dir_within_roots,
    load_or_init_allowed_remote_roots, pick_unique_dest, search_within_roots,
    validate_path_within_roots,
};
use super::{local_device_ping, NetworkState};

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

#[derive(Deserialize)]
pub struct TokenQuery {
    pub token: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ToggleProfileBody {
    is_active: bool,
}

#[derive(Deserialize)]
struct MobileJarvisRequest {
    prompt: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct P2pFsListRequest {
    path: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct P2pFsSearchRequest {
    query: String,
    root_path: Option<String>,
    limit: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct P2pFsPullRequest {
    path: String,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum ProjectsPostBody {
    ToggleTask {
        #[serde(rename = "projectId")]
        project_id: i64,
        #[serde(rename = "toggleTaskId")]
        toggle_task_id: String,
    },
    Upsert(UpsertProjectInput),
}

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(ErrorBody { error: msg.into() })).into_response()
}

const MOBILE_ICON_PNG: &[u8] = include_bytes!("../../icons/128x128@2x.png");

fn attach_cors_headers(headers: &mut HeaderMap) {
    headers.insert(
        axum::http::header::ACCESS_CONTROL_ALLOW_ORIGIN,
        HeaderValue::from_static("*"),
    );
    headers.insert(
        axum::http::header::ACCESS_CONTROL_ALLOW_METHODS,
        HeaderValue::from_static("GET, POST, OPTIONS"),
    );
    headers.insert(
        axum::http::header::ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static(
            "authorization, content-type, range, x-jarvis-secret, x-jarvis-relative-path, x-jarvis-target-dir, x-jarvis-size, x-jarvis-sha256, x-jarvis-node-id, x-jarvis-attach-rel, x-jarvis-attach-type",
        ),
    );
}

async fn cors_middleware(req: Request<Body>, next: Next) -> Response {
    if req.method() == Method::OPTIONS {
        let mut resp = Response::new(Body::empty());
        *resp.status_mut() = StatusCode::NO_CONTENT;
        attach_cors_headers(resp.headers_mut());
        return resp;
    }

    let mut resp = next.run(req).await;
    attach_cors_headers(resp.headers_mut());
    resp
}

pub fn build_router(state: Arc<NetworkState>) -> Router {
    Router::new()
        .route("/mobile", get(handle_mobile_page))
        .route("/mobile/manifest.json", get(handle_mobile_manifest))
        .route("/mobile/icon.png", get(handle_mobile_icon))
        .route("/api/ping", get(handle_ping))
        .route("/api/auth/me", get(handle_auth_me))
        .route("/api/tree", get(handle_tree))
        .route("/api/stats", get(handle_stats))
        .route("/api/peers", get(handle_list_peers))
        .route("/api/peers/{id}/cache", get(handle_peer_cache))
        .route("/api/peers/{id}/wake", post(handle_wake_peer))
        .route("/api/session/control", post(handle_session_control))
        .route("/api/profiles", get(handle_list_profiles))
        .route("/api/profiles/{id}/toggle", post(handle_toggle_profile))
        .route("/api/projects", get(handle_get_projects).post(handle_post_projects))
        .route("/api/jarvis/chat", post(handle_mobile_jarvis_chat))
        .route("/api/files/{id}/stream", get(handle_file_stream))
        .route("/api/transfer/upload", post(handle_upload))
        .route("/api/backup/upload", post(handle_backup_upload))
        .route("/api/transfer/pull", post(handle_pull))
        .route("/api/p2p/fs/roots", post(handle_p2p_fs_roots))
        .route("/api/p2p/fs/list", post(handle_p2p_fs_list))
        .route("/api/p2p/fs/search", post(handle_p2p_fs_search))
        .route("/api/p2p/fs/pull", post(handle_p2p_fs_pull))
        .route("/api/p2p/capabilities", get(handle_p2p_capabilities))
        .route("/api/p2p/tasks/run", post(handle_p2p_tasks_run))
        .route("/api/clipboard", post(handle_clipboard))
        .route("/ws", get(handle_ws))
        .layer(middleware::from_fn(cors_middleware))
        .with_state(state)
}

pub async fn run_server(state: Arc<NetworkState>) -> Result<(), String> {
    let addr = format!("0.0.0.0:{}", state.port);
    let listener = tokio::net::TcpListener::bind(&addr)
        .await
        .map_err(|e| format!("Не удалось запустить сервер на {}: {}", addr, e))?;

    axum::serve(listener, build_router(state))
        .await
        .map_err(|e| format!("Ошибка Axum сервера: {}", e))
}

async fn handle_mobile_page() -> impl IntoResponse {
    let mut resp = Html(MOBILE_PWA_HTML).into_response();
    let headers = resp.headers_mut();
    headers.insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );
    headers.insert(
        axum::http::header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        axum::http::header::X_FRAME_OPTIONS,
        HeaderValue::from_static("DENY"),
    );
    resp
}

async fn handle_mobile_manifest() -> Response {
    let mut resp = Response::new(Body::from(MOBILE_MANIFEST_JSON));
    resp.headers_mut().insert(
        axum::http::header::CONTENT_TYPE,
        HeaderValue::from_static("application/manifest+json; charset=utf-8"),
    );
    resp
}

async fn handle_mobile_icon() -> Response {
    let mut resp = Response::new(Body::from(MOBILE_ICON_PNG));
    resp.headers_mut().insert(
        axum::http::header::CONTENT_TYPE,
        HeaderValue::from_static("image/png"),
    );
    resp.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    resp
}

async fn handle_ping(State(state): State<Arc<NetworkState>>) -> Response {
    let requires_pairing = !state.get_pairing_secret().await.trim().is_empty();
    Json(local_device_ping(state.port, requires_pairing)).into_response()
}

async fn handle_auth_me(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Query(query): Query<TokenQuery>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, query.token.as_deref()).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };

    let (role, profile_name, backup_config) = match &identity {
        AuthIdentity::PeerMesh => (
            "admin",
            "PeerMesh".to_string(),
            Some(serde_json::json!({
                "targetDir": default_transfer_dir().to_string_lossy().to_string(),
                "defaultNodeId": Option::<i64>::None,
                "allowedNodeIds": Vec::<i64>::new(),
            })),
        ),
        AuthIdentity::MobileAdmin { name, .. } => {
            let saved_dir: Option<String> = sqlx::query_scalar::<_, String>(
                "SELECT value FROM app_settings WHERE key = 'default_transfer_dir' LIMIT 1",
            )
            .fetch_optional(&state.db_pool)
            .await
            .ok()
            .flatten()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

            (
                "admin",
                name.clone(),
                Some(serde_json::json!({
                    "targetDir": saved_dir.unwrap_or_else(|| default_transfer_dir().to_string_lossy().to_string()),
                    "defaultNodeId": Option::<i64>::None,
                    "allowedNodeIds": Vec::<i64>::new(),
                })),
            )
        }
        AuthIdentity::MobileGuest { name, .. } => ("guest", name.clone(), None),
        AuthIdentity::MobileBackup {
            name,
            allowed_node_ids,
            default_node_id,
            target_dir,
            ..
        } => {
            let mut sorted_ids: Vec<i64> = allowed_node_ids.iter().copied().collect();
            sorted_ids.sort_unstable();
            let resolved_dir = target_dir
                .clone()
                .unwrap_or_else(|| default_transfer_dir().to_string_lossy().to_string());
            (
                "backup",
                name.clone(),
                Some(serde_json::json!({
                    "targetDir": resolved_dir,
                    "defaultNodeId": default_node_id.or_else(|| sorted_ids.first().copied()),
                    "allowedNodeIds": sorted_ids,
                })),
            )
        }
    };

    let ext_url: Option<String> = sqlx::query_scalar::<_, String>(
        "SELECT value FROM app_settings WHERE key = 'mobile_external_base_url' LIMIT 1",
    )
    .fetch_optional(&state.db_pool)
    .await
    .ok()
    .flatten()
    .map(|s| s.trim().trim_end_matches('/').to_string())
    .filter(|s| !s.is_empty());

    let ping = local_device_ping(state.port, !state.get_pairing_secret().await.trim().is_empty());
    let lan_url = format!("http://{}:{}", ping.ip, ping.port);

    Json(serde_json::json!({
        "role": role,
        "profileName": profile_name,
        "device": ping,
        "lanUrl": lan_url,
        "extUrl": ext_url,
        "backupConfig": backup_config,
    }))
    .into_response()
}

async fn handle_tree(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Query(query): Query<TokenQuery>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, query.token.as_deref()).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };

    match query_local_tree(&state).await {
        Ok(tree) => Json(filter_tree_for_identity(tree, &identity)).into_response(),
        Err(err) => json_error(StatusCode::INTERNAL_SERVER_ERROR, err),
    }
}

pub async fn query_local_tree(state: &NetworkState) -> Result<DeviceTreeResponse, String> {
    let node_rows: Vec<(i64, Option<i64>, String, String, i64, String)> = sqlx::query_as(
        "SELECT id, parent_id, title, icon, sort_order, created_at FROM nodes ORDER BY sort_order ASC, id ASC",
    )
    .fetch_all(&state.db_pool)
    .await
    .unwrap_or_default();

    let nodes: Vec<TreeNodeDto> = node_rows
        .into_iter()
        .map(
            |(id, parent_id, title, icon, sort_order, created_at)| TreeNodeDto {
                id,
                parent_id,
                title,
                icon,
                sort_order,
                created_at,
            },
        )
        .collect();

    let node_paths = build_node_path_map(&nodes);

    let item_rows: Vec<(
        i64,
        i64,
        String,
        String,
        String,
        String,
        String,
        String,
        i64,
        String,
    )> = sqlx::query_as(
        "SELECT id, node_id, name, physical_path, item_type, device_name, tags, notes, is_pinned, added_at FROM items ORDER BY is_pinned DESC, added_at DESC, id DESC",
    )
    .fetch_all(&state.db_pool)
    .await
    .unwrap_or_default();

    let items: Vec<TreeItemDto> = item_rows
        .into_iter()
        .map(
            |(
                id,
                node_id,
                name,
                physical_path,
                item_type,
                device_name,
                tags_json,
                notes,
                is_pinned,
                added_at,
            )| {
                let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
                let size_bytes = if item_type == "file" {
                    fs::metadata(&physical_path).ok().map(|m| m.len())
                } else {
                    None
                };
                let node_path = node_paths
                    .get(&node_id)
                    .cloned()
                    .unwrap_or_else(|| "Без раздела".to_string());

                TreeItemDto {
                    id,
                    node_id,
                    node_path,
                    name,
                    physical_path,
                    item_type,
                    device_name,
                    size_bytes,
                    tags,
                    notes,
                    is_pinned: is_pinned != 0,
                    added_at,
                }
            },
        )
        .collect();

    let requires_pairing = !state.get_pairing_secret().await.trim().is_empty();
    Ok(DeviceTreeResponse {
        device: local_device_ping(state.port, requires_pairing),
        nodes,
        items,
        synced_at: Utc::now().to_rfc3339(),
    })
}

async fn handle_stats(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    Json(state.hardware_monitor.snapshot()).into_response()
}

async fn handle_list_peers(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let rows: Vec<(i64, String, String, String, i64, String, String, Option<String>)> = sqlx::query_as(
        "SELECT id, device_name, os, last_ip, port, status, last_seen_at, mac_address FROM peers ORDER BY id ASC",
    )
    .fetch_all(&state.db_pool)
    .await
    .unwrap_or_default();

    let peers: Vec<_> = rows
        .into_iter()
        .map(
            |(id, device_name, os, last_ip, port, status, last_seen_at, mac_address)| {
                serde_json::json!({
                    "id": id,
                    "deviceName": device_name,
                    "os": os,
                    "lastIp": last_ip,
                    "port": port,
                    "status": status,
                    "lastSeenAt": last_seen_at,
                    "macAddress": mac_address,
                })
            },
        )
        .collect();

    Json(serde_json::json!({ "peers": peers })).into_response()
}

async fn handle_peer_cache(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    AxumPath(peer_id): AxumPath<i64>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let rows: Vec<(i64, i64, String, String, String, String, Option<i64>, String)> = sqlx::query_as(
        "SELECT id, remote_item_id, node_path, name, physical_path, item_type, size_bytes, synced_at FROM remote_items_cache WHERE peer_id = ?1 ORDER BY node_path ASC, name ASC",
    )
    .bind(peer_id)
    .fetch_all(&state.db_pool)
    .await
    .unwrap_or_default();

    let items: Vec<_> = rows
        .into_iter()
        .map(
            |(id, remote_item_id, node_path, name, physical_path, item_type, size_bytes, synced_at)| {
                serde_json::json!({
                    "id": id,
                    "remoteItemId": remote_item_id,
                    "nodePath": node_path,
                    "name": name,
                    "physicalPath": physical_path,
                    "itemType": item_type,
                    "sizeBytes": size_bytes,
                    "syncedAt": synced_at,
                })
            },
        )
        .collect();

    Json(serde_json::json!({ "items": items })).into_response()
}

async fn handle_wake_peer(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    AxumPath(peer_id): AxumPath<i64>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let row: Option<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT device_name, last_ip, mac_address FROM peers WHERE id = ?1 LIMIT 1",
    )
    .bind(peer_id)
    .fetch_optional(&state.db_pool)
    .await
    .ok()
    .flatten();

    let Some((device_name, last_ip, mac_opt)) = row else {
        return json_error(StatusCode::NOT_FOUND, "Устройство не найдено");
    };

    let Some(mac) = mac_opt.filter(|m| !m.trim().is_empty()) else {
        return json_error(
            StatusCode::BAD_REQUEST,
            format!("У устройства {} не указан MAC-адрес", device_name),
        );
    };

    match send_magic_packet(&mac, Some(&last_ip)) {
        Ok(()) => Json(serde_json::json!({
            "ok": true,
            "message": format!("Magic Packet отправлен на {} ({})", device_name, mac),
        }))
        .into_response(),
        Err(e) => json_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_session_control(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<SessionControlRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    match execute_session_control(req).await {
        Ok(res) => Json(res).into_response(),
        Err(e) => json_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_list_profiles(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let rows: Vec<(i64, String, String, String, Option<String>, i64, Option<String>)> = sqlx::query_as(
        "SELECT id, name, role, allowed_node_ids_json, target_dir, is_active, last_used_at FROM access_profiles ORDER BY id ASC",
    )
    .fetch_all(&state.db_pool)
    .await
    .unwrap_or_default();

    let profiles: Vec<_> = rows
        .into_iter()
        .map(
            |(id, name, role, allowed_json, target_dir, is_active, last_used_at)| {
                serde_json::json!({
                    "id": id,
                    "name": name,
                    "role": role,
                    "allowedNodeIdsJson": allowed_json,
                    "targetDir": target_dir,
                    "isActive": is_active != 0,
                    "lastUsedAt": last_used_at,
                })
            },
        )
        .collect();

    Json(serde_json::json!({ "profiles": profiles })).into_response()
}

async fn handle_toggle_profile(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    AxumPath(profile_id): AxumPath<i64>,
    Json(body): Json<ToggleProfileBody>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let active_int = if body.is_active { 1 } else { 0 };
    if let Err(e) = sqlx::query("UPDATE access_profiles SET is_active = ?1 WHERE id = ?2")
        .bind(active_int)
        .bind(profile_id)
        .execute(&state.db_pool)
        .await
    {
        return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
    }

    state.emit_event("profiles-updated", profile_id);
    Json(serde_json::json!({ "ok": true, "isActive": body.is_active })).into_response()
}

async fn handle_get_projects(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    match list_projects_from_pool(&state.db_pool).await {
        Ok(projects) => Json(serde_json::json!({ "projects": projects })).into_response(),
        Err(e) => json_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    }
}

async fn handle_post_projects(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(body): Json<ProjectsPostBody>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let result = match body {
        ProjectsPostBody::ToggleTask {
            project_id,
            toggle_task_id,
        } => toggle_project_task_in_pool(&state.db_pool, project_id, &toggle_task_id).await,
        ProjectsPostBody::Upsert(input) => upsert_project_in_pool(&state.db_pool, input).await,
    };

    match result {
        Ok(project) => {
            state.emit_event("projects-updated", project.id);
            Json(serde_json::json!({ "ok": true, "project": project })).into_response()
        }
        Err(e) => json_error(StatusCode::BAD_REQUEST, e),
    }
}

async fn handle_mobile_jarvis_chat(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<MobileJarvisRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let prompt = req.prompt.trim();
    if prompt.is_empty() {
        return json_error(StatusCode::BAD_REQUEST, "Пустой запрос");
    }

    let lower = prompt.to_lowercase();
    let reply = if lower.contains("разбуд") || lower.contains("включ") || lower.contains("wake") {
        let peer_row: Option<(String, String, Option<String>)> = sqlx::query_as(
            "SELECT device_name, last_ip, mac_address FROM peers WHERE mac_address IS NOT NULL AND TRIM(mac_address) != '' LIMIT 1",
        )
        .fetch_optional(&state.db_pool)
        .await
        .ok()
        .flatten();

        match peer_row {
            Some((name, ip, Some(mac))) => match send_magic_packet(&mac, Some(&ip)) {
                Ok(()) => format!("Отправил Wake-on-LAN Magic Packet на {} ({}).", name, mac),
                Err(e) => format!("Ошибка Wake-on-LAN: {}", e),
            },
            _ => "Не найдено устройство с настроенным MAC-адресом.".to_string(),
        }
    } else if lower.contains("заблок") || lower.contains("lock") {
        match execute_session_control(SessionControlRequest {
            action: "lock".to_string(),
            duration_minutes: None,
            kids_username: None,
        })
        .await
        {
            Ok(r) => r.message,
            Err(e) => format!("Ошибка блокировки: {}", e),
        }
    } else if lower.contains("статус") || lower.contains("status") {
        let stats = state.hardware_monitor.snapshot();
        let tree = query_local_tree(&state).await.ok();
        format!(
            "Хаб работает штатно. CPU: {}%, RAM: {}/{} ГБ, Диск свободно: {} ГБ. Элементов: {}.",
            stats.cpu_percent,
            stats.ram_used_gb,
            stats.ram_total_gb,
            stats.disk_free_gb,
            tree.map(|t| t.items.len()).unwrap_or(0)
        )
    } else {
        let api_key = load_gemini_api_key(&state.db_pool)
            .await
            .ok()
            .filter(|k| !k.trim().is_empty());

        let model: Option<(String,)> = sqlx::query_as(
            "SELECT value FROM app_settings WHERE key = 'gemini_model' LIMIT 1",
        )
        .fetch_optional(&state.db_pool)
        .await
        .ok()
        .flatten();

        if let Some(key) = api_key {
            let tree = query_local_tree(&state).await.ok();
            let stats = state.hardware_monitor.snapshot();
            let sys_prompt = format!(
                "Ты J.A.R.V.I.S. (мобильный пульт JarvisHub). Отвечай кратко на русском. Ресурсы: CPU {}%, RAM {}/{} ГБ. Элементов: {}.",
                stats.cpu_percent,
                stats.ram_used_gb,
                stats.ram_total_gb,
                tree.as_ref().map(|t| t.items.len()).unwrap_or(0)
            );

            let payload = serde_json::json!({
                "systemInstruction": { "parts": [{ "text": sys_prompt }] },
                "contents": [{ "role": "user", "parts": [{ "text": prompt }] }]
            });

            let m = model
                .map(|(v,)| v)
                .filter(|v| !v.trim().is_empty())
                .unwrap_or_else(|| "gemini-3.5-flash-lite".to_string());
            match jarvis_gemini_generate(key, m, payload).await {
                Ok(val) => val
                    .pointer("/candidates/0/content/parts/0/text")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Готово.")
                    .to_string(),
                Err(e) => format!("Ошибка Gemini: {}", e),
            }
        } else {
            let tree = query_local_tree(&state).await.ok();
            let q = lower
                .replace("найди", "")
                .replace("поиск", "")
                .trim()
                .to_string();
            let matches: Vec<String> = tree
                .map(|t| {
                    t.items
                        .into_iter()
                        .filter(|i| q.is_empty() || i.name.to_lowercase().contains(&q))
                        .take(8)
                        .map(|i| format!("• {} ({})", i.name, i.node_path))
                        .collect()
                })
                .unwrap_or_default();

            if matches.is_empty() {
                "Доступные быстрые команды: «Статус системы», «Найди <имя>», «Разбуди ПК», «Заблокировать ПК».".to_string()
            } else {
                format!("Найдено в хабе:\n{}", matches.join("\n"))
            }
        }
    };

    Json(serde_json::json!({ "reply": reply })).into_response()
}

/// Parses an HTTP `Range: bytes=start-end` header into inclusive `(start, end)` bounds.
pub fn parse_byte_range(header_val: &str, total_len: u64) -> Result<(u64, u64), ()> {
    if total_len == 0 {
        return Err(());
    }
    let spec = header_val.trim().strip_prefix("bytes=").ok_or(())?;
    let first_range = spec.split(',').next().ok_or(())?.trim();
    let (start_str, end_str) = first_range.split_once('-').ok_or(())?;

    if start_str.is_empty() {
        let suffix_len: u64 = end_str.trim().parse().map_err(|_| ())?;
        if suffix_len == 0 {
            return Err(());
        }
        let start = total_len.saturating_sub(suffix_len);
        return Ok((start, total_len - 1));
    }

    let start: u64 = start_str.trim().parse().map_err(|_| ())?;
    if start >= total_len {
        return Err(());
    }

    let end = if end_str.trim().is_empty() {
        total_len - 1
    } else {
        let parsed: u64 = end_str.trim().parse().map_err(|_| ())?;
        if parsed < start {
            return Err(());
        }
        parsed.min(total_len - 1)
    };

    Ok((start, end))
}

fn mime_type_for_path(path: &Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_lowercase())
        .unwrap_or_default();

    match ext.as_str() {
        "mp4" | "m4v" => "video/mp4",
        "mov" => "video/quicktime",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        "ogg" => "audio/ogg",
        "flac" => "audio/flac",
        "aac" => "audio/aac",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

async fn handle_file_stream(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    AxumPath(item_id): AxumPath<i64>,
    Query(query): Query<TokenQuery>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, query.token.as_deref()).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };

    let row: Option<(i64, String, String, String)> = sqlx::query_as(
        "SELECT node_id, name, physical_path, item_type FROM items WHERE id = ?1 LIMIT 1",
    )
    .bind(item_id)
    .fetch_optional(&state.db_pool)
    .await
    .ok()
    .flatten();

    let Some((node_id, _name, physical_path, item_type)) = row else {
        return json_error(StatusCode::NOT_FOUND, "Элемент не найден");
    };

    match &identity {
        AuthIdentity::MobileGuest {
            allowed_node_ids, ..
        }
        | AuthIdentity::MobileBackup {
            allowed_node_ids, ..
        } => {
            if !allowed_node_ids.contains(&node_id) {
                return json_error(
                    StatusCode::FORBIDDEN,
                    "Доступ запрещён: файл вне разрешённых разделов",
                );
            }
        }
        _ => {}
    }

    if item_type != "file" {
        return json_error(StatusCode::BAD_REQUEST, "Стриминг поддерживается только для файлов");
    }

    let path = PathBuf::from(&physical_path);
    let mut file = match tokio::fs::File::open(&path).await {
        Ok(f) => f,
        Err(_) => return json_error(StatusCode::NOT_FOUND, "Файл не найден на диске"),
    };

    let total_len = match file.metadata().await {
        Ok(m) => m.len(),
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
    };

    let content_type = mime_type_for_path(&path);

    if let Some(range_hdr) = headers
        .get(axum::http::header::RANGE)
        .and_then(|v| v.to_str().ok())
    {
        let Ok((start, end)) = parse_byte_range(range_hdr, total_len) else {
            let mut resp = Response::new(Body::empty());
            *resp.status_mut() = StatusCode::RANGE_NOT_SATISFIABLE;
            if let Ok(val) = HeaderValue::from_str(&format!("bytes */{}", total_len)) {
                resp.headers_mut().insert(axum::http::header::CONTENT_RANGE, val);
            }
            return resp;
        };

        if let Err(e) = file.seek(SeekFrom::Start(start)).await {
            return json_error(StatusCode::INTERNAL_SERVER_ERROR, e.to_string());
        }

        let chunk_len = end - start + 1;
        let stream = ReaderStream::new(file.take(chunk_len));
        let mut resp = Response::new(Body::from_stream(stream));
        *resp.status_mut() = StatusCode::PARTIAL_CONTENT;
        let rh = resp.headers_mut();
        rh.insert(
            axum::http::header::CONTENT_TYPE,
            HeaderValue::from_static(content_type),
        );
        rh.insert(
            axum::http::header::ACCEPT_RANGES,
            HeaderValue::from_static("bytes"),
        );
        if let Ok(val) = HeaderValue::from_str(&chunk_len.to_string()) {
            rh.insert(axum::http::header::CONTENT_LENGTH, val);
        }
        if let Ok(val) = HeaderValue::from_str(&format!("bytes {}-{}/{}", start, end, total_len)) {
            rh.insert(axum::http::header::CONTENT_RANGE, val);
        }
        return resp;
    }

    let stream = ReaderStream::new(file);
    let mut resp = Response::new(Body::from_stream(stream));
    let rh = resp.headers_mut();
    rh.insert(
        axum::http::header::CONTENT_TYPE,
        HeaderValue::from_static(content_type),
    );
    rh.insert(
        axum::http::header::ACCEPT_RANGES,
        HeaderValue::from_static("bytes"),
    );
    if let Ok(val) = HeaderValue::from_str(&total_len.to_string()) {
        rh.insert(axum::http::header::CONTENT_LENGTH, val);
    }
    resp
}

async fn handle_upload(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let raw_rel = match header_decoded(&headers, "x-jarvis-relative-path") {
        Ok(Some(val)) => val,
        Ok(None) => return json_error(StatusCode::BAD_REQUEST, "Отсутствует x-jarvis-relative-path"),
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
    };

    let rel_path = match sanitize_relative_path(&raw_rel) {
        Ok(p) => p,
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
    };

    let target_dir = match header_decoded(&headers, "x-jarvis-target-dir") {
        Ok(Some(val)) if !val.trim().is_empty() => PathBuf::from(val.trim()),
        Ok(_) => default_transfer_dir(),
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
    };

    let expected_sha256 = headers
        .get("x-jarvis-sha256")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string());

    let expected_size = headers
        .get("x-jarvis-size")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok());

    let dest_path = target_dir.join(&rel_path);
    if let Some(parent) = dest_path.parent() {
        if let Err(e) = tokio::fs::create_dir_all(parent).await {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Не удалось создать папку '{}': {}", parent.display(), e),
            );
        }
    }

    let part_path = dest_path.with_extension("jarvispart");
    let mut file = match tokio::fs::File::create(&part_path).await {
        Ok(f) => f,
        Err(e) => {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Не удалось создать файл '{}': {}", part_path.display(), e),
            );
        }
    };

    let mut stream = body.into_data_stream();
    let mut hasher = Sha256::new();
    let mut total_bytes: u64 = 0;

    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                let _ = tokio::fs::remove_file(&part_path).await;
                return json_error(
                    StatusCode::BAD_REQUEST,
                    format!("Ошибка чтения потока данных: {}", e),
                );
            }
        };

        if let Err(e) = file.write_all(&chunk).await {
            let _ = tokio::fs::remove_file(&part_path).await;
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Ошибка записи файла: {}", e),
            );
        }

        hasher.update(&chunk);
        total_bytes += chunk.len() as u64;
    }

    if let Err(e) = file.flush().await {
        let _ = tokio::fs::remove_file(&part_path).await;
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Ошибка сброса буфера файла: {}", e),
        );
    }
    drop(file);

    let actual_sha256 = hex::encode(hasher.finalize());

    if let Some(exp_size) = expected_size {
        if exp_size != total_bytes {
            let _ = tokio::fs::remove_file(&part_path).await;
            return json_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                format!(
                    "Несовпадение размера файла: ожидалось {} Б, получено {} Б",
                    exp_size, total_bytes
                ),
            );
        }
    }

    if let Some(ref exp_sha) = expected_sha256 {
        if !verify_sha256(exp_sha, &actual_sha256) {
            let _ = tokio::fs::remove_file(&part_path).await;
            return json_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                format!(
                    "Контрольная сумма SHA-256 не совпала (ожидалось {}, получено {})",
                    exp_sha, actual_sha256
                ),
            );
        }
    }

    if let Err(e) = tokio::fs::rename(&part_path, &dest_path).await {
        let _ = tokio::fs::remove_file(&part_path).await;
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Не удалось сохранить итоговый файл: {}", e),
        );
    }

    let attached_item_id = attach_received_item_if_requested(&state, &headers, &target_dir, &dest_path).await;

    let saved_str = dest_path.to_string_lossy().to_string();
    if attached_item_id.is_some() {
        state.emit_event("local-items-updated", saved_str.clone());
        state.broadcast_ws("tree_changed");
    }

    Json(UploadAckResponse {
        ok: true,
        saved_path: saved_str,
        size_bytes: total_bytes,
        sha256: actual_sha256,
        attached_item_id,
    })
    .into_response()
}

async fn handle_backup_upload(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };

    let (target_dir, attach_node_id, sender_label) = match &identity {
        AuthIdentity::MobileGuest { .. } => {
            return json_error(
                StatusCode::FORBIDDEN,
                "Доступ запрещён: гостевому профилю недоступна выгрузка файлов",
            );
        }
        AuthIdentity::MobileBackup {
            name,
            allowed_node_ids,
            default_node_id,
            target_dir,
            ..
        } => {
            let requested_node = headers
                .get("x-jarvis-node-id")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.trim().parse::<i64>().ok());

            let node_id = match requested_node {
                Some(id) if allowed_node_ids.contains(&id) => Some(id),
                Some(_) => {
                    return json_error(
                        StatusCode::FORBIDDEN,
                        "Доступ запрещён: выбранный раздел не разрешён для этого Backup-профиля",
                    );
                }
                None => *default_node_id,
            };

            let dir = match target_dir {
                Some(raw) if !raw.trim().is_empty() => {
                    expand_user_path(raw).unwrap_or_else(|_| PathBuf::from(raw.trim()))
                }
                _ => default_transfer_dir(),
            };
            (dir, node_id, name.clone())
        }
        AuthIdentity::PeerMesh | AuthIdentity::MobileAdmin { .. } => {
            let header_dir = match header_decoded(&headers, "x-jarvis-target-dir") {
                Ok(Some(val)) if !val.trim().is_empty() => {
                    Some(expand_user_path(&val).unwrap_or_else(|_| PathBuf::from(val.trim())))
                }
                Ok(_) => None,
                Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
            };
            let dir = match header_dir {
                Some(d) => d,
                None => {
                    let db_dir: Option<String> = sqlx::query_scalar::<_, String>(
                        "SELECT value FROM app_settings WHERE key = 'default_transfer_dir' LIMIT 1",
                    )
                    .fetch_optional(&state.db_pool)
                    .await
                    .ok()
                    .flatten()
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());

                    db_dir
                        .map(|raw| expand_user_path(&raw).unwrap_or_else(|_| PathBuf::from(raw)))
                        .unwrap_or_else(default_transfer_dir)
                }
            };
            let node_id = headers
                .get("x-jarvis-node-id")
                .and_then(|v| v.to_str().ok())
                .and_then(|s| s.trim().parse::<i64>().ok());
            (dir, node_id, "Admin Mobile".to_string())
        }
    };

    let raw_rel = match header_decoded(&headers, "x-jarvis-relative-path") {
        Ok(Some(val)) => val,
        Ok(None) => return json_error(StatusCode::BAD_REQUEST, "Отсутствует x-jarvis-relative-path"),
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
    };

    let rel_path = match sanitize_relative_path(&raw_rel) {
        Ok(p) => p,
        Err(e) => return json_error(StatusCode::BAD_REQUEST, e),
    };

    let expected_sha256 = headers
        .get("x-jarvis-sha256")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let expected_size = headers
        .get("x-jarvis-size")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok());

    let dest_path = pick_unique_dest(&target_dir, &rel_path);
    if let Some(parent) = dest_path.parent() {
        if let Err(e) = tokio::fs::create_dir_all(parent).await {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Не удалось создать папку '{}': {}", parent.display(), e),
            );
        }
    }

    let part_path = dest_path.with_extension(format!("jarvispart.{}", Utc::now().timestamp_millis()));
    let mut file = match tokio::fs::File::create(&part_path).await {
        Ok(f) => f,
        Err(e) => {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Не удалось создать файл '{}': {}", part_path.display(), e),
            );
        }
    };

    let mut stream = body.into_data_stream();
    let mut hasher = Sha256::new();
    let mut total_bytes: u64 = 0;

    while let Some(chunk_res) = stream.next().await {
        let chunk = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                let _ = tokio::fs::remove_file(&part_path).await;
                return json_error(
                    StatusCode::BAD_REQUEST,
                    format!("Ошибка чтения потока: {}", e),
                );
            }
        };

        if let Err(e) = file.write_all(&chunk).await {
            let _ = tokio::fs::remove_file(&part_path).await;
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Ошибка записи на диск: {}", e),
            );
        }

        hasher.update(&chunk);
        total_bytes += chunk.len() as u64;
    }

    if let Err(e) = file.flush().await {
        let _ = tokio::fs::remove_file(&part_path).await;
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Ошибка сброса буфера: {}", e),
        );
    }
    drop(file);

    let actual_sha256 = hex::encode(hasher.finalize());

    if let Some(exp_size) = expected_size {
        if exp_size != total_bytes {
            let _ = tokio::fs::remove_file(&part_path).await;
            return json_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                format!(
                    "Файл загружен не полностью: ожидалось {} Б, получено {} Б",
                    exp_size, total_bytes
                ),
            );
        }
    }

    if let Some(ref exp_sha) = expected_sha256 {
        if !verify_sha256(exp_sha, &actual_sha256) {
            let _ = tokio::fs::remove_file(&part_path).await;
            return json_error(
                StatusCode::UNPROCESSABLE_ENTITY,
                "Контрольная сумма SHA-256 не совпала".to_string(),
            );
        }
    }

    if let Err(e) = tokio::fs::rename(&part_path, &dest_path).await {
        let _ = tokio::fs::remove_file(&part_path).await;
        return json_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            format!("Не удалось сохранить файл '{}': {}", dest_path.display(), e),
        );
    }

    let mut attached_item_id: Option<i64> = None;
    if let Some(nid) = attach_node_id {
        let saved_str = dest_path.to_string_lossy().to_string();
        let file_name = dest_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("BackupFile")
            .to_string();
        let hostname = get_device_info()
            .map(|d| d.hostname)
            .unwrap_or_else(|_| "Local-Device".to_string());
        let note = format!("Загружено с мобильного ({})", sender_label);

        if let Ok(res) = sqlx::query(
            "INSERT INTO items (node_id, name, physical_path, item_type, device_name, tags, notes, is_pinned) VALUES (?1, ?2, ?3, 'file', ?4, '[\"mobile-backup\"]', ?5, 0)",
        )
        .bind(nid)
        .bind(&file_name)
        .bind(&saved_str)
        .bind(&hostname)
        .bind(&note)
        .execute(&state.db_pool)
        .await
        {
            attached_item_id = Some(res.last_insert_rowid());
            state.emit_event("local-items-updated", saved_str);
            state.broadcast_ws("tree_changed");
        }
    }

    Json(UploadAckResponse {
        ok: true,
        saved_path: dest_path.to_string_lossy().to_string(),
        size_bytes: total_bytes,
        sha256: actual_sha256,
        attached_item_id,
    })
    .into_response()
}

async fn attach_received_item_if_requested(
    state: &NetworkState,
    headers: &HeaderMap,
    target_dir: &Path,
    saved_file_path: &Path,
) -> Option<i64> {
    let node_id = headers
        .get("x-jarvis-node-id")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<i64>().ok())?;

    let attach_rel = header_decoded(headers, "x-jarvis-attach-rel")
        .ok()
        .flatten()
        .filter(|s| !s.trim().is_empty());

    let attach_type = headers
        .get("x-jarvis-attach-type")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| "file".to_string());

    let (item_path, item_name, item_type) = if let Some(rel) = attach_rel {
        let clean = sanitize_relative_path(&rel).ok()?;
        let full = target_dir.join(&clean);
        let name = full
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Transfer")
            .to_string();
        (
            full.to_string_lossy().to_string(),
            name,
            if attach_type == "folder" { "folder" } else { "file" }.to_string(),
        )
    } else {
        let name = saved_file_path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("File")
            .to_string();
        (
            saved_file_path.to_string_lossy().to_string(),
            name,
            "file".to_string(),
        )
    };

    let existing: Option<(i64,)> = sqlx::query_as(
        "SELECT id FROM items WHERE node_id = ?1 AND physical_path = ?2 LIMIT 1",
    )
    .bind(node_id)
    .bind(&item_path)
    .fetch_optional(&state.db_pool)
    .await
    .ok()
    .flatten();

    if let Some((existing_id,)) = existing {
        return Some(existing_id);
    }

    let hostname = get_device_info()
        .map(|d| d.hostname)
        .unwrap_or_else(|_| "Local-Device".to_string());

    let res = sqlx::query(
        "INSERT INTO items (node_id, name, physical_path, item_type, device_name, tags, notes, is_pinned) VALUES (?1, ?2, ?3, ?4, ?5, '[\"transfer\"]', 'Получено по локальной сети', 0)",
    )
    .bind(node_id)
    .bind(&item_name)
    .bind(&item_path)
    .bind(&item_type)
    .bind(&hostname)
    .execute(&state.db_pool)
    .await
    .ok()?;

    Some(res.last_insert_rowid())
}

fn map_fs_security_error(err: String) -> Response {
    let status = if err.starts_with("Доступ запрещён") {
        StatusCode::FORBIDDEN
    } else if err.contains("не найден") {
        StatusCode::NOT_FOUND
    } else {
        StatusCode::BAD_REQUEST
    };
    json_error(status, err)
}

async fn handle_p2p_fs_roots(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let raw_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let canon_roots = canonicalize_roots(&raw_roots);
    let roots = build_roots_response(&canon_roots);
    Json(serde_json::json!({ "roots": roots })).into_response()
}

async fn handle_p2p_fs_list(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<P2pFsListRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let raw_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let canon_roots = canonicalize_roots(&raw_roots);

    match list_dir_within_roots(&req.path, &canon_roots) {
        Ok(res) => Json(res).into_response(),
        Err(err) => map_fs_security_error(err),
    }
}

async fn handle_p2p_fs_search(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<P2pFsSearchRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let raw_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let canon_roots = canonicalize_roots(&raw_roots);

    match search_within_roots(&req.query, req.root_path.as_deref(), &canon_roots, req.limit) {
        Ok(res) => Json(res).into_response(),
        Err(err) => map_fs_security_error(err),
    }
}

async fn handle_p2p_fs_pull(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<P2pFsPullRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let raw_roots = load_or_init_allowed_remote_roots(&state.db_pool).await;
    let canon_roots = canonicalize_roots(&raw_roots);

    let (target, _) = match validate_path_within_roots(&req.path, &canon_roots) {
        Ok(pair) => pair,
        Err(err) => return map_fs_security_error(err),
    };

    if target.is_dir() {
        return json_error(
            StatusCode::BAD_REQUEST,
            "Скачивание поддерживается только для файлов (указана папка)",
        );
    }

    stream_file_response(&target).await
}

async fn stream_file_response(target: &Path) -> Response {
    let (sha256, size_bytes) = match compute_sha256_file(target) {
        Ok(res) => res,
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    };

    let file = match tokio::fs::File::open(target).await {
        Ok(f) => f,
        Err(e) => {
            return json_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("Не удалось открыть файл: {}", e),
            );
        }
    };

    let name = target
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();

    let stream = ReaderStream::new(file);
    let mut response = Response::new(Body::from_stream(stream));
    let resp_headers = response.headers_mut();
    resp_headers.insert(
        axum::http::header::CONTENT_TYPE,
        HeaderValue::from_static("application/octet-stream"),
    );
    if let Ok(val) = HeaderValue::from_str(&sha256) {
        resp_headers.insert("x-jarvis-sha256", val);
    }
    if let Ok(val) = HeaderValue::from_str(&size_bytes.to_string()) {
        resp_headers.insert("x-jarvis-size", val);
    }
    if let Ok(val) = HeaderValue::from_str(&encode_header_value(&name)) {
        resp_headers.insert("x-jarvis-name", val);
    }

    response
}

async fn handle_pull(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<PullRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let target = PathBuf::from(req.remote_path.trim());
    if !target.exists() {
        return json_error(
            StatusCode::NOT_FOUND,
            format!("Путь не найден на этом устройстве: {}", req.remote_path),
        );
    }

    let mode = req.mode.as_deref().unwrap_or("file");
    if mode == "manifest" || target.is_dir() {
        let manifest = match build_manifest(&target) {
            Ok(m) => m,
            Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e),
        };
        return Json(manifest).into_response();
    }

    stream_file_response(&target).await
}

fn build_manifest(root: &Path) -> Result<FolderManifestResponse, String> {
    let root_name = root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("folder")
        .to_string();

    let mut files = Vec::new();
    let mut total_bytes = 0u64;

    if root.is_file() {
        let (sha256, size_bytes) = compute_sha256_file(root)?;
        total_bytes += size_bytes;
        files.push(FolderFileEntry {
            relative_path: root_name.clone(),
            size_bytes,
            sha256,
        });
        return Ok(FolderManifestResponse {
            root_name,
            total_bytes,
            files,
        });
    }

    for entry in WalkDir::new(root).follow_links(false) {
        let entry = entry.map_err(|e| format!("Ошибка обхода папки: {}", e))?;
        if !entry.file_type().is_file() {
            continue;
        }
        let abs = entry.path();
        let rel = abs
            .strip_prefix(root)
            .map_err(|e| format!("Ошибка относительного пути: {}", e))?;
        let rel_with_root = Path::new(&root_name)
            .join(rel)
            .to_string_lossy()
            .replace('\\', "/");
        let (sha256, size_bytes) = compute_sha256_file(abs)?;
        total_bytes += size_bytes;
        files.push(FolderFileEntry {
            relative_path: rel_with_root,
            size_bytes,
            sha256,
        });
    }

    Ok(FolderManifestResponse {
        root_name,
        total_bytes,
        files,
    })
}

async fn handle_clipboard(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<ClipboardRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let text = req.text.clone();
    let sender = req
        .sender_hostname
        .unwrap_or_else(|| "Удалённый ПК".to_string());

    let text_for_clip = text.clone();
    let clipboard_written = tokio::task::spawn_blocking(move || {
        arboard::Clipboard::new()
            .and_then(|mut cb| cb.set_text(text_for_clip))
            .is_ok()
    })
    .await
    .unwrap_or(false);

    let event = ClipboardReceivedEvent {
        text,
        sender_hostname: sender,
        received_at: Utc::now().to_rfc3339(),
    };

    state.emit_event("clipboard-received", event.clone());
    state.broadcast_ws("clipboard_received");

    Json(serde_json::json!({
        "ok": true,
        "clipboardWritten": clipboard_written,
        "receivedAt": event.received_at,
    }))
    .into_response()
}

async fn handle_p2p_capabilities(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    let caps = load_local_capabilities(&state.db_pool).await;
    Json(caps).into_response()
}

async fn handle_p2p_tasks_run(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<DistributedTaskRequest>,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    match execute_local_distributed_task(&state.db_pool, req).await {
        Ok(res) => Json(res).into_response(),
        Err(err) => json_error(StatusCode::BAD_REQUEST, err),
    }
}

async fn handle_ws(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    let identity = match authenticate_request(&state, &headers, None).await {
        Ok(id) => id,
        Err(resp) => return resp,
    };
    if let Err(resp) = require_admin(&identity) {
        return resp;
    }

    ws.on_upgrade(move |socket| ws_session(state, socket))
}

async fn ws_session(state: Arc<NetworkState>, mut socket: WebSocket) {
    let mut rx = state.ws_tx.subscribe();
    loop {
        tokio::select! {
            msg = rx.recv() => {
                match msg {
                    Ok(text) => {
                        if socket.send(Message::Text(text.into())).await.is_err() {
                            break;
                        }
                    }
                    Err(_) => break,
                }
            }
            incoming = socket.recv() => {
                match incoming {
                    Some(Ok(Message::Close(_))) | None => break,
                    Some(Ok(Message::Ping(p))) => {
                        if socket.send(Message::Pong(p)).await.is_err() {
                            break;
                        }
                    }
                    Some(Ok(_)) => {}
                    Some(Err(_)) => break,
                }
            }
        }
    }
}

fn header_decoded(headers: &HeaderMap, key: &str) -> Result<Option<String>, String> {
    match headers.get(key) {
        None => Ok(None),
        Some(v) => {
            let s = v
                .to_str()
                .map_err(|_| format!("Заголовок {} содержит не-ASCII символы", key))?;
            decode_header_value(s).map(Some)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_sqlite_pool;
    use crate::network::protocol::{compute_sha256_bytes, DEFAULT_SERVER_PORT};
    use axum::http::Request;
    use tower::ServiceExt;

    async fn setup_test_state() -> (Arc<NetworkState>, PathBuf) {
        static TEST_DB_SEQ: std::sync::atomic::AtomicUsize =
            std::sync::atomic::AtomicUsize::new(1);
        let seq = TEST_DB_SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let db_path = std::env::temp_dir().join(format!(
            "jarvishub_net_test_{}_{}_{}.db",
            std::process::id(),
            seq,
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let _ = fs::remove_file(&db_path);
        let pool = open_sqlite_pool(&db_path).await.unwrap();

        sqlx::query(
            "CREATE TABLE IF NOT EXISTS nodes (id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER NULL, title TEXT NOT NULL, icon TEXT NOT NULL DEFAULT 'folder', sort_order INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT '')",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY AUTOINCREMENT, node_id INTEGER NOT NULL, name TEXT NOT NULL, physical_path TEXT NOT NULL, item_type TEXT NOT NULL, device_name TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '', is_pinned INTEGER NOT NULL DEFAULT 0, added_at TEXT NOT NULL DEFAULT '')",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE IF NOT EXISTS access_profiles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin', 'guest', 'backup')), token TEXT NOT NULL UNIQUE, allowed_node_ids_json TEXT NOT NULL DEFAULT '[]', target_dir TEXT NULL, is_active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT '', last_used_at TEXT NULL)",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'idea', stack TEXT NOT NULL DEFAULT '', local_path TEXT NULL, node_id INTEGER NULL, github_url TEXT NULL, deploy_url TEXT NULL, dev_command TEXT NULL, tasks_json TEXT NOT NULL DEFAULT '[]', priority INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL DEFAULT '')",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query("INSERT INTO nodes (id, parent_id, title, icon, sort_order) VALUES (1, NULL, 'IT', 'cpu', 0), (2, 1, 'Проекты', 'folder-git-2', 0), (3, NULL, 'Медиа', 'film', 1)")
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query(
            "INSERT INTO access_profiles (id, name, role, token, allowed_node_ids_json, is_active) VALUES (1, 'Admin', 'admin', 'jhm-admin-mock', '\"*\"', 1), (2, 'GuestMedia', 'guest', 'jhm-guest-mock', '[3]', 1), (3, 'DisabledGuest', 'guest', 'jhm-disabled-mock', '[3]', 0)",
        )
        .execute(&pool)
        .await
        .unwrap();

        let state = Arc::new(
            NetworkState::new(
                pool,
                None,
                DEFAULT_SERVER_PORT,
                "test-secret-123".to_string(),
            )
            .await,
        );
        (state, db_path)
    }

    #[tokio::test]
    async fn ping_and_auth_and_tree_routes_work() {
        let (state, db_path) = setup_test_state().await;
        let app = build_router(state);

        let ping_resp = app
            .clone()
            .oneshot(Request::builder().uri("/api/ping").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(ping_resp.status(), StatusCode::OK);

        let unauth_resp = app
            .clone()
            .oneshot(Request::builder().uri("/api/tree").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(unauth_resp.status(), StatusCode::UNAUTHORIZED);

        let auth_resp = app
            .oneshot(
                Request::builder()
                    .uri("/api/tree")
                    .header("x-jarvis-secret", "test-secret-123")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(auth_resp.status(), StatusCode::OK);

        let body_bytes = axum::body::to_bytes(auth_resp.into_body(), 1024 * 1024)
            .await
            .unwrap();
        let tree: DeviceTreeResponse = serde_json::from_slice(&body_bytes).unwrap();
        assert_eq!(tree.nodes.len(), 3);

        let _ = std::fs::remove_file(&db_path);
    }

    #[tokio::test]
    async fn rbac_guest_blocked_from_admin_routes_and_disabled_token_rejected() {
        let (state, db_path) = setup_test_state().await;
        let app = build_router(state);

        // Guest hitting admin endpoints gets 403 Forbidden
        for (method, uri, body) in [
            ("POST", "/api/peers/1/wake", Body::empty()),
            ("POST", "/api/session/control", Body::from(r#"{"action":"lock"}"#)),
            ("POST", "/api/clipboard", Body::from(r#"{"text":"hi"}"#)),
            ("POST", "/api/jarvis/chat", Body::from(r#"{"prompt":"status"}"#)),
            ("GET", "/api/stats", Body::empty()),
        ] {
            let resp = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method(method)
                        .uri(uri)
                        .header("authorization", "Bearer jhm-guest-mock")
                        .header("content-type", "application/json")
                        .body(body)
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(resp.status(), StatusCode::FORBIDDEN, "expected 403 on {}", uri);
        }

        // Disabled profile gets 403 Forbidden even on /api/tree
        let disabled_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/tree")
                    .header("authorization", "Bearer jhm-disabled-mock")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(disabled_resp.status(), StatusCode::FORBIDDEN);

        // Mobile PWA HTML route serves 200 OK
        let pwa_resp = app
            .oneshot(Request::builder().uri("/mobile").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(pwa_resp.status(), StatusCode::OK);

        let _ = std::fs::remove_file(&db_path);
    }

    #[tokio::test]
    async fn range_streaming_returns_206_partial_content_and_respects_guest_scope() {
        let (state, db_path) = setup_test_state().await;

        let media_path = std::env::temp_dir().join(format!(
            "jarvis_stream_{}.mp4",
            std::process::id()
        ));
        std::fs::write(&media_path, b"0123456789ABCDEFGHIJ").unwrap();

        sqlx::query(
            "INSERT INTO items (id, node_id, name, physical_path, item_type, device_name) VALUES (10, 3, 'clip.mp4', ?1, 'file', 'Hub'), (11, 1, 'secret.txt', ?1, 'file', 'Hub')",
        )
        .bind(media_path.to_string_lossy().to_string())
        .execute(&state.db_pool)
        .await
        .unwrap();

        let app = build_router(state);

        // Guest can stream node 3 with Range: bytes=4-9 -> 206 Partial Content "456789"
        let range_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/files/10/stream?token=jhm-guest-mock")
                    .header("range", "bytes=4-9")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(range_resp.status(), StatusCode::PARTIAL_CONTENT);
        assert_eq!(
            range_resp.headers().get("content-range").unwrap().to_str().unwrap(),
            "bytes 4-9/20"
        );
        let slice = axum::body::to_bytes(range_resp.into_body(), 1024)
            .await
            .unwrap();
        assert_eq!(slice.as_ref(), b"456789");

        // Guest cannot stream item in node 1 -> 403 Forbidden
        let forbidden_resp = app
            .oneshot(
                Request::builder()
                    .uri("/api/files/11/stream?token=jhm-guest-mock")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(forbidden_resp.status(), StatusCode::FORBIDDEN);

        let _ = std::fs::remove_file(&media_path);
        let _ = std::fs::remove_file(&db_path);
    }

    #[tokio::test]
    async fn transfer_upload_verifies_sha256_saves_file_and_attaches_to_node() {
        let (state, db_path) = setup_test_state().await;
        let app = build_router(Arc::clone(&state));

        let target_dir = std::env::temp_dir().join(format!(
            "jarvis_upload_target_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&target_dir);

        let payload = b"hello-from-windows-pc-payload";
        let digest = compute_sha256_bytes(payload);

        let bad_req = Request::builder()
            .method("POST")
            .uri("/api/transfer/upload")
            .header("x-jarvis-secret", "test-secret-123")
            .header("x-jarvis-relative-path", encode_header_value("docs/Отчёт.txt"))
            .header(
                "x-jarvis-target-dir",
                encode_header_value(&target_dir.to_string_lossy()),
            )
            .header("x-jarvis-sha256", "0000badhash")
            .header("x-jarvis-size", payload.len().to_string())
            .body(Body::from(payload.to_vec()))
            .unwrap();

        let bad_resp = app.clone().oneshot(bad_req).await.unwrap();
        assert_eq!(bad_resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert!(!target_dir.join("docs").join("Отчёт.txt").exists());

        let ok_req = Request::builder()
            .method("POST")
            .uri("/api/transfer/upload")
            .header("x-jarvis-secret", "test-secret-123")
            .header("x-jarvis-relative-path", encode_header_value("docs/Отчёт.txt"))
            .header(
                "x-jarvis-target-dir",
                encode_header_value(&target_dir.to_string_lossy()),
            )
            .header("x-jarvis-sha256", &digest)
            .header("x-jarvis-size", payload.len().to_string())
            .header("x-jarvis-node-id", "2")
            .body(Body::from(payload.to_vec()))
            .unwrap();

        let ok_resp = app.clone().oneshot(ok_req).await.unwrap();
        assert_eq!(ok_resp.status(), StatusCode::OK);
        let ack_bytes = axum::body::to_bytes(ok_resp.into_body(), 1024 * 1024)
            .await
            .unwrap();
        let ack: UploadAckResponse = serde_json::from_slice(&ack_bytes).unwrap();
        assert!(ack.ok);
        assert_eq!(ack.sha256, digest);
        assert_eq!(ack.size_bytes, payload.len() as u64);
        assert!(ack.attached_item_id.is_some());

        let pull_req = Request::builder()
            .method("POST")
            .uri("/api/transfer/pull")
            .header("x-jarvis-secret", "test-secret-123")
            .header("content-type", "application/json")
            .body(Body::from(
                serde_json::to_vec(&PullRequest {
                    remote_path: target_dir.join("docs").join("Отчёт.txt").to_string_lossy().to_string(),
                    mode: Some("file".to_string()),
                })
                .unwrap(),
            ))
            .unwrap();

        let pull_resp = app.oneshot(pull_req).await.unwrap();
        assert_eq!(pull_resp.status(), StatusCode::OK);

        let _ = std::fs::remove_dir_all(&target_dir);
        let _ = std::fs::remove_file(&db_path);
    }

    #[test]
    fn parse_byte_range_handles_open_bounded_and_suffix_ranges() {
        assert_eq!(parse_byte_range("bytes=0-9", 100).unwrap(), (0, 9));
        assert_eq!(parse_byte_range("bytes=50-", 100).unwrap(), (50, 99));
        assert_eq!(parse_byte_range("bytes=-10", 100).unwrap(), (90, 99));
        assert_eq!(parse_byte_range("bytes=0-500", 100).unwrap(), (0, 99));
        assert!(parse_byte_range("bytes=100-110", 100).is_err());
        assert!(parse_byte_range("bytes=20-10", 100).is_err());
    }

    #[tokio::test]
    async fn rbac_projects_routes_allow_admin_and_forbid_guest() {
        let (state, db_path) = setup_test_state().await;
        let app = build_router(state);

        let guest_get = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/projects")
                    .header("authorization", "Bearer jhm-guest-mock")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_get.status(), StatusCode::FORBIDDEN);

        let guest_post = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/projects")
                    .header("authorization", "Bearer jhm-guest-mock")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"title":"Secret"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_post.status(), StatusCode::FORBIDDEN);

        let admin_post = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/projects")
                    .header("authorization", "Bearer jhm-admin-mock")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        r#"{"title":"311 Radar","status":"mvp","stack":"React, Rust"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(admin_post.status(), StatusCode::OK);

        let admin_get = app
            .oneshot(
                Request::builder()
                    .uri("/api/projects")
                    .header("authorization", "Bearer jhm-admin-mock")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(admin_get.status(), StatusCode::OK);
        let body = axum::body::to_bytes(admin_get.into_body(), 1024 * 1024)
            .await
            .unwrap();
        let val: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(val["projects"].as_array().unwrap().len(), 1);
        assert_eq!(val["projects"][0]["title"], "311 Radar");

        let _ = std::fs::remove_file(&db_path);
    }

    #[tokio::test]
    async fn rbac_backup_upload_enforces_scope_and_blocks_guest_and_admin_routes() {
        let (state, db_path) = setup_test_state().await;
        let backup_dir = std::env::temp_dir().join(format!("jarvis_backup_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&backup_dir);
        fs::create_dir_all(&backup_dir).unwrap();
        let backup_dir_str = backup_dir.to_string_lossy().to_string();

        sqlx::query(
            "INSERT INTO access_profiles (id, name, role, token, allowed_node_ids_json, target_dir, is_active) VALUES (4, 'iPhoneBackup', 'backup', 'jhm-backup-mock', '[3]', ?1, 1)",
        )
        .bind(&backup_dir_str)
        .execute(&state.db_pool)
        .await
        .unwrap();

        let app = build_router(state.clone());

        // 1. Backup profile blocked from Admin routes
        let admin_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/projects")
                    .header("authorization", "Bearer jhm-backup-mock")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(admin_resp.status(), StatusCode::FORBIDDEN);

        // 2. Guest profile blocked from backup upload
        let guest_upload = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/backup/upload")
                    .header("authorization", "Bearer jhm-guest-mock")
                    .header("x-jarvis-relative-path", "photo.jpg")
                    .body(Body::from("abc"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_upload.status(), StatusCode::FORBIDDEN);

        // 3. Backup profile blocked from uploading to disallowed node_id (1 = IT)
        let disallowed_node_upload = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/backup/upload")
                    .header("authorization", "Bearer jhm-backup-mock")
                    .header("x-jarvis-relative-path", "photo.jpg")
                    .header("x-jarvis-node-id", "1")
                    .body(Body::from("abc"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(disallowed_node_upload.status(), StatusCode::FORBIDDEN);

        // 4. Backup profile succeeds uploading to configured SSD folder and attaches to node 3
        let payload = b"iphone-photo-bytes-123".to_vec();
        let ok_upload = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/backup/upload")
                    .header("authorization", "Bearer jhm-backup-mock")
                    .header("x-jarvis-relative-path", "IMG_0001.JPG")
                    .header("x-jarvis-size", payload.len().to_string())
                    .body(Body::from(payload.clone()))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ok_upload.status(), StatusCode::OK);

        let ack_bytes = axum::body::to_bytes(ok_upload.into_body(), 1024 * 1024)
            .await
            .unwrap();
        let ack: UploadAckResponse = serde_json::from_slice(&ack_bytes).unwrap();
        assert!(ack.ok);
        assert_eq!(ack.size_bytes, payload.len() as u64);
        assert!(ack.attached_item_id.is_some());
        assert!(Path::new(&ack.saved_path).starts_with(&backup_dir));
        assert_eq!(fs::read(&ack.saved_path).unwrap(), payload);

        let _ = fs::remove_dir_all(&backup_dir);
        let _ = fs::remove_file(&db_path);
    }

    #[tokio::test]
    async fn p2p_fs_routes_enforce_whitelist_and_block_traversal_and_guest() {
        let (state, db_path) = setup_test_state().await;
        let base = std::env::temp_dir().join(format!("jarvis_p2p_fs_srv_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);

        let allowed_root = base.join("shared_drive");
        let outside_dir = base.join("private_drive");
        fs::create_dir_all(allowed_root.join("sub")).unwrap();
        fs::create_dir_all(&outside_dir).unwrap();

        let shared_file = allowed_root.join("sub").join("report.pdf");
        let secret_file = outside_dir.join("secrets.txt");
        fs::write(&shared_file, b"pdf-content").unwrap();
        fs::write(&secret_file, b"do-not-leak").unwrap();

        super::super::remote_fs::save_allowed_remote_roots(
            &state.db_pool,
            &[allowed_root.to_string_lossy().to_string()],
        )
        .await
        .unwrap();

        let app = build_router(state.clone());

        // Guest token blocked from P2P FS endpoints
        let guest_roots = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/p2p/fs/roots")
                    .header("authorization", "Bearer jhm-guest-mock")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_roots.status(), StatusCode::FORBIDDEN);

        // Peer pairing secret succeeds listing roots
        let roots_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/p2p/fs/roots")
                    .header("x-jarvis-secret", "test-secret-123")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(roots_resp.status(), StatusCode::OK);
        let roots_body: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(roots_resp.into_body(), 1024 * 1024)
                .await
                .unwrap(),
        )
        .unwrap();
        let resolved_root = roots_body["roots"][0]["path"].as_str().unwrap().to_string();

        // List inside whitelisted directory succeeds
        let list_resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/p2p/fs/list")
                    .header("x-jarvis-secret", "test-secret-123")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        serde_json::json!({ "path": format!("{}/sub", resolved_root) }).to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(list_resp.status(), StatusCode::OK);

        // Traversal & outside pull blocked with 403
        let traversal_pull = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/p2p/fs/pull")
                    .header("x-jarvis-secret", "test-secret-123")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        serde_json::json!({ "path": format!("{}/../private_drive/secrets.txt", resolved_root) })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(traversal_pull.status(), StatusCode::FORBIDDEN);

        // Valid pull inside whitelist succeeds with SHA-256 and bytes
        let ok_pull = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/p2p/fs/pull")
                    .header("x-jarvis-secret", "test-secret-123")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        serde_json::json!({ "path": format!("{}/sub/report.pdf", resolved_root) })
                            .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ok_pull.status(), StatusCode::OK);
        let pulled_bytes = axum::body::to_bytes(ok_pull.into_body(), 1024 * 1024)
            .await
            .unwrap();
        assert_eq!(&pulled_bytes[..], b"pdf-content");

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_file(&db_path);
    }

    #[tokio::test]
    async fn p2p_distributed_routes_enforce_admin_rbac_and_run_probe() {
        let (state, db_path) = setup_test_state().await;
        let app = build_router(state);

        // Guest token is forbidden from capabilities & tasks/run
        let guest_caps = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/p2p/capabilities")
                    .header("authorization", "Bearer jhm-guest-mock")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_caps.status(), StatusCode::FORBIDDEN);

        let guest_run = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/p2p/tasks/run")
                    .header("authorization", "Bearer jhm-guest-mock")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"taskKind":"system_probe"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(guest_run.status(), StatusCode::FORBIDDEN);

        // Pairing secret passes and runs system_probe cleanly
        let ok_caps = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/p2p/capabilities")
                    .header("x-jarvis-secret", "test-secret-123")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ok_caps.status(), StatusCode::OK);

        let ok_run = app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/p2p/tasks/run")
                    .header("x-jarvis-secret", "test-secret-123")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"taskKind":"system_probe"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ok_run.status(), StatusCode::OK);
        let body: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(ok_run.into_body(), 1024 * 1024)
                .await
                .unwrap(),
        )
        .unwrap();
        assert_eq!(body["ok"], true);
        assert_eq!(body["taskKind"], "system_probe");

        let _ = fs::remove_file(&db_path);
    }
}
