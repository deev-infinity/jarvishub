use std::collections::HashMap;
use std::process::Command;
use std::time::{Duration, Instant};

use reqwest::Client;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAutomationStep {
    pub action: String,
    pub url: Option<String>,
    pub keywords: Option<Vec<String>>,
    pub method: Option<String>,
    pub fields: Option<HashMap<String, String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserStepResult {
    pub step_index: usize,
    pub action: String,
    pub ok: bool,
    pub url: Option<String>,
    pub status: Option<u16>,
    pub latency_ms: u64,
    pub summary: String,
    pub details: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserAutomationReport {
    pub ok: bool,
    pub steps_total: usize,
    pub steps_succeeded: usize,
    pub results: Vec<BrowserStepResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTabContent {
    pub browser: String,
    pub url: String,
    pub title: String,
    pub text: String,
    pub source: String,
}

/// Validates that a URL uses strictly `http://` or `https://` and contains no control characters.
pub fn validate_http_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("URL не может быть пустым.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("URL содержит недопустимые пробелы или управляющие символы.".to_string());
    }

    let lower = trimmed.to_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return Err(
            "Разрешены только безопасные ссылки http:// или https://.".to_string(),
        );
    }

    if lower == "http://" || lower == "https://" {
        return Err("Укажите полный адрес после http:// или https://.".to_string());
    }

    Ok(trimmed.to_string())
}

/// Opens a validated HTTP/HTTPS URL in the OS default browser.
#[tauri::command]
pub fn open_url(url: String) -> Result<String, String> {
    let clean_url = validate_http_url(&url)?;

    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/open")
            .arg(&clean_url)
            .output()
            .map_err(|e| format!("Не удалось открыть ссылку: {}", e))?;

        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(format!("Ошибка открытия ссылки: {}", err));
        }
        return Ok(clean_url);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("cmd")
            .args(["/C", "start", "", &clean_url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Не удалось открыть ссылку в браузере: {}", e))?;
        return Ok(clean_url);
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("xdg-open")
            .arg(&clean_url)
            .spawn()
            .map_err(|e| format!("Не удалось открыть ссылку: {}", e))?;
        Ok(clean_url)
    }
}

/// Reads current text from the local OS clipboard.
#[tauri::command]
pub fn read_local_clipboard() -> Result<String, String> {
    let mut cb = arboard::Clipboard::new()
        .map_err(|e| format!("Не удалось открыть системный буфер обмена: {}", e))?;
    cb.get_text()
        .map_err(|e| format!("В буфере обмена нет текста: {}", e))
}

#[cfg(target_os = "macos")]
fn is_process_running(name: &str) -> bool {
    Command::new("pgrep")
        .args(["-x", name])
        .output()
        .map(|o| o.status.success())
        .unwrap_or(false)
}

#[cfg(target_os = "macos")]
fn run_osascript(script: &str) -> Option<String> {
    let out = Command::new("/usr/bin/osascript")
        .args(["-e", script])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

#[cfg(target_os = "macos")]
fn read_macos_browser() -> Option<BrowserTabContent> {
    let front_app = run_osascript(
        "tell application \"System Events\" to get name of first application process whose frontmost is true",
    )
    .unwrap_or_default();

    let try_chrome_first = front_app.contains("Chrome")
        || (is_process_running("Google Chrome") && !front_app.contains("Safari"));

    let order = if try_chrome_first {
        ["Google Chrome", "Safari"]
    } else {
        ["Safari", "Google Chrome"]
    };

    for browser in order {
        if browser == "Google Chrome" && is_process_running("Google Chrome") {
            let url = run_osascript(
                "tell application \"Google Chrome\" to get URL of active tab of front window",
            )
            .unwrap_or_default();
            let title = run_osascript(
                "tell application \"Google Chrome\" to get title of active tab of front window",
            )
            .unwrap_or_default();
            if !url.is_empty() || !title.is_empty() {
                let text = run_osascript(
                    "tell application \"Google Chrome\" to execute front window's active tab javascript \"document.body ? document.body.innerText.slice(0, 12000) : ''\"",
                )
                .unwrap_or_default();
                return Some(BrowserTabContent {
                    browser: "Google Chrome".to_string(),
                    url,
                    title,
                    text,
                    source: "browser".to_string(),
                });
            }
        }

        if browser == "Safari" && is_process_running("Safari") {
            let url = run_osascript(
                "tell application \"Safari\" to get URL of current tab of front window",
            )
            .unwrap_or_default();
            let title = run_osascript(
                "tell application \"Safari\" to get name of current tab of front window",
            )
            .unwrap_or_default();
            if !url.is_empty() || !title.is_empty() {
                let text = run_osascript(
                    "tell application \"Safari\" to do JavaScript \"document.body ? document.body.innerText.slice(0, 12000) : ''\" in current tab of front window",
                )
                .unwrap_or_default();
                return Some(BrowserTabContent {
                    browser: "Safari".to_string(),
                    url,
                    title,
                    text,
                    source: "browser".to_string(),
                });
            }
        }
    }

    None
}

/// Reads the active browser tab (Safari / Chrome on macOS) or falls back to local clipboard.
#[tauri::command]
pub fn read_active_browser_tab() -> Result<BrowserTabContent, String> {
    #[cfg(target_os = "macos")]
    {
        if let Some(tab) = read_macos_browser() {
            return Ok(tab);
        }
    }

    let clip_text = read_local_clipboard().map_err(|_| {
        "Не удалось прочитать открытую вкладку Safari/Chrome, и буфер обмена пуст. Скопируйте текст страницы и повторите.".to_string()
    })?;

    Ok(BrowserTabContent {
        browser: "Clipboard Fallback".to_string(),
        url: String::new(),
        title: "Текст из буфера обмена".to_string(),
        text: clip_text.chars().take(12000).collect(),
        source: "clipboard_fallback".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_http_url_accepts_http_https_and_rejects_unsafe_schemes() {
        assert_eq!(
            validate_http_url("  https://github.com/deev-infinity/jarvishub  ").unwrap(),
            "https://github.com/deev-infinity/jarvishub"
        );
        assert_eq!(
            validate_http_url("http://127.0.0.1:47821/mobile").unwrap(),
            "http://127.0.0.1:47821/mobile"
        );
        assert!(validate_http_url("javascript:alert(1)").is_err());
        assert!(validate_http_url("file:///etc/passwd").is_err());
        assert!(validate_http_url("https://").is_err());
        assert!(validate_http_url("").is_err());
        assert!(validate_http_url("https://example.com/a b").is_err());
    }

    #[test]
    fn inspect_html_structure_extracts_title_forms_and_keywords() {
        let html = r#"
        <html><head><title>Login Portal</title></head>
        <body><h1>Welcome</h1><form action="/auth" method="post"><input name="email"/></form>
        <a href="/help">Help</a></body></html>
        "#;
        let info = inspect_html_structure(html, &["welcome".to_string(), "missing".to_string()]);
        assert_eq!(info["title"].as_str(), Some("Login Portal"));
        assert_eq!(info["formsCount"].as_u64(), Some(1));
        assert_eq!(info["linksCount"].as_u64(), Some(1));
        assert_eq!(
            info["matchedKeywords"].as_array().map(|a| a.len()),
            Some(1)
        );
    }

    #[tokio::test]
    async fn browser_automate_blocks_unconfirmed_form_submit() {
        let res = browser_automate(
            vec![BrowserAutomationStep {
                action: "submit_form".to_string(),
                url: Some("https://example.com/contact".to_string()),
                keywords: None,
                method: Some("POST".to_string()),
                fields: None,
            }],
            Some(false),
        )
        .await;
        assert!(res.is_err());
        assert!(res.unwrap_err().contains("подтвержден"));
    }
}

pub fn encode_form_urlencoded(fields: &HashMap<String, String>) -> String {
    let pct_encode = |s: &str| -> String {
        let mut out = String::with_capacity(s.len());
        for b in s.as_bytes() {
            match b {
                b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                    out.push(*b as char);
                }
                b' ' => out.push('+'),
                byte => out.push_str(&format!("%{:02X}", byte)),
            }
        }
        out
    };
    let mut keys: Vec<&String> = fields.keys().collect();
    keys.sort();
    keys.into_iter()
        .map(|k| format!("{}={}", pct_encode(k), pct_encode(&fields[k])))
        .collect::<Vec<_>>()
        .join("&")
}

pub fn inspect_html_structure(html: &str, keywords: &[String]) -> serde_json::Value {
    let lower = html.to_lowercase();
    let title = if let Some(s) = lower.find("<title") {
        lower[s..]
            .find('>')
            .and_then(|gt| {
                let start = s + gt + 1;
                lower[start..].find("</title>").map(|end| {
                    html[start..start + end]
                        .split_whitespace()
                        .collect::<Vec<_>>()
                        .join(" ")
                })
            })
            .unwrap_or_default()
    } else {
        String::new()
    };

    let forms_count = lower.matches("<form").count();
    let inputs_count = lower.matches("<input").count();
    let links_count = lower.matches("<a ").count();
    let matched_keywords: Vec<String> = keywords
        .iter()
        .map(|k| k.trim())
        .filter(|k| !k.is_empty() && lower.contains(&k.to_lowercase()))
        .map(|k| k.to_string())
        .collect();

    serde_json::json!({
        "title": title,
        "formsCount": forms_count,
        "inputsCount": inputs_count,
        "linksCount": links_count,
        "matchedKeywords": matched_keywords,
    })
}

#[tauri::command]
pub async fn browser_automate(
    steps: Vec<BrowserAutomationStep>,
    confirm_external_submit: Option<bool>,
) -> Result<BrowserAutomationReport, String> {
    if steps.is_empty() {
        return Err("Список шагов browser_automate не может быть пустым.".to_string());
    }

    let confirmed = confirm_external_submit.unwrap_or(false);
    for step in &steps {
        if step.action.trim().eq_ignore_ascii_case("submit_form") && !confirmed {
            return Err(
                "Отправка внешней формы (submit_form) требует явного подтверждения пользователя (requires_confirmation)."
                    .to_string(),
            );
        }
    }

    let client = Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("JarvisHub-Hands/2.0")
        .build()
        .map_err(|e| format!("Ошибка HTTP-клиента: {}", e))?;

    let mut results = Vec::new();
    let mut succeeded = 0usize;

    for (idx, step) in steps.into_iter().take(15).enumerate() {
        let action = step.action.trim().to_lowercase();
        let started = Instant::now();

        match action.as_str() {
            "fetch_inspect" => {
                let raw_url = step.url.as_deref().unwrap_or("");
                match validate_http_url(raw_url) {
                    Ok(valid_url) => match client.get(&valid_url).send().await {
                        Ok(resp) => {
                            let status = resp.status().as_u16();
                            let body = resp.text().await.unwrap_or_default();
                            let clipped = if body.len() > 200_000 {
                                &body[..body
                                    .char_indices()
                                    .take_while(|(i, _)| *i < 200_000)
                                    .last()
                                    .map(|(i, c)| i + c.len_utf8())
                                    .unwrap_or(0)]
                            } else {
                                &body
                            };
                            let kws = step.keywords.unwrap_or_default();
                            let details = inspect_html_structure(clipped, &kws);
                            let ok = (200..400).contains(&status);
                            if ok {
                                succeeded += 1;
                            }
                            let title_txt = details["title"].as_str().unwrap_or("");
                            results.push(BrowserStepResult {
                                step_index: idx,
                                action,
                                ok,
                                url: Some(valid_url),
                                status: Some(status),
                                latency_ms: started.elapsed().as_millis() as u64,
                                summary: format!(
                                    "HTTP {} • «{}» • форм: {}",
                                    status,
                                    if title_txt.is_empty() {
                                        "без title"
                                    } else {
                                        title_txt
                                    },
                                    details["formsCount"].as_u64().unwrap_or(0)
                                ),
                                details,
                            });
                        }
                        Err(err) => results.push(BrowserStepResult {
                            step_index: idx,
                            action,
                            ok: false,
                            url: Some(valid_url),
                            status: None,
                            latency_ms: started.elapsed().as_millis() as u64,
                            summary: err.to_string(),
                            details: serde_json::json!({}),
                        }),
                    },
                    Err(err) => results.push(BrowserStepResult {
                        step_index: idx,
                        action,
                        ok: false,
                        url: step.url,
                        status: None,
                        latency_ms: 0,
                        summary: err,
                        details: serde_json::json!({}),
                    }),
                }
            }
            "open_tab" => {
                let raw_url = step.url.unwrap_or_default();
                match open_url(raw_url.clone()) {
                    Ok(opened) => {
                        succeeded += 1;
                        results.push(BrowserStepResult {
                            step_index: idx,
                            action,
                            ok: true,
                            url: Some(opened.clone()),
                            status: None,
                            latency_ms: started.elapsed().as_millis() as u64,
                            summary: format!("Открыта вкладка {}", opened),
                            details: serde_json::json!({ "openedUrl": opened }),
                        });
                    }
                    Err(err) => results.push(BrowserStepResult {
                        step_index: idx,
                        action,
                        ok: false,
                        url: Some(raw_url),
                        status: None,
                        latency_ms: 0,
                        summary: err,
                        details: serde_json::json!({}),
                    }),
                }
            }
            "read_active_tab" => match read_active_browser_tab() {
                Ok(tab) => {
                    succeeded += 1;
                    results.push(BrowserStepResult {
                        step_index: idx,
                        action,
                        ok: true,
                        url: if tab.url.is_empty() { None } else { Some(tab.url.clone()) },
                        status: None,
                        latency_ms: started.elapsed().as_millis() as u64,
                        summary: format!("{}: {}", tab.browser, if tab.title.is_empty() { &tab.url } else { &tab.title }),
                        details: serde_json::to_value(tab).unwrap_or_else(|_| serde_json::json!({})),
                    });
                }
                Err(err) => results.push(BrowserStepResult {
                    step_index: idx,
                    action,
                    ok: false,
                    url: None,
                    status: None,
                    latency_ms: 0,
                    summary: err,
                    details: serde_json::json!({}),
                }),
            },
            "submit_form" => {
                let raw_url = step.url.as_deref().unwrap_or("");
                let valid_url = match validate_http_url(raw_url) {
                    Ok(u) => u,
                    Err(err) => {
                        results.push(BrowserStepResult {
                            step_index: idx,
                            action,
                            ok: false,
                            url: step.url,
                            status: None,
                            latency_ms: 0,
                            summary: err,
                            details: serde_json::json!({}),
                        });
                        continue;
                    }
                };
                let fields = step.fields.unwrap_or_default();
                let method = step.method.unwrap_or_else(|| "POST".to_string()).to_uppercase();
                let encoded = encode_form_urlencoded(&fields);
                let req = if method == "GET" {
                    let target = if encoded.is_empty() {
                        valid_url.clone()
                    } else if valid_url.contains('?') {
                        format!("{}&{}", valid_url, encoded)
                    } else {
                        format!("{}?{}", valid_url, encoded)
                    };
                    client.get(&target)
                } else {
                    client
                        .post(&valid_url)
                        .header("content-type", "application/x-www-form-urlencoded")
                        .body(encoded)
                };
                match req.send().await {
                    Ok(resp) => {
                        let status = resp.status().as_u16();
                        let ok = (200..400).contains(&status);
                        if ok {
                            succeeded += 1;
                        }
                        let body = resp.text().await.unwrap_or_default();
                        let preview: String = body.chars().take(600).collect();
                        results.push(BrowserStepResult {
                            step_index: idx,
                            action,
                            ok,
                            url: Some(valid_url),
                            status: Some(status),
                            latency_ms: started.elapsed().as_millis() as u64,
                            summary: format!("{} -> HTTP {}", method, status),
                            details: serde_json::json!({ "responsePreview": preview }),
                        });
                    }
                    Err(err) => results.push(BrowserStepResult {
                        step_index: idx,
                        action,
                        ok: false,
                        url: Some(valid_url),
                        status: None,
                        latency_ms: started.elapsed().as_millis() as u64,
                        summary: err.to_string(),
                        details: serde_json::json!({}),
                    }),
                }
            }
            other => results.push(BrowserStepResult {
                step_index: idx,
                action: other.to_string(),
                ok: false,
                url: step.url,
                status: None,
                latency_ms: 0,
                summary: format!("Неизвестный шаг '{}'. Допустимы: fetch_inspect, open_tab, read_active_tab, submit_form.", other),
                details: serde_json::json!({}),
            }),
        }
    }

    let total = results.len();
    Ok(BrowserAutomationReport {
        ok: succeeded == total && total > 0,
        steps_total: total,
        steps_succeeded: succeeded,
        results,
    })
}

fn percent_encode_query(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len() * 2);
    for b in raw.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            b' ' => out.push('+'),
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

pub fn build_url_or_search_target(query: &str) -> Result<String, String> {
    let clean = query.trim();
    if clean.is_empty() {
        return Err("Укажите URL или поисковый запрос.".to_string());
    }
    let lower = clean.to_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        return validate_http_url(clean);
    }

    if let Some(yt_rest) = clean
        .strip_prefix("youtube:")
        .or_else(|| clean.strip_prefix("yt:"))
        .or_else(|| clean.strip_prefix("ютуб:"))
    {
        let q = yt_rest.trim();
        if q.is_empty() {
            return Ok("https://www.youtube.com".to_string());
        }
        return Ok(format!(
            "https://www.youtube.com/results?search_query={}",
            percent_encode_query(q)
        ));
    }

    if !clean.contains(' ') && clean.contains('.') && !clean.starts_with('.') {
        let candidate = format!("https://{}", clean);
        if validate_http_url(&candidate).is_ok() {
            return Ok(candidate);
        }
    }

    Ok(format!(
        "https://www.google.com/search?q={}",
        percent_encode_query(clean)
    ))
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
fn map_browser_app_name(raw: &str) -> String {
    match raw.trim().to_lowercase().as_str() {
        "chrome" | "google chrome" | "хром" | "гугл хром" => {
            #[cfg(target_os = "macos")]
            {
                "Google Chrome".to_string()
            }
            #[cfg(target_os = "windows")]
            {
                "chrome".to_string()
            }
        }
        "opera" | "опера" => {
            #[cfg(target_os = "macos")]
            {
                "Opera".to_string()
            }
            #[cfg(target_os = "windows")]
            {
                "opera".to_string()
            }
        }
        "safari" | "сафари" => "Safari".to_string(),
        "firefox" | "файрфокс" | "лиса" => "Firefox".to_string(),
        "arc" | "арк" => "Arc".to_string(),
        "edge" | "msedge" | "эдж" => {
            #[cfg(target_os = "macos")]
            {
                "Microsoft Edge".to_string()
            }
            #[cfg(target_os = "windows")]
            {
                "msedge".to_string()
            }
        }
        "yandex" | "яндекс" => "Yandex".to_string(),
        other => other.to_string(),
    }
}

/// Opens a validated URL or Google/YouTube search query, optionally targeting a specific browser.
#[tauri::command]
pub fn open_url_or_search(query: String, browser: Option<String>) -> Result<String, String> {
    let target_url = build_url_or_search_target(&query)?;
    let chosen_browser = browser
        .as_deref()
        .map(str::trim)
        .filter(|b| !b.is_empty() && !b.eq_ignore_ascii_case("default"));

    let Some(browser_raw) = chosen_browser else {
        return open_url(target_url);
    };

    #[cfg(target_os = "macos")]
    {
        let app_name = map_browser_app_name(browser_raw);
        let output = Command::new("/usr/bin/open")
            .args(["-a", &app_name, &target_url])
            .output()
            .map_err(|e| format!("Не удалось открыть '{}' в {}: {}", target_url, app_name, e))?;
        if !output.status.success() {
            // Fallback to default browser if the requested browser isn't installed
            return open_url(target_url);
        }
        return Ok(target_url);
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let exe = map_browser_app_name(browser_raw);
        let res = Command::new("cmd")
            .args(["/C", "start", "", &exe, &target_url])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn();
        if res.is_err() {
            return open_url(target_url);
        }
        return Ok(target_url);
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = browser_raw;
        open_url(target_url)
    }
}

#[cfg(test)]
mod search_tests {
    use super::build_url_or_search_target;

    #[test]
    fn builds_direct_url_domain_youtube_and_google_queries() {
        assert_eq!(
            build_url_or_search_target("https://tauri.app").unwrap(),
            "https://tauri.app"
        );
        assert_eq!(
            build_url_or_search_target("github.com").unwrap(),
            "https://github.com"
        );
        assert_eq!(
            build_url_or_search_target("youtube: lofi beats").unwrap(),
            "https://www.youtube.com/results?search_query=lofi+beats"
        );
        assert_eq!(
            build_url_or_search_target("rust tauri v2").unwrap(),
            "https://www.google.com/search?q=rust+tauri+v2"
        );
    }
}
