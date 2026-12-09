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
use tokio::sync::{broadcast, oneshot, Mutex, RwLock};

use crate::commands::device::get_device_info;
use crate::commands::memory::MemoryStore;
use crate::db::open_sqlite_pool;
use crate::system::monitor::HardwareMonitor;
use protocol::{DEFAULT_SERVER_PORT, DiscoveredPeer, MobileDropItemDto};

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionClientInfo {
    pub id: String,
    pub browser: String,
    pub version: String,
    pub connected_at: String,
    pub active_tab_title: Option<String>,
    pub active_tab_url: Option<String>,
    pub tabs_count: usize,
}

pub struct NetworkState {
    pub db_pool: SqlitePool,
    pub app_handle: Option<AppHandle>,
    pub port: u16,
    pub pairing_secret: RwLock<String>,
    pub mobile_pin: RwLock<String>,
    pub memory_store: Option<Arc<MemoryStore>>,
    pub mobile_drops: RwLock<Vec<MobileDropItemDto>>,
    pub discovered_peers: RwLock<HashMap<String, DiscoveredPeer>>,
    pub extension_clients: RwLock<HashMap<String, ExtensionClientInfo>>,
    pub pending_ext_requests: Mutex<HashMap<String, oneshot::Sender<Result<serde_json::Value, String>>>>,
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
            mobile_pin: RwLock::new(generate_mobile_pin()),
            memory_store: None,
            mobile_drops: RwLock::new(Vec::new()),
            discovered_peers: RwLock::new(HashMap::new()),
            extension_clients: RwLock::new(HashMap::new()),
            pending_ext_requests: Mutex::new(HashMap::new()),
            ws_tx,
            hardware_monitor: Arc::new(HardwareMonitor::new()),
        }
    }

    pub fn with_memory_store(mut self, store: Arc<MemoryStore>) -> Self {
        self.memory_store = Some(store);
        self
    }

    pub fn with_mobile_pin(mut self, pin: String) -> Self {
        self.mobile_pin = RwLock::new(pin);
        self
    }

    pub async fn get_pairing_secret(&self) -> String {
        self.pairing_secret.read().await.clone()
    }

    pub async fn set_pairing_secret(&self, secret: String) {
        let mut guard = self.pairing_secret.write().await;
        *guard = secret;
    }

    pub async fn get_mobile_pin(&self) -> String {
        self.mobile_pin.read().await.clone()
    }

    pub async fn set_mobile_pin(&self, pin: String) {
        let mut guard = self.mobile_pin.write().await;
        *guard = pin;
    }

    pub async fn push_mobile_drop(&self, item: MobileDropItemDto) {
        let mut guard = self.mobile_drops.write().await;
        guard.insert(0, item);
        if guard.len() > 50 {
            guard.truncate(50);
        }
    }

    pub async fn list_mobile_drops(&self) -> Vec<MobileDropItemDto> {
        self.mobile_drops.read().await.clone()
    }

    pub async fn get_mobile_drop(&self, id: &str) -> Option<MobileDropItemDto> {
        self.mobile_drops
            .read()
            .await
            .iter()
            .find(|item| item.id == id)
            .cloned()
    }

    pub fn emit_event<S: serde::Serialize + Clone>(&self, event: &str, payload: S) {
        if let Some(app) = &self.app_handle {
            let _ = app.emit(event, payload);
        }
    }

    pub fn broadcast_ws(&self, message: &str) {
        let _ = self.ws_tx.send(message.to_string());
    }

    pub async fn register_extension_client(&self, info: ExtensionClientInfo) {
        let mut guard = self.extension_clients.write().await;
        guard.insert(info.id.clone(), info);
    }

    pub async fn update_extension_client_state(
        &self,
        id: &str,
        browser: Option<String>,
        version: Option<String>,
        active_tab_title: Option<String>,
        active_tab_url: Option<String>,
        tabs_count: Option<usize>,
    ) {
        let mut guard = self.extension_clients.write().await;
        if let Some(entry) = guard.get_mut(id) {
            if let Some(b) = browser.filter(|s| !s.trim().is_empty()) {
                entry.browser = b;
            }
            if let Some(v) = version.filter(|s| !s.trim().is_empty()) {
                entry.version = v;
            }
            if active_tab_title.is_some() {
                entry.active_tab_title = active_tab_title;
            }
            if active_tab_url.is_some() {
                entry.active_tab_url = active_tab_url;
            }
            if let Some(cnt) = tabs_count {
                entry.tabs_count = cnt;
            }
        }
    }

    pub async fn unregister_extension_client(&self, id: &str) {
        let mut guard = self.extension_clients.write().await;
        guard.remove(id);
    }

    pub async fn list_extension_clients(&self) -> Vec<ExtensionClientInfo> {
        self.extension_clients.read().await.values().cloned().collect()
    }

    pub async fn resolve_extension_response(
        &self,
        request_id: &str,
        result: Result<serde_json::Value, String>,
    ) -> bool {
        let tx = {
            let mut guard = self.pending_ext_requests.lock().await;
            guard.remove(request_id)
        };
        if let Some(sender) = tx {
            let _ = sender.send(result);
            true
        } else {
            false
        }
    }

    pub async fn request_extension_command(
        &self,
        command: &str,
        args: serde_json::Value,
        target_browser: Option<&str>,
    ) -> Result<serde_json::Value, String> {
        let target_client = {
            let guard = self.extension_clients.read().await;
            if guard.is_empty() {
                return Err("Расширение JarvisHub не подключено в Google Chrome или Opera. Откройте браузер и убедитесь, что расширение подключено к хабу.".to_string());
            }
            let norm_target = target_browser
                .map(|s| s.trim().to_lowercase())
                .filter(|s| !s.is_empty() && s != "auto");
            if let Some(wanted) = norm_target {
                guard
                    .values()
                    .find(|c| c.browser.to_lowercase().contains(&wanted))
                    .cloned()
                    .ok_or_else(|| {
                        format!(
                            "Расширение для браузера '{}' сейчас не подключено.",
                            wanted
                        )
                    })?
            } else {
                guard.values().next().cloned().unwrap()
            }
        };

        let request_id = format!(
            "extreq-{}-{}",
            chrono::Utc::now().timestamp_millis(),
            rand::random::<u32>()
        );
        let (tx, rx) = oneshot::channel();
        {
            let mut pending = self.pending_ext_requests.lock().await;
            pending.insert(request_id.clone(), tx);
        }

        let payload = serde_json::json!({
            "type": "extension_command",
            "requestId": request_id,
            "targetClientId": target_client.id,
            "targetBrowser": target_client.browser,
            "command": command,
            "args": args,
        });
        let _ = self.ws_tx.send(payload.to_string());

        match tokio::time::timeout(std::time::Duration::from_secs(8), rx).await {
            Ok(Ok(res)) => res,
            Ok(Err(_)) => Err("Канал ответа расширения был закрыт.".to_string()),
            Err(_) => {
                let mut pending = self.pending_ext_requests.lock().await;
                pending.remove(&request_id);
                Err(format!(
                    "Таймаут выполнения команды '{}' в браузере {}.",
                    command, target_client.browser
                ))
            }
        }
    }
}

/// Generates a random 6-digit pairing PIN (`100000..=999999`) for LAN mobile quick-connect.
pub fn generate_mobile_pin() -> String {
    let mut bytes = [0u8; 4];
    rand::rng().fill_bytes(&mut bytes);
    let num = 100_000 + (u32::from_le_bytes(bytes) % 900_000);
    format!("{:06}", num)
}

/// Loads `mobile_pairing_pin` from `app_settings`, or creates and persists a 6-digit PIN on first run.
pub async fn load_or_create_mobile_pin(pool: &SqlitePool) -> String {
    let _ = sqlx::query(
        "CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    )
    .execute(pool)
    .await;

    let row: Result<Option<(String,)>, _> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'mobile_pairing_pin' LIMIT 1",
    )
    .fetch_optional(pool)
    .await;

    if let Ok(Some((pin,))) = row {
        let clean = pin.trim().to_string();
        if clean.len() == 6 && clean.chars().all(|c| c.is_ascii_digit()) {
            return clean;
        }
    }

    let generated = generate_mobile_pin();
    let _ = sqlx::query(
        "INSERT INTO app_settings (key, value) VALUES ('mobile_pairing_pin', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(&generated)
    .execute(pool)
    .await;
    generated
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

pub async fn load_preferred_server_port(pool: &SqlitePool) -> u16 {
    let row: Result<Option<(String,)>, _> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'http_server_port' LIMIT 1",
    )
    .fetch_optional(pool)
    .await;

    if let Ok(Some((raw,))) = row {
        if let Ok(parsed) = raw.trim().parse::<u16>() {
            if parsed > 0 {
                return parsed;
            }
        }
    }
    DEFAULT_SERVER_PORT
}

pub async fn init_and_start_network(
    app: AppHandle,
    db_path: PathBuf,
    memory_store: Option<Arc<MemoryStore>>,
) -> Result<Arc<NetworkState>, String> {
    let db_pool = open_sqlite_pool(&db_path).await?;
    let pairing_secret = load_or_create_pairing_secret(&db_pool).await;
    let mobile_pin = load_or_create_mobile_pin(&db_pool).await;
    rbac::ensure_default_admin_profile(&db_pool).await;
    let _ = remote_fs::load_or_init_allowed_remote_roots(&db_pool).await;

    let preferred_port = load_preferred_server_port(&db_pool).await;
    let (listener, actual_port) = server::bind_listener_with_fallback(preferred_port).await?;
    let _ = sqlx::query(
        "INSERT INTO app_settings (key, value) VALUES ('http_server_port', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(actual_port.to_string())
    .execute(&db_pool)
    .await;

    let mut raw_state = NetworkState::new(
        db_pool,
        Some(app),
        actual_port,
        pairing_secret,
    )
    .await
    .with_mobile_pin(mobile_pin);
    if let Some(store) = memory_store {
        raw_state = raw_state.with_memory_store(store);
    }
    let state = Arc::new(raw_state);

    let server_state = Arc::clone(&state);
    tauri::async_runtime::spawn(async move {
        if let Err(err) = server::run_server_with_listener(server_state, listener).await {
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
