pub mod client;
pub mod discovery;
pub mod protocol;
pub mod server;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use sqlx::SqlitePool;
use tauri::{AppHandle, Emitter};
use tokio::sync::{broadcast, RwLock};

use crate::commands::device::get_device_info;
use crate::db::{open_sqlite_pool, DEFAULT_PAIRING_SECRET};
use protocol::{DEFAULT_SERVER_PORT, DiscoveredPeer};

pub struct NetworkState {
    pub db_pool: SqlitePool,
    pub app_handle: Option<AppHandle>,
    pub port: u16,
    pub pairing_secret: RwLock<String>,
    pub discovered_peers: RwLock<HashMap<String, DiscoveredPeer>>,
    pub ws_tx: broadcast::Sender<String>,
}

impl NetworkState {
    pub async fn new(
        db_pool: SqlitePool,
        app_handle: Option<AppHandle>,
        port: u16,
        pairing_secret: String,
    ) -> Self {
        let (ws_tx, _) = broadcast::channel(64);
        Self {
            db_pool,
            app_handle,
            port,
            pairing_secret: RwLock::new(pairing_secret),
            discovered_peers: RwLock::new(HashMap::new()),
            ws_tx,
        }
    }

    pub async fn get_pairing_secret(&self) -> String {
        self.pairing_secret.read().await.clone()
    }

    pub async fn set_pairing_secret(&self, secret: String) {
        let mut guard = self.pairing_secret.write().await;
        *guard = secret;
    }

    pub fn emit_event<S: serde::Serialize + Clone>(&self, event: &str, payload: S) {
        if let Some(app) = &self.app_handle {
            let _ = app.emit(event, payload);
        }
    }

    pub fn broadcast_ws(&self, message: &str) {
        let _ = self.ws_tx.send(message.to_string());
    }
}

pub async fn load_pairing_secret_from_db(pool: &SqlitePool) -> String {
    let row: Result<Option<(String,)>, _> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'pairing_secret' LIMIT 1",
    )
    .fetch_optional(pool)
    .await;

    match row {
        Ok(Some((secret,))) if !secret.trim().is_empty() => secret,
        _ => DEFAULT_PAIRING_SECRET.to_string(),
    }
}

pub async fn init_and_start_network(
    app: AppHandle,
    db_path: PathBuf,
) -> Result<Arc<NetworkState>, String> {
    let db_pool = open_sqlite_pool(&db_path).await?;
    let pairing_secret = load_pairing_secret_from_db(&db_pool).await;
    let state = Arc::new(
        NetworkState::new(
            db_pool,
            Some(app),
            DEFAULT_SERVER_PORT,
            pairing_secret,
        )
        .await,
    );

    let server_state = Arc::clone(&state);
    tauri::async_runtime::spawn(async move {
        if let Err(err) = server::run_server(server_state).await {
            eprintln!("[JarvisHub Network] HTTP server error: {}", err);
        }
    });

    let discovery_state = Arc::clone(&state);
    tauri::async_runtime::spawn(async move {
        discovery::run_discovery_loop(discovery_state).await;
    });

    let monitor_state = Arc::clone(&state);
    tauri::async_runtime::spawn(async move {
        client::run_peer_monitor_loop(monitor_state).await;
    });

    Ok(state)
}

pub fn local_device_ping(port: u16, requires_pairing: bool) -> protocol::PingResponse {
    let info = get_device_info().unwrap_or_else(|_| crate::models::DeviceInfo {
        hostname: "Jarvis-Node".to_string(),
        os: std::env::consts::OS.to_string(),
        local_ip: "127.0.0.1".to_string(),
    });

    protocol::PingResponse {
        hostname: info.hostname,
        os: info.os,
        ip: info.local_ip,
        port,
        version: protocol::API_VERSION.to_string(),
        requires_pairing,
    }
}
