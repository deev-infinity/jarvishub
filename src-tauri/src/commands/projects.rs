use std::path::Path;
use std::process::Command;
use std::sync::Arc;

use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::State;

use crate::network::NetworkState;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectTask {
    pub id: String,
    pub text: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectDto {
    pub id: i64,
    pub title: String,
    pub description: String,
    pub status: String,
    pub stack: String,
    pub local_path: Option<String>,
    pub node_id: Option<i64>,
    pub github_url: Option<String>,
    pub deploy_url: Option<String>,
    pub dev_command: Option<String>,
    pub tasks: Vec<ProjectTask>,
    pub priority: i64,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpsertProjectInput {
    pub id: Option<i64>,
    pub title: String,
    pub description: Option<String>,
    pub status: Option<String>,
    pub stack: Option<String>,
    pub local_path: Option<String>,
    pub node_id: Option<i64>,
    pub github_url: Option<String>,
    pub deploy_url: Option<String>,
    pub dev_command: Option<String>,
    pub tasks: Option<Vec<ProjectTask>>,
    pub priority: Option<i64>,
}

pub fn normalize_project_status(raw: Option<&str>) -> Result<String, String> {
    let clean = raw.unwrap_or("idea").trim().to_lowercase();
    match clean.as_str() {
        "idea" | "development" | "mvp" | "production" => Ok(clean),
        other => Err(format!(
            "Некорректный статус проекта '{}'. Допустимы: idea, development, mvp, production.",
            other
        )),
    }
}

fn clean_opt(val: Option<String>) -> Option<String> {
    val.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

pub async fn list_projects_from_pool(pool: &SqlitePool) -> Result<Vec<ProjectDto>, String> {
    let rows: Vec<(
        i64,
        String,
        String,
        String,
        String,
        Option<String>,
        Option<i64>,
        Option<String>,
        Option<String>,
        Option<String>,
        String,
        i64,
        String,
    )> = sqlx::query_as(
        "SELECT id, title, description, status, stack, local_path, node_id, github_url, deploy_url, dev_command, tasks_json, priority, updated_at FROM projects ORDER BY priority DESC, updated_at DESC, id DESC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Ошибка чтения таблицы projects: {}", e))?;

    Ok(rows
        .into_iter()
        .map(
            |(
                id,
                title,
                description,
                status,
                stack,
                local_path,
                node_id,
                github_url,
                deploy_url,
                dev_command,
                tasks_json,
                priority,
                updated_at,
            )| {
                let tasks: Vec<ProjectTask> = serde_json::from_str(&tasks_json).unwrap_or_default();
                ProjectDto {
                    id,
                    title,
                    description,
                    status,
                    stack,
                    local_path,
                    node_id,
                    github_url,
                    deploy_url,
                    dev_command,
                    tasks,
                    priority,
                    updated_at,
                }
            },
        )
        .collect())
}

pub async fn upsert_project_in_pool(
    pool: &SqlitePool,
    input: UpsertProjectInput,
) -> Result<ProjectDto, String> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err("Название проекта не может быть пустым.".to_string());
    }

    let status = normalize_project_status(input.status.as_deref())?;
    let description = input.description.unwrap_or_default().trim().to_string();
    let stack = input.stack.unwrap_or_default().trim().to_string();
    let local_path = clean_opt(input.local_path);
    let github_url = clean_opt(input.github_url);
    let deploy_url = clean_opt(input.deploy_url);
    let dev_command = clean_opt(input.dev_command);
    let priority = input.priority.unwrap_or(1);
    let now = Utc::now().to_rfc3339();

    let tasks_vec = input.tasks.unwrap_or_default();
    let tasks_json = serde_json::to_string(&tasks_vec).unwrap_or_else(|_| "[]".to_string());

    let project_id = if let Some(existing_id) = input.id {
        let res = sqlx::query(
            "UPDATE projects SET title = ?1, description = ?2, status = ?3, stack = ?4, local_path = ?5, node_id = ?6, github_url = ?7, deploy_url = ?8, dev_command = ?9, tasks_json = ?10, priority = ?11, updated_at = ?12 WHERE id = ?13",
        )
        .bind(&title)
        .bind(&description)
        .bind(&status)
        .bind(&stack)
        .bind(&local_path)
        .bind(input.node_id)
        .bind(&github_url)
        .bind(&deploy_url)
        .bind(&dev_command)
        .bind(&tasks_json)
        .bind(priority)
        .bind(&now)
        .bind(existing_id)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка обновления проекта: {}", e))?;

        if res.rows_affected() == 0 {
            return Err(format!("Проект с id={} не найден", existing_id));
        }
        existing_id
    } else {
        let res = sqlx::query(
            "INSERT INTO projects (title, description, status, stack, local_path, node_id, github_url, deploy_url, dev_command, tasks_json, priority, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
        )
        .bind(&title)
        .bind(&description)
        .bind(&status)
        .bind(&stack)
        .bind(&local_path)
        .bind(input.node_id)
        .bind(&github_url)
        .bind(&deploy_url)
        .bind(&dev_command)
        .bind(&tasks_json)
        .bind(priority)
        .bind(&now)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка создания проекта: {}", e))?;

        res.last_insert_rowid()
    };

    Ok(ProjectDto {
        id: project_id,
        title,
        description,
        status,
        stack,
        local_path,
        node_id: input.node_id,
        github_url,
        deploy_url,
        dev_command,
        tasks: tasks_vec,
        priority,
        updated_at: now,
    })
}

pub async fn delete_project_in_pool(pool: &SqlitePool, id: i64) -> Result<(), String> {
    sqlx::query("DELETE FROM projects WHERE id = ?1")
        .bind(id)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка удаления проекта: {}", e))?;
    Ok(())
}

pub async fn toggle_project_task_in_pool(
    pool: &SqlitePool,
    project_id: i64,
    task_id: &str,
) -> Result<ProjectDto, String> {
    let projects = list_projects_from_pool(pool).await?;
    let mut project = projects
        .into_iter()
        .find(|p| p.id == project_id)
        .ok_or_else(|| format!("Проект id={} не найден", project_id))?;

    let mut found = false;
    for task in &mut project.tasks {
        if task.id == task_id {
            task.done = !task.done;
            found = true;
            break;
        }
    }

    if !found {
        return Err(format!("Задача '{}' не найдена в проекте", task_id));
    }

    let now = Utc::now().to_rfc3339();
    let tasks_json = serde_json::to_string(&project.tasks).unwrap_or_else(|_| "[]".to_string());

    sqlx::query("UPDATE projects SET tasks_json = ?1, updated_at = ?2 WHERE id = ?3")
        .bind(&tasks_json)
        .bind(&now)
        .bind(project_id)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка обновления задачи: {}", e))?;

    project.updated_at = now;
    Ok(project)
}

#[tauri::command]
pub async fn list_projects(
    state: State<'_, Arc<NetworkState>>,
) -> Result<Vec<ProjectDto>, String> {
    list_projects_from_pool(&state.db_pool).await
}

#[tauri::command]
pub async fn upsert_project(
    state: State<'_, Arc<NetworkState>>,
    project: UpsertProjectInput,
) -> Result<ProjectDto, String> {
    let saved = upsert_project_in_pool(&state.db_pool, project).await?;
    state.emit_event("projects-updated", saved.id);
    Ok(saved)
}

#[tauri::command]
pub async fn delete_project(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
) -> Result<(), String> {
    delete_project_in_pool(&state.db_pool, id).await?;
    state.emit_event("projects-updated", id);
    Ok(())
}

#[tauri::command]
pub async fn toggle_project_task(
    state: State<'_, Arc<NetworkState>>,
    project_id: i64,
    task_id: String,
) -> Result<ProjectDto, String> {
    let updated = toggle_project_task_in_pool(&state.db_pool, project_id, &task_id).await?;
    state.emit_event("projects-updated", updated.id);
    Ok(updated)
}

/// Runs a project's `dev_command` inside `local_path` in the native OS terminal.
#[tauri::command]
pub fn run_project_dev_server(local_path: String, dev_command: String) -> Result<String, String> {
    let clean_path = local_path.trim();
    let clean_cmd = dev_command.trim();
    if clean_path.is_empty() || clean_cmd.is_empty() {
        return Err("Укажите локальный путь и команду запуска (dev_command).".to_string());
    }

    let path_ref = Path::new(clean_path);
    if !path_ref.exists() {
        return Err(format!("Папка проекта не найдена: {}", clean_path));
    }

    let work_dir = if path_ref.is_dir() {
        path_ref.to_path_buf()
    } else {
        path_ref
            .parent()
            .ok_or_else(|| "Не удалось определить папку проекта".to_string())?
            .to_path_buf()
    };

    let dir_str = work_dir.to_string_lossy().to_string();

    #[cfg(target_os = "macos")]
    {
        let escaped_dir = dir_str.replace('\'', "'\\''");
        let shell_line = format!("cd '{}' && {}", escaped_dir, clean_cmd);
        let osa_escaped = shell_line.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!(
            "tell application \"Terminal\"\nactivate\ndo script \"{}\"\nend tell",
            osa_escaped
        );

        let output = Command::new("/usr/bin/osascript")
            .args(["-e", &script])
            .output()
            .map_err(|e| format!("Не удалось открыть Terminal.app: {}", e))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(format!("Ошибка запуска команды в Terminal.app: {}", err));
        }
        return Ok(format!("Запущено в Terminal: {}", clean_cmd));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let cmd_arg = format!("cd /d \"{}\" && {}", dir_str, clean_cmd);
        Command::new("cmd")
            .args(["/C", "start", "cmd.exe", "/K", &cmd_arg])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Не удалось запустить Dev-сервер: {}", e))?;
        return Ok(format!("Запущено в терминале Windows: {}", clean_cmd));
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("sh")
            .args(["-c", clean_cmd])
            .current_dir(&work_dir)
            .spawn()
            .map_err(|e| format!("Не удалось запустить Dev-сервер: {}", e))?;
        Ok(format!("Запущено: {}", clean_cmd))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_sqlite_pool;

    async fn setup_projects_pool() -> (SqlitePool, std::path::PathBuf) {
        let db_path = std::env::temp_dir().join(format!(
            "jarvis_proj_test_{}_{}.db",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        let pool = open_sqlite_pool(&db_path).await.unwrap();
        sqlx::query(
            "CREATE TABLE IF NOT EXISTS projects (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                status TEXT NOT NULL DEFAULT 'idea',
                stack TEXT NOT NULL DEFAULT '',
                local_path TEXT NULL,
                node_id INTEGER NULL,
                github_url TEXT NULL,
                deploy_url TEXT NULL,
                dev_command TEXT NULL,
                tasks_json TEXT NOT NULL DEFAULT '[]',
                priority INTEGER NOT NULL DEFAULT 1,
                updated_at TEXT NOT NULL DEFAULT ''
            )",
        )
        .execute(&pool)
        .await
        .unwrap();
        (pool, db_path)
    }

    #[tokio::test]
    async fn projects_crud_and_task_toggle_work() {
        let (pool, db_path) = setup_projects_pool().await;

        let created = upsert_project_in_pool(
            &pool,
            UpsertProjectInput {
                id: None,
                title: "QuoteSnap".to_string(),
                description: Some("Quote generator".to_string()),
                status: Some("development".to_string()),
                stack: Some("Next.js, Supabase".to_string()),
                local_path: Some("/workspace/quotesnap".to_string()),
                node_id: None,
                github_url: Some("https://github.com/example/quotesnap".to_string()),
                deploy_url: Some("https://quotesnap.example.com".to_string()),
                dev_command: Some("npm run dev".to_string()),
                tasks: Some(vec![
                    ProjectTask {
                        id: "t1".to_string(),
                        text: "Deploy MVP".to_string(),
                        done: false,
                    },
                ]),
                priority: Some(3),
            },
        )
        .await
        .unwrap();

        assert_eq!(created.title, "QuoteSnap");
        assert_eq!(created.status, "development");
        assert_eq!(created.tasks.len(), 1);
        assert!(!created.tasks[0].done);

        let toggled = toggle_project_task_in_pool(&pool, created.id, "t1")
            .await
            .unwrap();
        assert!(toggled.tasks[0].done);

        let updated = upsert_project_in_pool(
            &pool,
            UpsertProjectInput {
                id: Some(created.id),
                title: "QuoteSnap Pro".to_string(),
                description: Some("Updated".to_string()),
                status: Some("mvp".to_string()),
                stack: Some("Next.js".to_string()),
                local_path: None,
                node_id: None,
                github_url: None,
                deploy_url: None,
                dev_command: None,
                tasks: Some(toggled.tasks),
                priority: Some(5),
            },
        )
        .await
        .unwrap();
        assert_eq!(updated.status, "mvp");
        assert_eq!(list_projects_from_pool(&pool).await.unwrap().len(), 1);

        assert!(
            upsert_project_in_pool(
                &pool,
                UpsertProjectInput {
                    id: None,
                    title: "Bad".to_string(),
                    description: None,
                    status: Some("invalid_status".to_string()),
                    stack: None,
                    local_path: None,
                    node_id: None,
                    github_url: None,
                    deploy_url: None,
                    dev_command: None,
                    tasks: None,
                    priority: None,
                }
            )
            .await
            .is_err()
        );

        delete_project_in_pool(&pool, created.id).await.unwrap();
        assert!(list_projects_from_pool(&pool).await.unwrap().is_empty());

        let _ = std::fs::remove_file(&db_path);
    }
}
