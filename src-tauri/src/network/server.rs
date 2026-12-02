use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use axum::body::Body;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use chrono::Utc;
use futures_util::StreamExt;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;
use tokio_util::io::ReaderStream;
use walkdir::WalkDir;

use crate::commands::device::get_device_info;
use crate::db::default_transfer_dir;

use super::protocol::{
    build_node_path_map, compute_sha256_file, decode_header_value, encode_header_value,
    sanitize_relative_path, verify_sha256, ClipboardReceivedEvent, ClipboardRequest,
    DeviceTreeResponse, FolderFileEntry, FolderManifestResponse, PullRequest, TreeItemDto,
    TreeNodeDto, UploadAckResponse,
};
use super::{local_device_ping, NetworkState};

#[derive(Serialize)]
struct ErrorBody {
    error: String,
}

fn json_error(status: StatusCode, msg: impl Into<String>) -> Response {
    (status, Json(ErrorBody { error: msg.into() })).into_response()
}

pub fn build_router(state: Arc<NetworkState>) -> Router {
    Router::new()
        .route("/api/ping", get(handle_ping))
        .route("/api/tree", get(handle_tree))
        .route("/api/transfer/upload", post(handle_upload))
        .route("/api/transfer/pull", post(handle_pull))
        .route("/api/clipboard", post(handle_clipboard))
        .route("/ws", get(handle_ws))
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

async fn authorize(state: &NetworkState, headers: &HeaderMap) -> Result<(), Response> {
    let expected = state.get_pairing_secret().await;
    if expected.trim().is_empty() {
        return Ok(());
    }

    let header_secret = headers
        .get("x-jarvis-secret")
        .and_then(|v| v.to_str().ok())
        .map(str::trim);

    let bearer_secret = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .map(str::trim);

    if header_secret == Some(expected.as_str()) || bearer_secret == Some(expected.as_str()) {
        Ok(())
    } else {
        Err(json_error(
            StatusCode::UNAUTHORIZED,
            "Неверный или отсутствует pairing_secret (x-jarvis-secret)",
        ))
    }
}

async fn handle_ping(State(state): State<Arc<NetworkState>>) -> Response {
    let requires_pairing = !state.get_pairing_secret().await.trim().is_empty();
    Json(local_device_ping(state.port, requires_pairing)).into_response()
}

async fn handle_tree(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
) -> Response {
    if let Err(resp) = authorize(&state, &headers).await {
        return resp;
    }

    match query_local_tree(&state).await {
        Ok(tree) => Json(tree).into_response(),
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

async fn handle_upload(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    if let Err(resp) = authorize(&state, &headers).await {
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

async fn handle_pull(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    Json(req): Json<PullRequest>,
) -> Response {
    if let Err(resp) = authorize(&state, &headers).await {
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
    if mode == "manifest" || target.is_dir() && mode != "file" {
        let manifest = match build_manifest(&target) {
            Ok(m) => m,
            Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e),
        };
        return Json(manifest).into_response();
    }

    if target.is_dir() {
        let manifest = match build_manifest(&target) {
            Ok(m) => m,
            Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e),
        };
        return Json(manifest).into_response();
    }

    let (sha256, size_bytes) = match compute_sha256_file(&target) {
        Ok(res) => res,
        Err(e) => return json_error(StatusCode::INTERNAL_SERVER_ERROR, e),
    };

    let file = match tokio::fs::File::open(&target).await {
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
    if let Err(resp) = authorize(&state, &headers).await {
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

async fn handle_ws(
    State(state): State<Arc<NetworkState>>,
    headers: HeaderMap,
    ws: WebSocketUpgrade,
) -> Response {
    if let Err(resp) = authorize(&state, &headers).await {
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
        let db_path = std::env::temp_dir().join(format!(
            "jarvishub_net_test_{}_{}.db",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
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

        sqlx::query("INSERT INTO nodes (id, parent_id, title, icon, sort_order) VALUES (1, NULL, 'IT', 'cpu', 0), (2, 1, 'Проекты', 'folder-git-2', 0)")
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

        // /api/ping is open
        let ping_resp = app
            .clone()
            .oneshot(Request::builder().uri("/api/ping").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(ping_resp.status(), StatusCode::OK);

        // /api/tree requires pairing_secret
        let unauth_resp = app
            .clone()
            .oneshot(Request::builder().uri("/api/tree").body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(unauth_resp.status(), StatusCode::UNAUTHORIZED);

        // /api/tree with x-jarvis-secret succeeds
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
        assert_eq!(tree.nodes.len(), 2);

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

        // Bad SHA-256 must fail with 422 and NOT leave file on disk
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

        // Valid upload succeeds, creates nested dir, verifies SHA-256, and attaches item to node 2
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
        assert_eq!(
            std::fs::read(target_dir.join("docs").join("Отчёт.txt")).unwrap(),
            payload
        );

        // Pull the uploaded file back via POST /api/transfer/pull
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
        assert_eq!(
            pull_resp.headers().get("x-jarvis-sha256").unwrap().to_str().unwrap(),
            digest
        );
        let pulled_bytes = axum::body::to_bytes(pull_resp.into_body(), 1024 * 1024)
            .await
            .unwrap();
        assert_eq!(pulled_bytes.as_ref(), payload);

        let _ = std::fs::remove_dir_all(&target_dir);
        let _ = std::fs::remove_file(&db_path);
    }
}
