use std::path::{Path, PathBuf};
use std::str::FromStr;
use std::sync::Arc;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager, State};

const MEMORY_DB_FILENAME: &str = "jarvis_memory.db";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JarvisMemoryRecord {
    pub id: i64,
    pub category: String,
    pub memory_key: String,
    pub content: String,
    pub confidence: f64,
    pub usage_count: i64,
    pub created_at: String,
    pub updated_at: String,
}

pub struct MemoryStore {
    pub pool: SqlitePool,
}

pub fn resolve_memory_db_path(app: &AppHandle) -> Result<PathBuf, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Не удалось определить app_data_dir: {}", e))?;
    std::fs::create_dir_all(&data_dir)
        .map_err(|e| format!("Не удалось создать папку данных: {}", e))?;
    Ok(data_dir.join(MEMORY_DB_FILENAME))
}

pub async fn init_memory_store_at_path(db_path: &Path) -> Result<MemoryStore, String> {
    if let Some(parent) = db_path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Не удалось создать папку памяти '{}': {}", parent.display(), e))?;
    }

    let opts = SqliteConnectOptions::from_str(&format!("sqlite:{}", db_path.to_string_lossy()))
        .map_err(|e| format!("Некорректный путь jarvis_memory.db: {}", e))?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .busy_timeout(std::time::Duration::from_secs(5));

    let pool = SqlitePoolOptions::new()
        .max_connections(4)
        .connect_with(opts)
        .await
        .map_err(|e| format!("Не удалось открыть jarvis_memory.db: {}", e))?;

    sqlx::query(
        r#"
        CREATE TABLE IF NOT EXISTS memories (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL CHECK (category IN ('fact', 'preference', 'project_path', 'app_habit', 'command_pattern')),
            memory_key TEXT NOT NULL UNIQUE,
            content TEXT NOT NULL,
            confidence REAL NOT NULL DEFAULT 1.0,
            usage_count INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_memories_category ON memories(category);
        CREATE INDEX IF NOT EXISTS idx_memories_usage ON memories(usage_count DESC, updated_at DESC);
        "#,
    )
    .execute(&pool)
    .await
    .map_err(|e| format!("Ошибка инициализации таблицы memories: {}", e))?;

    Ok(MemoryStore { pool })
}

pub fn normalize_memory_category(raw: &str) -> &'static str {
    match raw.trim().to_lowercase().as_str() {
        "preference" | "pref" | "предпочтение" => "preference",
        "project_path" | "path" | "project" | "путь" => "project_path",
        "app_habit" | "app" | "приложение" => "app_habit",
        "command_pattern" | "command" | "команда" => "command_pattern",
        _ => "fact",
    }
}

pub fn sanitize_memory_key(raw: &str) -> String {
    let cleaned: String = raw
        .trim()
        .to_lowercase()
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '_' || c == '-' || c == '.' || c == ':' {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('_').to_string();
    if trimmed.is_empty() {
        format!("mem_{}", Utc::now().timestamp_millis())
    } else {
        trimmed.chars().take(120).collect()
    }
}

pub async fn upsert_memory_in_pool(
    pool: &SqlitePool,
    category: &str,
    memory_key: &str,
    content: &str,
    confidence: f64,
) -> Result<JarvisMemoryRecord, String> {
    let cat = normalize_memory_category(category);
    let key = sanitize_memory_key(memory_key);
    let clean_content = content.trim().to_string();
    if clean_content.is_empty() {
        return Err("Содержимое памяти не может быть пустым.".to_string());
    }
    let now = Utc::now().to_rfc3339();
    let clamped_conf = confidence.clamp(0.1, 1.0);

    sqlx::query(
        r#"
        INSERT INTO memories (category, memory_key, content, confidence, usage_count, created_at, updated_at)
        VALUES (?1, ?2, ?3, ?4, 1, ?5, ?5)
        ON CONFLICT(memory_key) DO UPDATE SET
            category = excluded.category,
            content = excluded.content,
            confidence = MAX(memories.confidence, excluded.confidence),
            usage_count = memories.usage_count + 1,
            updated_at = excluded.updated_at
        "#,
    )
    .bind(cat)
    .bind(&key)
    .bind(&clean_content)
    .bind(clamped_conf)
    .bind(&now)
    .execute(pool)
    .await
    .map_err(|e| format!("Ошибка записи памяти: {}", e))?;

    let row: (i64, String, String, String, f64, i64, String, String) = sqlx::query_as(
        "SELECT id, category, memory_key, content, confidence, usage_count, created_at, updated_at FROM memories WHERE memory_key = ?1 LIMIT 1",
    )
    .bind(&key)
    .fetch_one(pool)
    .await
    .map_err(|e| format!("Ошибка чтения сохранённой памяти: {}", e))?;

    Ok(JarvisMemoryRecord {
        id: row.0,
        category: row.1,
        memory_key: row.2,
        content: row.3,
        confidence: row.4,
        usage_count: row.5,
        created_at: row.6,
        updated_at: row.7,
    })
}

pub async fn list_memories_from_pool(
    pool: &SqlitePool,
    category: Option<&str>,
    limit: i64,
) -> Result<Vec<JarvisMemoryRecord>, String> {
    let capped = limit.clamp(1, 200);
    let rows: Vec<(i64, String, String, String, f64, i64, String, String)> =
        if let Some(cat_raw) = category.filter(|s| !s.trim().is_empty()) {
            let cat = normalize_memory_category(cat_raw);
            sqlx::query_as(
                "SELECT id, category, memory_key, content, confidence, usage_count, created_at, updated_at FROM memories WHERE category = ?1 ORDER BY usage_count DESC, updated_at DESC LIMIT ?2",
            )
            .bind(cat)
            .bind(capped)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Ошибка чтения памяти: {}", e))?
        } else {
            sqlx::query_as(
                "SELECT id, category, memory_key, content, confidence, usage_count, created_at, updated_at FROM memories ORDER BY usage_count DESC, updated_at DESC LIMIT ?1",
            )
            .bind(capped)
            .fetch_all(pool)
            .await
            .map_err(|e| format!("Ошибка чтения памяти: {}", e))?
        };

    Ok(rows
        .into_iter()
        .map(|r| JarvisMemoryRecord {
            id: r.0,
            category: r.1,
            memory_key: r.2,
            content: r.3,
            confidence: r.4,
            usage_count: r.5,
            created_at: r.6,
            updated_at: r.7,
        })
        .collect())
}

pub async fn search_memories_in_pool(
    pool: &SqlitePool,
    query: &str,
    limit: i64,
) -> Result<Vec<JarvisMemoryRecord>, String> {
    let q = query.trim().to_lowercase();
    let all = list_memories_from_pool(pool, None, 200).await?;
    if q.is_empty() {
        return Ok(all.into_iter().take(limit.clamp(1, 50) as usize).collect());
    }
    let words: Vec<&str> = q.split_whitespace().filter(|w| w.len() >= 2).collect();
    let mut scored: Vec<(usize, JarvisMemoryRecord)> = all
        .into_iter()
        .filter_map(|m| {
            let blob = format!("{} {} {}", m.category, m.memory_key, m.content).to_lowercase();
            let hits = if words.is_empty() {
                usize::from(blob.contains(&q))
            } else {
                words.iter().filter(|w| blob.contains(**w)).count()
            };
            if hits > 0 {
                Some((hits, m))
            } else {
                None
            }
        })
        .collect();
    scored.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.usage_count.cmp(&a.1.usage_count))
    });
    Ok(scored
        .into_iter()
        .take(limit.clamp(1, 50) as usize)
        .map(|(_, m)| m)
        .collect())
}

pub async fn forget_memory_in_pool(pool: &SqlitePool, id_or_key: &str) -> Result<bool, String> {
    let trimmed = id_or_key.trim();
    if let Ok(num_id) = trimmed.parse::<i64>() {
        let res = sqlx::query("DELETE FROM memories WHERE id = ?1")
            .bind(num_id)
            .execute(pool)
            .await
            .map_err(|e| format!("Ошибка удаления памяти: {}", e))?;
        return Ok(res.rows_affected() > 0);
    }
    let key = sanitize_memory_key(trimmed);
    let res = sqlx::query("DELETE FROM memories WHERE memory_key = ?1")
        .bind(&key)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка удаления памяти: {}", e))?;
    Ok(res.rows_affected() > 0)
}

#[tauri::command]
pub async fn memory_remember(
    store: State<'_, Arc<MemoryStore>>,
    category: String,
    key: String,
    content: String,
    confidence: Option<f64>,
) -> Result<JarvisMemoryRecord, String> {
    upsert_memory_in_pool(
        &store.pool,
        &category,
        &key,
        &content,
        confidence.unwrap_or(1.0),
    )
    .await
}

#[tauri::command]
pub async fn memory_list(
    store: State<'_, Arc<MemoryStore>>,
    category: Option<String>,
    limit: Option<i64>,
) -> Result<Vec<JarvisMemoryRecord>, String> {
    list_memories_from_pool(&store.pool, category.as_deref(), limit.unwrap_or(60)).await
}

#[tauri::command]
pub async fn memory_search(
    store: State<'_, Arc<MemoryStore>>,
    query: String,
    limit: Option<i64>,
) -> Result<Vec<JarvisMemoryRecord>, String> {
    search_memories_in_pool(&store.pool, &query, limit.unwrap_or(15)).await
}

#[tauri::command]
pub async fn memory_forget(
    store: State<'_, Arc<MemoryStore>>,
    id_or_key: String,
) -> Result<bool, String> {
    forget_memory_in_pool(&store.pool, &id_or_key).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn memory_db_persists_deduplicates_searches_and_forgets() {
        let path = std::env::temp_dir().join(format!(
            "jarvis_memory_unit_{}.db",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let store = init_memory_store_at_path(&path)
            .await
            .expect("memory db should init");

        let m1 = upsert_memory_in_pool(
            &store.pool,
            "fact",
            "user_editor_pref",
            "Пользователь предпочитает Cursor для Rust и TypeScript",
            0.9,
        )
        .await
        .unwrap();
        assert_eq!(m1.usage_count, 1);

        let m2 = upsert_memory_in_pool(
            &store.pool,
            "preference",
            "user_editor_pref",
            "Пользователь предпочитает Cursor и тёмную тему",
            1.0,
        )
        .await
        .unwrap();
        assert_eq!(m2.usage_count, 2);
        assert_eq!(m2.category, "preference");

        let hits = search_memories_in_pool(&store.pool, "Cursor", 10)
            .await
            .unwrap();
        assert_eq!(hits.len(), 1);
        assert!(hits[0].content.contains("Cursor"));

        let removed = forget_memory_in_pool(&store.pool, &m2.id.to_string())
            .await
            .unwrap();
        assert!(removed);

        let _ = std::fs::remove_file(&path);
    }
}
