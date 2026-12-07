pub mod client;
pub mod discovery;
pub mod distributed;
pub mod mobile_ui;
pub mod protocol;
pub mod rbac;
pub mod remote_fs;
pub mod server;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;

use rand::RngCore;
use sqlx::SqlitePool;
use tauri::{AppHandle, Emitter};
use tokio::sync::{broadcast, RwLock};

use crate::commands::device::get_device_info;
use crate::db::open_sqlite_pool;
use crate::system::monitor::HardwareMonitor;
use protocol::{DEFAULT_SERVER_PORT, DiscoveredPeer};

pub struct NetworkState {
    pub db_pool: SqlitePool,
    pub app_handle: Option<AppHandle>,
    pub port: u16,
    pub pairing_secret: RwLock<String>,
    pub discovered_peers: RwLock<HashMap<String, DiscoveredPeer>>,
    pub ws_tx: broadcast::Sender<String>,
    pub hardware_monitor: Arc<HardwareMonitor>,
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
            hardware_monitor: Arc::new(HardwareMonitor::new()),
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

/// Generates a 128-bit cryptographically secure pairing secret (`jh-<32 hex chars>`).
pub fn generate_pairing_secret() -> String {
    let mut bytes = [0u8; 16];
    rand::rng().fill_bytes(&mut bytes);
    format!("jh-{}", hex::encode(bytes))
}

/// Loads `pairing_secret` from `app_settings`, or generates and persists a random CSPRNG secret on first run.
pub async fn load_or_create_pairing_secret(pool: &SqlitePool) -> String {
    let _ = sqlx::query(
        "CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    )
    .execute(pool)
    .await;

    let row: Result<Option<(String,)>, _> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'pairing_secret' LIMIT 1",
    )
    .fetch_optional(pool)
    .await;

    if let Ok(Some((secret,))) = row {
        if !secret.trim().is_empty() {
            return secret;
        }
    }

    let generated = generate_pairing_secret();
    let _ = sqlx::query(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('pairing_secret', ?1)",
    )
    .bind(&generated)
    .execute(pool)
    .await;

    let recheck: Result<Option<(String,)>, _> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'pairing_secret' LIMIT 1",
    )
    .fetch_optional(pool)
    .await;

    match recheck {
        Ok(Some((secret,))) if !secret.trim().is_empty() => secret,
        _ => generated,
    }
}

pub async fn init_and_start_network(
    app: AppHandle,
    db_path: PathBuf,
) -> Result<Arc<NetworkState>, String> {
    let db_pool = open_sqlite_pool(&db_path).await?;
    let pairing_secret = load_or_create_pairing_secret(&db_pool).await;
    rbac::ensure_default_admin_profile(&db_pool).await;
    let _ = remote_fs::load_or_init_allowed_remote_roots(&db_pool).await;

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

    let jobs_state = Arc::clone(&state);
    tauri::async_runtime::spawn(async move {
        crate::commands::jobs::run_jobs_scheduler_loop(jobs_state).await;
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_sqlite_pool;

    #[test]
    fn generated_pairing_secrets_are_unique_and_hex_formatted() {
        let s1 = generate_pairing_secret();
        let s2 = generate_pairing_secret();
        assert!(s1.starts_with("jh-"));
        assert_eq!(s1.len(), 35);
        assert_ne!(s1, s2);
    }

    #[tokio::test]
    async fn pairing_secret_persists_in_app_settings_on_first_run() {
        let db_path = std::env::temp_dir().join(format!(
            "jarvis_secret_test_{}.db",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&db_path);
        let pool = open_sqlite_pool(&db_path).await.unwrap();

        let first = load_or_create_pairing_secret(&pool).await;
        let second = load_or_create_pairing_secret(&pool).await;
        assert!(first.starts_with("jh-"));
        assert_eq!(first, second);

        let _ = std::fs::remove_file(&db_path);
    }
}
