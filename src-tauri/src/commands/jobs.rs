use std::fs;
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::{Duration as ChronoDuration, Utc};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::commands::jarvis::sanitize_note_filename;
use crate::network::distributed::{
    choose_auto_target_peer_id, execute_local_distributed_task, DistributedTaskRequest,
    DistributedTaskResult,
};
use crate::network::NetworkState;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct JobConfig {
    pub urls: Option<Vec<String>>,
    pub criteria: Option<Vec<String>>,
    pub task_kind: Option<String>,
    pub command_or_url: Option<String>,
    pub save_report_to_node_id: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JarvisJobDto {
    pub id: i64,
    pub title: String,
    pub job_kind: String,
    pub target_node: String,
    pub config_json: String,
    pub interval_minutes: i64,
    pub enabled: bool,
    pub last_run_at: Option<String>,
    pub next_run_at: Option<String>,
    pub last_status: String,
    pub last_summary: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct JarvisJobRunDto {
    pub id: i64,
    pub job_id: i64,
    pub status: String,
    pub target_node: String,
    pub summary: String,
    pub report_text: String,
    pub duration_ms: i64,
    pub ran_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateJarvisJobInput {
    pub title: String,
    pub job_kind: String,
    pub target_node: Option<String>,
    pub config: Option<JobConfig>,
    pub interval_minutes: Option<i64>,
    pub enabled: Option<bool>,
}

pub fn normalize_job_kind(raw: &str) -> Result<String, String> {
    let clean = raw.trim().to_lowercase();
    match clean.as_str() {
        "url_monitor" | "spider_audit" | "distributed_task" => Ok(clean),
        other => Err(format!(
            "Некорректный тип фоновой задачи '{}'. Допустимы: url_monitor, spider_audit, distributed_task.",
            other
        )),
    }
}

pub async fn list_jarvis_jobs_from_pool(pool: &SqlitePool) -> Result<Vec<JarvisJobDto>, String> {
    let rows: Vec<(
        i64,
        String,
        String,
        String,
        String,
        i64,
        i64,
        Option<String>,
        Option<String>,
        String,
        String,
        String,
        String,
    )> = sqlx::query_as(
        "SELECT id, title, job_kind, target_node, config_json, interval_minutes, enabled, last_run_at, next_run_at, last_status, last_summary, created_at, updated_at
         FROM jarvis_jobs
         ORDER BY enabled DESC, updated_at DESC, id DESC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Ошибка чтения таблицы jarvis_jobs: {}", e))?;

    Ok(rows
        .into_iter()
        .map(
            |(
                id,
                title,
                job_kind,
                target_node,
                config_json,
                interval_minutes,
                enabled,
                last_run_at,
                next_run_at,
                last_status,
                last_summary,
                created_at,
                updated_at,
            )| JarvisJobDto {
                id,
                title,
                job_kind,
                target_node,
                config_json,
                interval_minutes,
                enabled: enabled != 0,
                last_run_at,
                next_run_at,
                last_status,
                last_summary,
                created_at,
                updated_at,
            },
        )
        .collect())
}

pub async fn list_jarvis_job_runs_from_pool(
    pool: &SqlitePool,
    job_id: Option<i64>,
    limit: i64,
) -> Result<Vec<JarvisJobRunDto>, String> {
    let safe_limit = limit.clamp(1, 100);
    let rows: Vec<(i64, i64, String, String, String, String, i64, String)> =
        if let Some(jid) = job_id {
            sqlx::query_as(
                "SELECT id, job_id, status, target_node, summary, report_text, duration_ms, ran_at
                 FROM jarvis_job_runs WHERE job_id = ?1 ORDER BY ran_at DESC, id DESC LIMIT ?2",
            )
            .bind(jid)
            .bind(safe_limit)
            .fetch_all(pool)
            .await
        } else {
            sqlx::query_as(
                "SELECT id, job_id, status, target_node, summary, report_text, duration_ms, ran_at
                 FROM jarvis_job_runs ORDER BY ran_at DESC, id DESC LIMIT ?1",
            )
            .bind(safe_limit)
            .fetch_all(pool)
            .await
        }
        .map_err(|e| format!("Ошибка чтения jarvis_job_runs: {}", e))?;

    Ok(rows
        .into_iter()
        .map(
            |(id, job_id, status, target_node, summary, report_text, duration_ms, ran_at)| {
                JarvisJobRunDto {
                    id,
                    job_id,
                    status,
                    target_node,
                    summary,
                    report_text,
                    duration_ms,
                    ran_at,
                }
            },
        )
        .collect())
}

pub async fn create_jarvis_job_in_pool(
    pool: &SqlitePool,
    input: CreateJarvisJobInput,
) -> Result<JarvisJobDto, String> {
    let title = input.title.trim().to_string();
    if title.is_empty() {
        return Err("Название фоновой задачи не может быть пустым.".to_string());
    }
    let job_kind = normalize_job_kind(&input.job_kind)?;
    let target_node = input
        .target_node
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("local")
        .to_string();
    let interval_minutes = input.interval_minutes.unwrap_or(60).clamp(1, 10080);
    let enabled = input.enabled.unwrap_or(true);
    let cfg = input.config.unwrap_or_default();
    let config_json = serde_json::to_string(&cfg).unwrap_or_else(|_| "{}".to_string());
    let now = Utc::now();
    let now_str = now.to_rfc3339();
    let next_run = (now + ChronoDuration::minutes(interval_minutes)).to_rfc3339();

    let res = sqlx::query(
        "INSERT INTO jarvis_jobs (title, job_kind, target_node, config_json, interval_minutes, enabled, next_run_at, last_status, last_summary, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 'idle', '', ?8, ?9)",
    )
    .bind(&title)
    .bind(&job_kind)
    .bind(&target_node)
    .bind(&config_json)
    .bind(interval_minutes)
    .bind(if enabled { 1i64 } else { 0i64 })
    .bind(&next_run)
    .bind(&now_str)
    .bind(&now_str)
    .execute(pool)
    .await
    .map_err(|e| format!("Ошибка создания фоновой задачи: {}", e))?;

    let id = res.last_insert_rowid();
    Ok(JarvisJobDto {
        id,
        title,
        job_kind,
        target_node,
        config_json,
        interval_minutes,
        enabled,
        last_run_at: None,
        next_run_at: Some(next_run),
        last_status: "idle".to_string(),
        last_summary: String::new(),
        created_at: now_str.clone(),
        updated_at: now_str,
    })
}

pub async fn toggle_jarvis_job_in_pool(
    pool: &SqlitePool,
    id: i64,
    enabled: bool,
) -> Result<JarvisJobDto, String> {
    let now = Utc::now().to_rfc3339();
    let res = sqlx::query("UPDATE jarvis_jobs SET enabled = ?1, updated_at = ?2 WHERE id = ?3")
        .bind(if enabled { 1i64 } else { 0i64 })
        .bind(&now)
        .bind(id)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка обновления задачи: {}", e))?;

    if res.rows_affected() == 0 {
        return Err(format!("Задача с id={} не найдена", id));
    }

    list_jarvis_jobs_from_pool(pool)
        .await?
        .into_iter()
        .find(|j| j.id == id)
        .ok_or_else(|| format!("Задача с id={} не найдена", id))
}

pub async fn delete_jarvis_job_in_pool(pool: &SqlitePool, id: i64) -> Result<(), String> {
    let res = sqlx::query("DELETE FROM jarvis_jobs WHERE id = ?1")
        .bind(id)
        .execute(pool)
        .await
        .map_err(|e| format!("Ошибка удаления задачи: {}", e))?;
    if res.rows_affected() == 0 {
        return Err(format!("Задача с id={} не найдена", id));
    }
    Ok(())
}

async fn resolve_peer_for_target_node(
    pool: &SqlitePool,
    fallback_secret: &str,
    target_node: &str,
    task_kind: &str,
) -> Result<Option<(i64, String, String, u16, String)>, String> {
    let trimmed = target_node.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("local") {
        return Ok(None);
    }

    let rows: Vec<(i64, String, String, String, i64, String, String)> = sqlx::query_as(
        "SELECT id, device_name, os, last_ip, port, pairing_secret, status FROM peers ORDER BY id ASC",
    )
    .fetch_all(pool)
    .await
    .map_err(|e| format!("Ошибка чтения списка пиров: {}", e))?;

    if trimmed.eq_ignore_ascii_case("auto") {
        let routing_input: Vec<(i64, String, String, String)> = rows
            .iter()
            .map(|(id, name, os, _, _, _, status)| (*id, name.clone(), os.clone(), status.clone()))
            .collect();
        if let Some(chosen_id) = choose_auto_target_peer_id(task_kind, &routing_input) {
            if let Some((id, name, _, ip, port, sec, _)) =
                rows.into_iter().find(|r| r.0 == chosen_id)
            {
                let effective = if sec.trim().is_empty() {
                    fallback_secret.to_string()
                } else {
                    sec
                };
                return Ok(Some((id, name, ip, port as u16, effective)));
            }
        }
        return Ok(None);
    }

    let by_id = trimmed.parse::<i64>().ok();
    let lower = trimmed.to_lowercase();
    let matched = rows
        .into_iter()
        .find(|(id, name, os, ip, _, _, _)| {
            by_id == Some(*id)
                || name.eq_ignore_ascii_case(trimmed)
                || ip == trimmed
                || name.to_lowercase().contains(&lower)
                || os.to_lowercase().contains(&lower)
        })
        .ok_or_else(|| format!("Узел «{}» не найден среди подключённых пиров.", trimmed))?;

    if !matched.6.eq_ignore_ascii_case("online") {
        return Err(format!("Узел «{}» сейчас Offline.", matched.1));
    }

    let effective = if matched.5.trim().is_empty() {
        fallback_secret.to_string()
    } else {
        matched.5
    };
    Ok(Some((matched.0, matched.1, matched.3, matched.4 as u16, effective)))
}

pub async fn dispatch_distributed_task(
    pool: &SqlitePool,
    fallback_secret: &str,
    target_node: &str,
    req: DistributedTaskRequest,
) -> Result<DistributedTaskResult, String> {
    let target_peer =
        resolve_peer_for_target_node(pool, fallback_secret, target_node, &req.task_kind).await?;

    if let Some((_, device_name, ip, port, secret)) = target_peer {
        let timeout_secs = req.timeout_secs.unwrap_or(30).clamp(2, 120) + 5;
        let client = Client::builder()
            .timeout(Duration::from_secs(timeout_secs))
            .build()
            .map_err(|e| format!("Ошибка HTTP-клиента: {}", e))?;

        let url = format!("http://{}:{}/api/p2p/tasks/run", ip, port);
        let resp = client
            .post(&url)
            .header("x-jarvis-secret", &secret)
            .json(&req)
            .send()
            .await
            .map_err(|e| format!("Узел {} недоступен: {}", device_name, e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_txt = resp.text().await.unwrap_or_default();
            return Err(format!("Ошибка узла {} ({}): {}", device_name, status, err_txt));
        }

        return resp
            .json::<DistributedTaskResult>()
            .await
            .map_err(|e| format!("Некорректный ответ узла {}: {}", device_name, e));
    }

    execute_local_distributed_task(pool, req).await
}

async fn save_job_report_to_hub(
    pool: &SqlitePool,
    app: &AppHandle,
    node_id: i64,
    job_title: &str,
    report_text: &str,
) {
    let Ok(data_dir) = app.path().app_data_dir() else {
        return;
    };
    let notes_dir = data_dir.join("notes");
    if fs::create_dir_all(&notes_dir).is_err() {
        return;
    }
    let slug = sanitize_note_filename(job_title);
    let stamp = Utc::now().format("%Y%m%d-%H%M%S");
    let file_name = format!("report-{}-{}.md", slug, stamp);
    let file_path = notes_dir.join(&file_name);
    let md = format!(
        "# Отчёт воркера: {}\n\n_Время: {}_\n\n{}\n",
        job_title,
        Utc::now().to_rfc3339(),
        report_text
    );
    if fs::write(&file_path, md).is_err() {
        return;
    }
    let path_str = file_path.to_string_lossy().to_string();
    let _ = sqlx::query(
        "INSERT INTO items (node_id, name, physical_path, item_type, device_name, tags, notes, is_pinned)
         VALUES (?1, ?2, ?3, 'file', 'JarvisHub-Worker', '[\"spider-report\"]', 'Автоотчёт фоновой задачи', 0)",
    )
    .bind(node_id)
    .bind(&file_name)
    .bind(&path_str)
    .execute(pool)
    .await;
    let _ = app.emit("local-items-updated", path_str);
}

pub async fn execute_job_by_id(
    pool: &SqlitePool,
    fallback_secret: &str,
    app_opt: Option<&AppHandle>,
    job_id: i64,
) -> Result<JarvisJobRunDto, String> {
    let job = list_jarvis_jobs_from_pool(pool)
        .await?
        .into_iter()
        .find(|j| j.id == job_id)
        .ok_or_else(|| format!("Задача с id={} не найдена", job_id))?;

    let _ = sqlx::query("UPDATE jarvis_jobs SET last_status = 'running' WHERE id = ?1")
        .bind(job_id)
        .execute(pool)
        .await;

    let cfg: JobConfig = serde_json::from_str(&job.config_json).unwrap_or_default();
    let req_kind = match job.job_kind.as_str() {
        "url_monitor" => "url_check".to_string(),
        "spider_audit" => "spider_audit".to_string(),
        _ => cfg
            .task_kind
            .clone()
            .unwrap_or_else(|| "system_probe".to_string()),
    };

    let req = DistributedTaskRequest {
        task_kind: req_kind,
        command_or_url: cfg.command_or_url.clone(),
        urls: cfg.urls.clone(),
        criteria: cfg.criteria.clone(),
        cwd: None,
        timeout_secs: Some(30),
    };

    let started = Instant::now();
    let exec_res = dispatch_distributed_task(pool, fallback_secret, &job.target_node, req).await;
    let elapsed_ms = started.elapsed().as_millis() as i64;
    let now = Utc::now();
    let now_str = now.to_rfc3339();
    let next_run = (now + ChronoDuration::minutes(job.interval_minutes.max(1))).to_rfc3339();

    let (status, executed_on, summary, report_text) = match exec_res {
        Ok(res) => {
            let st = if res.ok { "ok" } else { "error" };
            let first_line = res
                .output
                .lines()
                .next()
                .unwrap_or("Выполнено")
                .trim()
                .chars()
                .take(140)
                .collect::<String>();
            let full_report = if res.stderr.trim().is_empty() {
                res.output.clone()
            } else {
                format!("{}\n\n[stderr]\n{}", res.output, res.stderr)
            };
            (st.to_string(), res.executed_on, first_line, full_report)
        }
        Err(err_msg) => (
            "error".to_string(),
            job.target_node.clone(),
            err_msg.chars().take(140).collect::<String>(),
            err_msg,
        ),
    };

    let run_res = sqlx::query(
        "INSERT INTO jarvis_job_runs (job_id, status, target_node, summary, report_text, duration_ms, ran_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
    )
    .bind(job_id)
    .bind(&status)
    .bind(&executed_on)
    .bind(&summary)
    .bind(&report_text)
    .bind(elapsed_ms)
    .bind(&now_str)
    .execute(pool)
    .await
    .map_err(|e| format!("Ошибка записи результата запуска: {}", e))?;

    let _ = sqlx::query(
        "UPDATE jarvis_jobs
         SET last_run_at = ?1, next_run_at = ?2, last_status = ?3, last_summary = ?4, updated_at = ?5
         WHERE id = ?6",
    )
    .bind(&now_str)
    .bind(&next_run)
    .bind(&status)
    .bind(&summary)
    .bind(&now_str)
    .bind(job_id)
    .execute(pool)
    .await;

    if let (Some(node_id), Some(app)) = (cfg.save_report_to_node_id, app_opt) {
        save_job_report_to_hub(pool, app, node_id, &job.title, &report_text).await;
    }

    if let Some(app) = app_opt {
        let _ = app.emit("jobs-updated", job_id);
    }

    Ok(JarvisJobRunDto {
        id: run_res.last_insert_rowid(),
        job_id,
        status,
        target_node: executed_on,
        summary,
        report_text,
        duration_ms: elapsed_ms,
        ran_at: now_str,
    })
}

pub async fn run_jobs_scheduler_loop(state: Arc<NetworkState>) {
    loop {
        tokio::time::sleep(Duration::from_secs(30)).await;
        let now_str = Utc::now().to_rfc3339();
        let due_ids: Vec<(i64,)> = sqlx::query_as(
            "SELECT id FROM jarvis_jobs
             WHERE enabled = 1 AND last_status != 'running' AND (next_run_at IS NULL OR next_run_at <= ?1)
             ORDER BY id ASC LIMIT 5",
        )
        .bind(&now_str)
        .fetch_all(&state.db_pool)
        .await
        .unwrap_or_default();

        if due_ids.is_empty() {
            continue;
        }

        let secret = state.get_pairing_secret().await;
        for (job_id,) in due_ids {
            let _ = execute_job_by_id(
                &state.db_pool,
                &secret,
                state.app_handle.as_ref(),
                job_id,
            )
            .await;
        }
    }
}

#[tauri::command]
pub async fn list_jarvis_jobs(
    state: State<'_, Arc<NetworkState>>,
) -> Result<Vec<JarvisJobDto>, String> {
    list_jarvis_jobs_from_pool(&state.db_pool).await
}

#[tauri::command]
pub async fn create_jarvis_job(
    state: State<'_, Arc<NetworkState>>,
    job: CreateJarvisJobInput,
) -> Result<JarvisJobDto, String> {
    let created = create_jarvis_job_in_pool(&state.db_pool, job).await?;
    state.emit_event("jobs-updated", created.id);
    Ok(created)
}

#[tauri::command]
pub async fn toggle_jarvis_job(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
    enabled: bool,
) -> Result<JarvisJobDto, String> {
    let updated = toggle_jarvis_job_in_pool(&state.db_pool, id, enabled).await?;
    state.emit_event("jobs-updated", id);
    Ok(updated)
}

#[tauri::command]
pub async fn delete_jarvis_job(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
) -> Result<(), String> {
    delete_jarvis_job_in_pool(&state.db_pool, id).await?;
    state.emit_event("jobs-updated", id);
    Ok(())
}

#[tauri::command]
pub async fn run_jarvis_job_now(
    state: State<'_, Arc<NetworkState>>,
    id: i64,
) -> Result<JarvisJobRunDto, String> {
    let secret = state.get_pairing_secret().await;
    execute_job_by_id(&state.db_pool, &secret, state.app_handle.as_ref(), id).await
}

#[tauri::command]
pub async fn list_jarvis_job_runs(
    state: State<'_, Arc<NetworkState>>,
    job_id: Option<i64>,
    limit: Option<i64>,
) -> Result<Vec<JarvisJobRunDto>, String> {
    list_jarvis_job_runs_from_pool(&state.db_pool, job_id, limit.unwrap_or(20)).await
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::SqlitePoolOptions;

    use super::{
        create_jarvis_job_in_pool, delete_jarvis_job_in_pool, execute_job_by_id,
        list_jarvis_job_runs_from_pool, list_jarvis_jobs_from_pool, toggle_jarvis_job_in_pool,
        CreateJarvisJobInput, JobConfig,
    };

    async fn setup_jobs_pool() -> sqlx::SqlitePool {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();

        sqlx::query("PRAGMA foreign_keys = ON;")
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query("CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
            .execute(&pool)
            .await
            .unwrap();

        sqlx::query(
            "CREATE TABLE jarvis_jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                title TEXT NOT NULL,
                job_kind TEXT NOT NULL CHECK (job_kind IN ('url_monitor', 'spider_audit', 'distributed_task')),
                target_node TEXT NOT NULL DEFAULT 'local',
                config_json TEXT NOT NULL DEFAULT '{}',
                interval_minutes INTEGER NOT NULL DEFAULT 60,
                enabled INTEGER NOT NULL DEFAULT 1,
                last_run_at TEXT NULL,
                next_run_at TEXT NULL,
                last_status TEXT NOT NULL DEFAULT 'idle',
                last_summary TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
                updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        sqlx::query(
            "CREATE TABLE jarvis_job_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id INTEGER NOT NULL REFERENCES jarvis_jobs(id) ON DELETE CASCADE,
                status TEXT NOT NULL,
                target_node TEXT NOT NULL DEFAULT 'local',
                summary TEXT NOT NULL DEFAULT '',
                report_text TEXT NOT NULL DEFAULT '',
                duration_ms INTEGER NOT NULL DEFAULT 0,
                ran_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
            )",
        )
        .execute(&pool)
        .await
        .unwrap();

        pool
    }

    #[tokio::test]
    async fn jobs_crud_toggle_and_local_execution_work() {
        let pool = setup_jobs_pool().await;

        let job = create_jarvis_job_in_pool(
            &pool,
            CreateJarvisJobInput {
                title: "Проверка локального узла".to_string(),
                job_kind: "distributed_task".to_string(),
                target_node: Some("local".to_string()),
                config: Some(JobConfig {
                    task_kind: Some("system_probe".to_string()),
                    ..Default::default()
                }),
                interval_minutes: Some(15),
                enabled: Some(true),
            },
        )
        .await
        .unwrap();

        assert_eq!(job.interval_minutes, 15);
        assert!(job.enabled);

        let run = execute_job_by_id(&pool, "sec", None, job.id).await.unwrap();
        assert_eq!(run.status, "ok");
        assert!(run.report_text.contains("capabilities"));

        let runs = list_jarvis_job_runs_from_pool(&pool, Some(job.id), 10)
            .await
            .unwrap();
        assert_eq!(runs.len(), 1);

        let toggled = toggle_jarvis_job_in_pool(&pool, job.id, false).await.unwrap();
        assert!(!toggled.enabled);

        delete_jarvis_job_in_pool(&pool, job.id).await.unwrap();
        assert!(list_jarvis_jobs_from_pool(&pool).await.unwrap().is_empty());
    }
}
