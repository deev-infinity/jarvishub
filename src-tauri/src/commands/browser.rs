use std::process::Command;

use serde::{Deserialize, Serialize};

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
}
