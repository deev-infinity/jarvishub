use std::fs;
use std::path::PathBuf;

use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{Migration, MigrationKind};

const DB_FILENAME: &str = "jarvishub.db";

/// Ensures the OS-native `app_data_dir` exists and returns the path to `jarvishub.db`.
pub fn resolve_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Не удалось определить app_data_dir: {}", e))?;

    fs::create_dir_all(&data_dir)
        .map_err(|e| format!("Не удалось создать директорию данных '{}': {}", data_dir.display(), e))?;

    Ok(data_dir.join(DB_FILENAME))
}

/// Builds a SQLite connection URL pointing to `jarvishub.db` inside `app_data_dir`.
pub fn build_sqlite_url(app: &AppHandle) -> Result<String, String> {
    let db_path = resolve_db_path(app)?;
    Ok(format!("sqlite:{}", db_path.to_string_lossy()))
}

#[tauri::command]
pub fn get_db_url(app: AppHandle) -> Result<String, String> {
    build_sqlite_url(&app)
}

/// Returns SQLite schema migrations for `jarvishub.db`.
pub fn migrations() -> Vec<Migration> {
    vec![Migration {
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
    }]
}
