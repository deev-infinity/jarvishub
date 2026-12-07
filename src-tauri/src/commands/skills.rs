use std::sync::Arc;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::State;

use crate::network::NetworkState;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JarvisSkillDto {
    pub id: i64,
    pub title: String,
    pub kind: String,
    pub trigger_hint: String,
    pub content: String,
    pub enabled: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertJarvisSkillInput {
    pub id: Option<i64>,
    pub title: String,
    pub kind: Option<String>,
    pub trigger_hint: Option<String>,
    pub content: String,
    pub enabled: Option<bool>,
}

pub fn normalize_skill_kind(raw: Option<&str>) -> Result<String, String> {
    let clean = raw.unwrap_or("skill").trim().to_lowercase();
    match clean.as_str() {
        "skill" | "rule" => Ok(clean),
        other => Err(format!(
            "Некорректный тип навыка '{}'. Допустимы: 'skill' или 'rule'.",
            other
        )),
    }
}

pub async fn list_jarvis_skills_from_pool(
    pool: &SqlitePool,
) -> Result<Vec<JarvisSkillDto>, String> {
    let rows: Vec<(i64, String, String, String, String, i64, String, String)> = sqlx::query_as(
        "SELECT id, title, kind, trigger_hint, content, enabled, created_at, updated_at
         FROM jarvis_skills
         ORDER BY enabled DESC, updated_at DESC, id DESC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Ошибка чтения таблицы jarvis_skills: {}", e))?;

    Ok(rows
        .into_iter()
        .map(
            |(id, title, kind, trigger_hint, content, enabled, created_at, updated_at)| {
                JarvisSkillDto {
                    id,
                    title,
                    kind,
                    trigger_hint,
                    content,
                    enabled: enabled != 0,
                    created_at,
                    updated_at,
                }
            },
        )
        .collect())
}

pub async fn upsert_jarvis_skill_in_pool(
    pool: &SqlitePool,
    input: UpsertJarvisSkillInput,
) -> Result<JarvisSkillDto, String> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err("Название навыка или правила не может быть пустым.".to_string());
    }
    let content = input.content.trim().to_string();
    if content.is_empty() {
        return Err("Текст инструкции навыка или правила не может быть пустым.".to_string());
    }
    let kind = normalize_skill_kind(input.kind.as_deref())?;
    let trigger_hint = input.trigger_hint.unwrap_or_default().trim().to_string();
    let enabled = input.enabled.unwrap_or(true);
    let now = Utc::now().to_rfc3339();

    if let Some(existing_id) = input.id {
        let res = sqlx::query(
            "UPDATE jarvis_skills
             SET title = ?1, kind = ?2, trigger_hint = ?3, content = ?4, enabled = ?5, updated_at = ?6
             WHERE id = ?7",
        )
        .bind(&title)
        .bind(&kind)
        .bind(&trigger_hint)
        .bind(&content)
        .bind(if enabled { 1i64 } else { 0i64 })
        .bind(&now)
        .bind(existing_id)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка обновления навыка: {}", e))?;

        if res.rows_affected() == 0 {
            return Err(format!("Навык с id={} не найден", existing_id));
        }

        let created_at: String =
            sqlx::query_scalar("SELECT created_at FROM jarvis_skills WHERE id = ?1")
                .bind(existing_id)
                .fetch_optional(pool)
                .await
                .ok()
                .flatten()
                .unwrap_or_else(|| now.clone());

        Ok(JarvisSkillDto {
            id: existing_id,
            title,
            kind,
            trigger_hint,
            content,
            enabled,
            created_at,
            updated_at: now,
        })
    } else {
        let res = sqlx::query(
            "INSERT INTO jarvis_skills (title, kind, trigger_hint, content, enabled, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        )
        .bind(&title)
        .bind(&kind)
        .bind(&trigger_hint)
        .bind(&content)
        .bind(if enabled { 1i64 } else { 0i64 })
        .bind(&now)
        .bind(&now)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка сохранения навыка: {}", e))?;

        Ok(JarvisSkillDto {
            id: res.last_insert_rowid(),
            title,
            kind,
            trigger_hint,
            content,
            enabled,
            created_at: now.clone(),
            updated_at: now,
        })
    }
}

pub async fn toggle_jarvis_skill_in_pool(
    pool: &SqlitePool,
    id: i64,
    enabled: bool,
) -> Result<JarvisSkillDto, String> {
    let now = Utc::now().to_rfc3339();
    let res = sqlx::query(
        "UPDATE jarvis_skills SET enabled = ?1, updated_at = ?2 WHERE id = ?3",
    )
    .bind(if enabled { 1i64 } else { 0i64 })
    .bind(&now)
    .bind(id)
    .execute(pool)
    .await
    .map_err(|e| format!("Ошибка переключения навыка: {}", e))?;

    if res.rows_affected() == 0 {
        return Err(format!("Навык с id={} не найден", id));
    }

    let list = list_jarvis_skills_from_pool(pool).await?;
    list.into_iter()
        .find(|s| s.id == id)
        .ok_or_else(|| format!("Навык с id={} не найден после обновления", id))
}

pub async fn delete_jarvis_skill_in_pool(pool: &SqlitePool, id: i64) -> Result<(), String> {
    let res = sqlx::query("DELETE FROM jarvis_skills WHERE id = ?1")
        .bind(id)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка удаления навыка: {}", e))?;
    if res.rows_affected() == 0 {
        return Err(format!("Навык с id={} не найден", id));
    }
    Ok(())
}

#[tauri::command]
pub async fn list_jarvis_skills(
    state: State<'_, Arc<NetworkState>>,
) -> Result<Vec<JarvisSkillDto>, String> {
    list_jarvis_skills_from_pool(&state.db_pool).await
}

#[tauri::command]
pub async fn upsert_jarvis_skill(
    state: State<'_, Arc<NetworkState>>,
    skill: UpsertJarvisSkillInput,
) -> Result<JarvisSkillDto, String> {
    upsert_jarvis_skill_in_pool(&state.db_pool, skill).await
}

#[tauri::command]
pub async fn toggle_jarvis_skill(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
    enabled: bool,
) -> Result<JarvisSkillDto, String> {
    toggle_jarvis_skill_in_pool(&state.db_pool, id, enabled).await
}

#[tauri::command]
pub async fn delete_jarvis_skill(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
) -> Result<(), String> {
    delete_jarvis_skill_in_pool(&state.db_pool, id).await
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::SqlitePoolOptions;

    use super::{
        delete_jarvis_skill_in_pool, list_jarvis_skills_from_pool, normalize_skill_kind,
        toggle_jarvis_skill_in_pool, upsert_jarvis_skill_in_pool, UpsertJarvisSkillInput,
    };

    async fn setup_test_pool() -> sqlx::SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .expect("in-memory sqlite");

        sqlx::query(
            "CREATE TABLE jarvis_skills (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                kind TEXT NOT NULL CHECK (kind IN ('skill', 'rule')),
                trigger_hint TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL,
                enabled INTEGER NOT NULL DEFAULT 1,
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            )",
        )
        .execute(&pool)
        .await
        .expect("create jarvis_skills table");

        pool
    }

    #[tokio::test]
    async fn skills_crud_and_toggle_work() {
        let pool = setup_test_pool().await;

        assert_eq!(normalize_skill_kind(Some("RULE")).unwrap(), "rule");
        assert!(normalize_skill_kind(Some("invalid")).is_err());

        let created = upsert_jarvis_skill_in_pool(
            &pool,
            UpsertJarvisSkillInput {
                id: None,
                title: "Плейбук: разбор треков".to_string(),
                kind: Some("skill".to_string()),
                trigger_hint: Some("когда прошу разобрать музыку".to_string()),
                content: "1. Создай папку ~/Desktop/Music\n2. Привяжи в Медиа / Музыка".to_string(),
                enabled: Some(true),
            },
        )
        .await
        .expect("insert skill");

        assert_eq!(created.kind, "skill");
        assert!(created.enabled);

        let toggled = toggle_jarvis_skill_in_pool(&pool, created.id, false)
            .await
            .expect("toggle off");
        assert!(!toggled.enabled);

        let updated = upsert_jarvis_skill_in_pool(
            &pool,
            UpsertJarvisSkillInput {
                id: Some(created.id),
                title: "Правило ответов".to_string(),
                kind: Some("rule".to_string()),
                trigger_hint: Some("в голосовом режиме".to_string()),
                content: "Отвечай не длиннее 2 фраз.".to_string(),
                enabled: Some(true),
            },
        )
        .await
        .expect("update skill");

        assert_eq!(updated.title, "Правило ответов");
        assert_eq!(updated.kind, "rule");
        assert!(updated.enabled);

        let all = list_jarvis_skills_from_pool(&pool).await.expect("list");
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].id, created.id);

        delete_jarvis_skill_in_pool(&pool, created.id)
            .await
            .expect("delete");
        assert!(list_jarvis_skills_from_pool(&pool).await.unwrap().is_empty());
    }
}
