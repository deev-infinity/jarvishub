use std::process::Stdio;
use std::time::{Duration, Instant};

use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use sysinfo::{Disks, System};

use crate::commands::browser::validate_http_url;
use crate::commands::device::get_device_info;
use crate::commands::files::expand_user_path;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NodeCapabilitiesDto {
    pub hostname: String,
    pub os: String,
    pub arch: String,
    pub cpu_cores: usize,
    pub ram_total_gb: f64,
    pub tags: Vec<String>,
    pub supports_heavy_tasks: bool,
    pub supports_local_models: bool,
    pub supports_workers: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateNodeCapabilitiesInput {
    pub tags: Vec<String>,
    pub supports_heavy_tasks: Option<bool>,
    pub supports_local_models: Option<bool>,
    pub supports_workers: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DistributedTaskRequest {
    pub task_kind: String,
    pub command_or_url: Option<String>,
    pub urls: Option<Vec<String>>,
    pub criteria: Option<Vec<String>>,
    pub cwd: Option<String>,
    pub timeout_secs: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DistributedTaskResult {
    pub ok: bool,
    pub executed_on: String,
    pub task_kind: String,
    pub exit_code: Option<i32>,
    pub output: String,
    pub stderr: String,
    pub duration_ms: u64,
    pub executed_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredCapabilitiesProfile {
    tags: Vec<String>,
    supports_heavy_tasks: bool,
    supports_local_models: bool,
    supports_workers: bool,
}

fn default_capabilities_profile() -> StoredCapabilitiesProfile {
    let os = std::env::consts::OS;
    let is_windows = os.eq_ignore_ascii_case("windows");
    StoredCapabilitiesProfile {
        tags: if is_windows {
            vec![
                "windows".to_string(),
                std::env::consts::ARCH.to_string(),
                "worker".to_string(),
                "heavy-tasks".to_string(),
            ]
        } else {
            vec![
                os.to_string(),
                std::env::consts::ARCH.to_string(),
                "controller".to_string(),
                "workers".to_string(),
            ]
        },
        supports_heavy_tasks: is_windows,
        supports_local_models: is_windows,
        supports_workers: true,
    }
}

pub async fn load_local_capabilities(pool: &SqlitePool) -> NodeCapabilitiesDto {
    let mut sys = System::new();
    sys.refresh_cpu_all();
    sys.refresh_memory();

    let info = get_device_info().unwrap_or_else(|_| crate::models::DeviceInfo {
        hostname: "Jarvis-Node".to_string(),
        os: std::env::consts::OS.to_string(),
        local_ip: "127.0.0.1".to_string(),
    });

    let raw: Option<(String,)> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'node_capabilities_profile' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    let profile = raw
        .and_then(|(v,)| serde_json::from_str::<StoredCapabilitiesProfile>(&v).ok())
        .unwrap_or_else(default_capabilities_profile);

    NodeCapabilitiesDto {
        hostname: info.hostname,
        os: info.os,
        arch: std::env::consts::ARCH.to_string(),
        cpu_cores: sys.cpus().len().max(1),
        ram_total_gb: ((sys.total_memory() as f64) / (1024.0 * 1024.0 * 1024.0) * 10.0).round()
            / 10.0,
        tags: profile.tags,
        supports_heavy_tasks: profile.supports_heavy_tasks,
        supports_local_models: profile.supports_local_models,
        supports_workers: profile.supports_workers,
    }
}

pub async fn save_local_capabilities(
    pool: &SqlitePool,
    input: UpdateNodeCapabilitiesInput,
) -> Result<NodeCapabilitiesDto, String> {
    let _ = sqlx::query(
        "CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    )
    .execute(pool)
    .await;

    let current = load_local_capabilities(pool).await;
    let clean_tags: Vec<String> = input
        .tags
        .into_iter()
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .collect();

    let profile = StoredCapabilitiesProfile {
        tags: if clean_tags.is_empty() {
            current.tags
        } else {
            clean_tags
        },
        supports_heavy_tasks: input
            .supports_heavy_tasks
            .unwrap_or(current.supports_heavy_tasks),
        supports_local_models: input
            .supports_local_models
            .unwrap_or(current.supports_local_models),
        supports_workers: input.supports_workers.unwrap_or(current.supports_workers),
    };

    let json_val =
        serde_json::to_string(&profile).map_err(|e| format!("Ошибка сериализации: {}", e))?;

    sqlx::query(
        "INSERT INTO app_settings (key, value) VALUES ('node_capabilities_profile', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(json_val)
    .execute(pool)
    .await
    .map_err(|e| format!("Ошибка сохранения возможностей узла: {}", e))?;

    Ok(load_local_capabilities(pool).await)
}

/// Pure routing helper: selects best online peer for `"auto"` execution when heavy/worker tasks are requested.
pub fn choose_auto_target_peer_id(
    task_kind: &str,
    peers: &[(i64, String, String, String)], // (id, device_name, os, status)
) -> Option<i64> {
    let online: Vec<&(i64, String, String, String)> = peers
        .iter()
        .filter(|(_, _, _, status)| status.eq_ignore_ascii_case("online"))
        .collect();

    if online.is_empty() {
        return None;
    }

    let prefer_remote = matches!(
        task_kind,
        "shell_command" | "spider_audit" | "heavy" | "distributed_task"
    );
    if !prefer_remote {
        return None;
    }

    if let Some((id, _, _, _)) = online.iter().find(|(_, name, os, _)| {
        let low_name = name.to_lowercase();
        let low_os = os.to_lowercase();
        low_os.contains("win") || low_name.contains("rtx") || low_name.contains("gpu")
    }) {
        return Some(*id);
    }

    Some(online[0].0)
}

pub fn truncate_utf8(s: &str, max_bytes: usize) -> String {
    if s.len() <= max_bytes {
        return s.to_string();
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}...\n[обрезано до {} КБ]", &s[..end], max_bytes / 1024)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpiderPageAudit {
    pub url: String,
    pub ok: bool,
    pub status: Option<u16>,
    pub latency_ms: u64,
    pub title: String,
    pub meta_description: String,
    pub forms_count: usize,
    pub links_count: usize,
    pub matched_criteria: Vec<String>,
    pub error: Option<String>,
}

fn extract_tag_inner(html: &str, open_tag_prefix: &str, close_tag: &str) -> String {
    let lower = html.to_lowercase();
    if let Some(start) = lower.find(open_tag_prefix) {
        if let Some(gt_rel) = lower[start..].find('>') {
            let content_start = start + gt_rel + 1;
            if let Some(end_rel) = lower[content_start..].find(close_tag) {
                return html[content_start..content_start + end_rel]
                    .split_whitespace()
                    .collect::<Vec<_>>()
                    .join(" ");
            }
        }
    }
    String::new()
}

fn extract_meta_description(html: &str) -> String {
    let lower = html.to_lowercase();
    for needle in ["name=\"description\"", "name='description'"] {
        if let Some(idx) = lower.find(needle) {
            let tag_start = lower[..idx].rfind('<').unwrap_or(0);
            let tag_end = lower[idx..].find('>').map(|r| idx + r).unwrap_or(html.len());
            let tag = &html[tag_start..tag_end];
            let tag_low = tag.to_lowercase();
            if let Some(c_idx) = tag_low.find("content=") {
                let after = &tag[c_idx + 8..].trim_start();
                let quote = after.chars().next();
                if quote == Some('"') || quote == Some('\'') {
                    let q = quote.unwrap();
                    if let Some(end_q) = after[1..].find(q) {
                        return after[1..1 + end_q].trim().to_string();
                    }
                }
            }
        }
    }
    String::new()
}

pub fn analyze_html_for_spider(
    url: &str,
    status: u16,
    latency_ms: u64,
    html: &str,
    criteria: &[String],
) -> SpiderPageAudit {
    let title = extract_tag_inner(html, "<title", "</title>");
    let meta_description = extract_meta_description(html);
    let lower = html.to_lowercase();
    let forms_count = lower.matches("<form").count();
    let links_count = lower.matches("<a ").count();
    let matched_criteria: Vec<String> = criteria
        .iter()
        .map(|c| c.trim())
        .filter(|c| !c.is_empty() && lower.contains(&c.to_lowercase()))
        .map(|c| c.to_string())
        .collect();

    SpiderPageAudit {
        url: url.to_string(),
        ok: (200..400).contains(&status),
        status: Some(status),
        latency_ms,
        title,
        meta_description,
        forms_count,
        links_count,
        matched_criteria,
        error: None,
    }
}

pub async fn run_spider_audit(
    urls: &[String],
    criteria: &[String],
    timeout_secs: u64,
) -> (bool, Vec<SpiderPageAudit>, String) {
    let client = Client::builder()
        .timeout(Duration::from_secs(timeout_secs.clamp(3, 30)))
        .user_agent("JarvisHub-Spider/2.0")
        .build()
        .unwrap_or_else(|_| Client::new());

    let mut audits = Vec::new();
    let mut all_ok = !urls.is_empty();

    for raw in urls.iter().take(20) {
        let valid = match validate_http_url(raw) {
            Ok(u) => u,
            Err(err) => {
                all_ok = false;
                audits.push(SpiderPageAudit {
                    url: raw.clone(),
                    ok: false,
                    status: None,
                    latency_ms: 0,
                    title: String::new(),
                    meta_description: String::new(),
                    forms_count: 0,
                    links_count: 0,
                    matched_criteria: Vec::new(),
                    error: Some(err),
                });
                continue;
            }
        };

        let started = Instant::now();
        match client.get(&valid).send().await {
            Ok(resp) => {
                let status = resp.status().as_u16();
                let text = resp.text().await.unwrap_or_default();
                let latency_ms = started.elapsed().as_millis() as u64;
                let clipped = if text.len() > 200_000 {
                    &text[..text.char_indices().take_while(|(i, _)| *i < 200_000).last().map(|(i, c)| i + c.len_utf8()).unwrap_or(0)]
                } else {
                    &text
                };
                let audit = analyze_html_for_spider(&valid, status, latency_ms, clipped, criteria);
                if !audit.ok {
                    all_ok = false;
                }
                audits.push(audit);
            }
            Err(err) => {
                all_ok = false;
                audits.push(SpiderPageAudit {
                    url: valid,
                    ok: false,
                    status: None,
                    latency_ms: started.elapsed().as_millis() as u64,
                    title: String::new(),
                    meta_description: String::new(),
                    forms_count: 0,
                    links_count: 0,
                    matched_criteria: Vec::new(),
                    error: Some(err.to_string()),
                });
            }
        }
    }

    let report_lines: Vec<String> = audits
        .iter()
        .map(|a| {
            if let Some(ref err) = a.error {
                format!("- [ERR] {} — {}", a.url, err)
            } else {
                let crit = if a.matched_criteria.is_empty() {
                    String::new()
                } else {
                    format!(" | критерии: [{}]", a.matched_criteria.join(", "))
                };
                format!(
                    "- [{}] {} ({} ms) — «{}» | форм: {}, ссылок: {}{}",
                    a.status.unwrap_or(0),
                    a.url,
                    a.latency_ms,
                    if a.title.is_empty() { "без title" } else { &a.title },
                    a.forms_count,
                    a.links_count,
                    crit
                )
            }
        })
        .collect();

    (all_ok, audits, report_lines.join("\n"))
}

pub async fn execute_local_distributed_task(
    pool: &SqlitePool,
    req: DistributedTaskRequest,
) -> Result<DistributedTaskResult, String> {
    let caps = load_local_capabilities(pool).await;
    let executed_on = caps.hostname.clone();
    let started = Instant::now();
    let kind = req.task_kind.trim().to_lowercase();
    let timeout_secs = req.timeout_secs.unwrap_or(30).clamp(2, 120);

    match kind.as_str() {
        "system_probe" => {
            let mut sys = System::new_all();
            sys.refresh_cpu_all();
            sys.refresh_memory();
            let disks = Disks::new_with_refreshed_list();
            let disk_free_gb: f64 = disks
                .iter()
                .map(|d| d.available_space() as f64)
                .sum::<f64>()
                / (1024.0 * 1024.0 * 1024.0);

            let ollama_alive = Client::builder()
                .timeout(Duration::from_millis(450))
                .build()
                .ok()
                .map(|c| c);
            let mut local_llm_ready = false;
            if let Some(c) = ollama_alive {
                local_llm_ready = c.get("http://127.0.0.1:11434/api/tags").send().await.is_ok();
            }

            let summary = serde_json::json!({
                "capabilities": caps,
                "cpuUsagePercent": (sys.global_cpu_usage() * 10.0).round() / 10.0,
                "ramUsedGb": ((sys.used_memory() as f64) / (1024.0 * 1024.0 * 1024.0) * 10.0).round() / 10.0,
                "ramTotalGb": caps.ram_total_gb,
                "diskFreeTotalGb": (disk_free_gb * 10.0).round() / 10.0,
                "localOllamaReady": local_llm_ready,
            });

            Ok(DistributedTaskResult {
                ok: true,
                executed_on,
                task_kind: kind,
                exit_code: Some(0),
                output: serde_json::to_string_pretty(&summary).unwrap_or_default(),
                stderr: String::new(),
                duration_ms: started.elapsed().as_millis() as u64,
                executed_at: Utc::now().to_rfc3339(),
            })
        }
        "url_check" | "spider_audit" => {
            let mut targets = req.urls.clone().unwrap_or_default();
            if targets.is_empty() {
                if let Some(ref single) = req.command_or_url {
                    for part in single.split([',', '\n']) {
                        let p = part.trim();
                        if !p.is_empty() {
                            targets.push(p.to_string());
                        }
                    }
                }
            }
            if targets.is_empty() {
                return Err("Не указаны URL для проверки или аудита.".to_string());
            }

            let criteria = req.criteria.unwrap_or_default();
            let (all_ok, audits, report) =
                run_spider_audit(&targets, &criteria, timeout_secs).await;
            let ok_count = audits.iter().filter(|a| a.ok).count();

            Ok(DistributedTaskResult {
                ok: all_ok,
                executed_on,
                task_kind: kind,
                exit_code: Some(if all_ok { 0 } else { 1 }),
                output: format!("Проверено: {}/{}\n{}", ok_count, audits.len(), report),
                stderr: String::new(),
                duration_ms: started.elapsed().as_millis() as u64,
                executed_at: Utc::now().to_rfc3339(),
            })
        }
        "shell_command" => {
            let cmd_str = req
                .command_or_url
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Не указана команда shell_command.".to_string())?;

            let mut command = {
                #[cfg(target_os = "windows")]
                {
                    let mut c = tokio::process::Command::new("cmd");
                    c.args(["/C", cmd_str]);
                    c.creation_flags(0x08000000);
                    c
                }
                #[cfg(not(target_os = "windows"))]
                {
                    let mut c = tokio::process::Command::new("zsh");
                    c.args(["-lc", cmd_str]);
                    c
                }
            };

            if let Some(ref raw_cwd) = req.cwd {
                if !raw_cwd.trim().is_empty() {
                    let expanded = expand_user_path(raw_cwd)?;
                    if !expanded.is_dir() {
                        return Err(format!("Рабочая папка не найдена: {}", expanded.display()));
                    }
                    command.current_dir(expanded);
                }
            }

            command.stdout(Stdio::piped()).stderr(Stdio::piped());

            let child_out = tokio::time::timeout(
                Duration::from_secs(timeout_secs),
                command.output(),
            )
            .await
            .map_err(|_| format!("Превышен таймаут выполнения команды ({} сек.)", timeout_secs))?
            .map_err(|e| format!("Ошибка запуска команды: {}", e))?;

            let stdout = truncate_utf8(&String::from_utf8_lossy(&child_out.stdout), 16 * 1024);
            let stderr = truncate_utf8(&String::from_utf8_lossy(&child_out.stderr), 8 * 1024);
            let code = child_out.status.code();

            Ok(DistributedTaskResult {
                ok: child_out.status.success(),
                executed_on,
                task_kind: kind,
                exit_code: code,
                output: stdout,
                stderr,
                duration_ms: started.elapsed().as_millis() as u64,
                executed_at: Utc::now().to_rfc3339(),
            })
        }
        other => Err(format!(
            "Неизвестный тип задачи '{}'. Допустимы: system_probe, url_check, spider_audit, shell_command.",
            other
        )),
    }
}

#[cfg(test)]
mod tests {
    use sqlx::sqlite::SqlitePoolOptions;

    use super::{
        analyze_html_for_spider, choose_auto_target_peer_id, save_local_capabilities,
        UpdateNodeCapabilitiesInput,
    };

    #[test]
    fn auto_routing_selects_online_worker_or_falls_back_to_local() {
        let peers = vec![
            (1, "MAC-STUDIO".to_string(), "macos".to_string(), "offline".to_string()),
            (2, "PC-RTX5060".to_string(), "windows".to_string(), "online".to_string()),
        ];
        assert_eq!(choose_auto_target_peer_id("shell_command", &peers), Some(2));
        assert_eq!(choose_auto_target_peer_id("spider_audit", &peers), Some(2));

        let all_offline = vec![
            (2, "PC-RTX5060".to_string(), "windows".to_string(), "offline".to_string()),
        ];
        assert_eq!(choose_auto_target_peer_id("shell_command", &all_offline), None);
    }

    #[test]
    fn spider_html_extraction_parses_title_forms_and_criteria() {
        let html = r#"
        <html><head><title>  Curator Desk CRM  </title>
        <meta name="description" content="Lead management hub">
        </head><body><form action="/lead"><input name="email"/></form><a href="/docs">Docs</a></body></html>
        "#;
        let audit = analyze_html_for_spider(
            "https://example.com",
            200,
            42,
            html,
            &["CRM".to_string(), "pricing".to_string()],
        );
        assert!(audit.ok);
        assert_eq!(audit.title, "Curator Desk CRM");
        assert_eq!(audit.meta_description, "Lead management hub");
        assert_eq!(audit.forms_count, 1);
        assert_eq!(audit.links_count, 1);
        assert_eq!(audit.matched_criteria, vec!["CRM".to_string()]);
    }

    #[tokio::test]
    async fn capabilities_persist_and_detect_defaults() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();

        let saved = save_local_capabilities(
            &pool,
            UpdateNodeCapabilitiesInput {
                tags: vec!["rtx5060".to_string(), "gpu".to_string(), "heavy".to_string()],
                supports_heavy_tasks: Some(true),
                supports_local_models: Some(true),
                supports_workers: Some(true),
            },
        )
        .await
        .unwrap();

        assert_eq!(saved.tags, vec!["rtx5060", "gpu", "heavy"]);
        assert!(saved.supports_heavy_tasks);
        assert!(saved.supports_local_models);
    }
}
