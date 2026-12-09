use std::fs;
use std::path::PathBuf;
use std::str::FromStr;

use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{Migration, MigrationKind};

const DB_FILENAME: &str = "jarvishub.db";

/// Ensures the OS-native `app_data_dir` exists and returns the path to `jarvishub.db`.
pub fn resolve_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Не удалось определить app_data_dir: {}", e))?;

    fs::create_dir_all(&data_dir).map_err(|e| {
        format!(
            "Не удалось создать директорию данных '{}': {}",
            data_dir.display(),
            e
        )
    })?;

    Ok(data_dir.join(DB_FILENAME))
}

/// Builds a SQLite connection URL pointing to `jarvishub.db` inside `app_data_dir`.
pub fn build_sqlite_url(app: &AppHandle) -> Result<String, String> {
    let db_path = resolve_db_path(app)?;
    Ok(format!("sqlite:{}", db_path.to_string_lossy()))
}

/// Returns the default local transfer directory (`~/Desktop/JarvisTransfer` or Windows Desktop).
pub fn default_transfer_dir() -> PathBuf {
    let base = dirs::desktop_dir()
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join("JarvisTransfer")
}

/// Returns the default P2P File Drop directory (`~/Downloads/JarvisDrop`).
pub fn default_jarvis_drop_dir() -> PathBuf {
    let base = dirs::download_dir()
        .or_else(dirs::desktop_dir)
        .or_else(dirs::home_dir)
        .unwrap_or_else(std::env::temp_dir);
    base.join("JarvisDrop")
}

/// Opens a shared Tokio/SQLx SQLite pool with WAL mode and busy timeout for the Rust network layer.
pub async fn open_sqlite_pool(db_path: &PathBuf) -> Result<SqlitePool, String> {
    let opts = SqliteConnectOptions::from_str(&format!("sqlite:{}", db_path.to_string_lossy()))
        .map_err(|e| format!("Некорректный путь к БД: {}", e))?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true)
        .busy_timeout(std::time::Duration::from_secs(5));

    SqlitePoolOptions::new()
        .max_connections(5)
        .connect_with(opts)
        .await
        .map_err(|e| format!("Не удалось открыть SQLite pool: {}", e))
}

#[tauri::command]
pub fn get_db_url(app: AppHandle) -> Result<String, String> {
    build_sqlite_url(&app)
}

#[tauri::command]
pub fn get_default_transfer_dir() -> String {
    default_transfer_dir().to_string_lossy().to_string()
}

#[tauri::command]
pub fn get_default_drop_dir() -> String {
    default_jarvis_drop_dir().to_string_lossy().to_string()
}

/// Returns SQLite schema migrations for `jarvishub.db`.
pub fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "create_nodes_and_items_tables",
            sql: r#"
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS nodes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                parent_id INTEGER NULL REFERENCES nodes(id) ON DELETE CASCADE,
                title TEXT NOT NULL,
                icon TEXT NOT NULL DEFAULT 'folder',
                sort_order INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_nodes_parent_id ON nodes(parent_id);

            CREATE TABLE IF NOT EXISTS items (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                node_id INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
                name TEXT NOT NULL,
                physical_path TEXT NOT NULL,
                item_type TEXT NOT NULL CHECK (item_type IN ('file', 'folder')),
                device_name TEXT NOT NULL,
                tags TEXT NOT NULL DEFAULT '[]',
                notes TEXT NOT NULL DEFAULT '',
                is_pinned INTEGER NOT NULL DEFAULT 0,
                added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_items_node_id ON items(node_id);
            CREATE INDEX IF NOT EXISTS idx_items_physical_path ON items(physical_path);
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_peers_and_remote_cache_tables",
            sql: r#"
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS peers (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                device_name TEXT NOT NULL,
                os TEXT NOT NULL DEFAULT 'windows',
                last_ip TEXT NOT NULL,
                port INTEGER NOT NULL DEFAULT 47821,
                pairing_secret TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('online', 'offline')),
                last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                UNIQUE(last_ip, port)
            );

            CREATE TABLE IF NOT EXISTS remote_items_cache (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                peer_id INTEGER NOT NULL REFERENCES peers(id) ON DELETE CASCADE,
                remote_item_id INTEGER NOT NULL,
                node_path TEXT NOT NULL,
                name TEXT NOT NULL,
                physical_path TEXT NOT NULL,
                item_type TEXT NOT NULL CHECK (item_type IN ('file', 'folder')),
                size_bytes INTEGER NULL,
                tags TEXT NOT NULL DEFAULT '[]',
                notes TEXT NOT NULL DEFAULT '',
                synced_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_remote_cache_peer_id ON remote_items_cache(peer_id);

            CREATE TABLE IF NOT EXISTS app_settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "create_jarvis_messages_table",
            sql: r#"
            CREATE TABLE IF NOT EXISTS jarvis_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'system')),
                content TEXT NOT NULL,
                tool_calls_json TEXT NULL,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_jarvis_messages_created_at ON jarvis_messages(created_at);
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "add_peer_mac_and_access_profiles",
            sql: r#"
            ALTER TABLE peers ADD COLUMN mac_address TEXT NULL;

            CREATE TABLE IF NOT EXISTS access_profiles (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('admin', 'guest')),
                token TEXT NOT NULL UNIQUE,
                allowed_node_ids_json TEXT NOT NULL DEFAULT '[]',
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                last_used_at TEXT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_access_profiles_token ON access_profiles(token);
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "create_projects_crm_table",
            sql: r#"
            CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'development', 'mvp', 'production')),
                stack TEXT NOT NULL DEFAULT '',
                local_path TEXT NULL,
                node_id INTEGER NULL REFERENCES nodes(id) ON DELETE SET NULL,
                github_url TEXT NULL,
                deploy_url TEXT NULL,
                dev_command TEXT NULL,
                tasks_json TEXT NOT NULL DEFAULT '[]',
                priority INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_projects_status ON projects(status);
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "add_backup_role_and_target_dir_to_access_profiles",
            sql: r#"
            PRAGMA foreign_keys = OFF;

            CREATE TABLE access_profiles_v6 (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                role TEXT NOT NULL CHECK (role IN ('admin', 'guest', 'backup')),
                token TEXT NOT NULL UNIQUE,
                allowed_node_ids_json TEXT NOT NULL DEFAULT '[]',
                target_dir TEXT NULL,
                is_active INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                last_used_at TEXT NULL
            );

            INSERT INTO access_profiles_v6 (id, name, role, token, allowed_node_ids_json, target_dir, is_active, created_at, last_used_at)
            SELECT id, name, role, token, allowed_node_ids_json, NULL, is_active, created_at, last_used_at FROM access_profiles;

            DROP TABLE access_profiles;
            ALTER TABLE access_profiles_v6 RENAME TO access_profiles;
            CREATE INDEX IF NOT EXISTS idx_access_profiles_token ON access_profiles(token);

            PRAGMA foreign_keys = ON;
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "add_attachment_json_to_jarvis_messages",
            sql: r#"
            ALTER TABLE jarvis_messages ADD COLUMN attachment_json TEXT NULL;
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "create_jarvis_skills_table",
            sql: r#"
            CREATE TABLE IF NOT EXISTS jarvis_skills (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                kind TEXT NOT NULL CHECK (kind IN ('skill', 'rule')),
                trigger_hint TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_jarvis_skills_enabled ON jarvis_skills(enabled);
        "#,
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "create_jarvis_jobs_and_runs_tables",
            sql: r#"
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS jarvis_jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                job_kind TEXT NOT NULL CHECK (job_kind IN ('url_monitor', 'spider_audit', 'distributed_task')),
                target_node TEXT NOT NULL DEFAULT 'local',
                config_json TEXT NOT NULL DEFAULT '{}',
                interval_minutes INTEGER NOT NULL DEFAULT 60,
                enabled INTEGER NOT NULL DEFAULT 1,
                last_run_at TEXT NULL,
                next_run_at TEXT NULL,
                last_status TEXT NOT NULL DEFAULT 'idle' CHECK (last_status IN ('idle', 'running', 'ok', 'error')),
                last_summary TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE TABLE IF NOT EXISTS jarvis_job_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id INTEGER NOT NULL REFERENCES jarvis_jobs(id) ON DELETE CASCADE,
                status TEXT NOT NULL CHECK (status IN ('ok', 'error')),
                target_node TEXT NOT NULL DEFAULT 'local',
                summary TEXT NOT NULL DEFAULT '',
                report_text TEXT NOT NULL DEFAULT '',
                duration_ms INTEGER NOT NULL DEFAULT 0,
                ran_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            );

            CREATE INDEX IF NOT EXISTS idx_jarvis_jobs_enabled ON jarvis_jobs(enabled);
            CREATE INDEX IF NOT EXISTS idx_jarvis_job_runs_job_id ON jarvis_job_runs(job_id, ran_at DESC);
        "#,
            kind: MigrationKind::Up,
        },
    ]
}
