use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Arc;

use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqlitePool;
use tauri::{AppHandle, Manager, State};

use crate::network::NetworkState;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedNoteResult {
    pub file_path: String,
    pub file_name: String,
}

/// Creates a physical Markdown/text note file with an explicit fallback default directory.
pub fn create_note_file_with_fallback_dir(
    default_notes_dir: PathBuf,
    title: String,
    content: String,
    filename: Option<String>,
    directory: Option<String>,
) -> Result<CreatedNoteResult, String> {
    let notes_dir = if let Some(dir_raw) = directory.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        match dir_raw.to_lowercase().as_str() {
            "desktop" | "рабочий стол" => dirs::desktop_dir()
                .or_else(dirs::home_dir)
                .unwrap_or_else(std::env::temp_dir),
            "documents" | "notes" | "jarvisnotes" | "документы" => dirs::document_dir()
                .or_else(dirs::home_dir)
                .unwrap_or_else(std::env::temp_dir)
                .join("JarvisNotes"),
            other => crate::commands::files::expand_user_path(other)?,
        }
    } else {
        default_notes_dir
    };

    fs::create_dir_all(&notes_dir).map_err(|e| {
        format!(
            "Не удалось создать директорию заметок '{}': {}",
            notes_dir.display(),
            e
        )
    })?;

    let file_name = if let Some(explicit_name) = filename.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let clean = explicit_name.replace(['/', '\\', '\0'], "-");
        if clean.ends_with(".md") || clean.ends_with(".txt") {
            clean
        } else {
            format!("{}.md", clean)
        }
    } else {
        let slug = sanitize_note_filename(&title);
        let stamp = Utc::now().format("%Y%m%d-%H%M%S");
        format!("{}-{}.md", slug, stamp)
    };
    let file_path: PathBuf = notes_dir.join(&file_name);

    let body = if file_name.ends_with(".txt") {
        format!("{}\n\n{}\n", title.trim(), content.trim())
    } else {
        format!(
            "# {}\n\n_Создано JarvisHub • {}_\n\n{}\n",
            title.trim(),
            Utc::now().to_rfc3339(),
            content.trim()
        )
    };

    fs::write(&file_path, body)
        .map_err(|e| format!("Не удалось записать заметку '{}': {}", file_path.display(), e))?;

    Ok(CreatedNoteResult {
        file_path: file_path.to_string_lossy().to_string(),
        file_name,
    })
}

/// Creates a physical Markdown/text note file in `<app_data_dir>/notes/`, Desktop, or `~/Documents/JarvisNotes`.
#[tauri::command]
pub fn create_note_file(
    app: AppHandle,
    title: String,
    content: String,
    filename: Option<String>,
    directory: Option<String>,
) -> Result<CreatedNoteResult, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Не удалось определить app_data_dir: {}", e))?;
    create_note_file_with_fallback_dir(
        data_dir.join("notes"),
        title,
        content,
        filename,
        directory,
    )
}

/// Proxies a Gemini API `generateContent` request through Rust to avoid WebView CORS/CSP limitations.
#[tauri::command]
pub async fn jarvis_gemini_generate(
    api_key: String,
    model: String,
    payload: Value,
) -> Result<Value, String> {
    let clean_key = api_key.trim();
    if clean_key.is_empty() {
        return Err("Gemini API ключ не задан".to_string());
    }

    let trimmed_model = model.trim().trim_start_matches("models/");
    let clean_model = if trimmed_model.is_empty() {
        "gemini-3.5-flash-lite"
    } else {
        trimmed_model
    };

    let url = format!(
        "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent",
        clean_model
    );

    let client = Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .build()
        .map_err(|e| format!("Ошибка HTTP-клиента: {}", e))?;

    let resp = client
        .post(&url)
        .header("x-goog-api-key", clean_key)
        .json(&payload)
        .send()
        .await
        .map_err(|e| format!("Ошибка соединения с Gemini API: {}", e))?;

    let status = resp.status();
    let json_val: Value = resp
        .json()
        .await
        .map_err(|e| format!("Некорректный JSON-ответ Gemini API: {}", e))?;

    if !status.is_success() {
        let err_msg = json_val
            .get("error")
            .and_then(|e| e.get("message"))
            .and_then(|m| m.as_str())
            .unwrap_or("Ошибка запроса к Gemini API");
        return Err(format!("Gemini API ({}): {}", status, err_msg));
    }

    Ok(json_val)
}

/// Resolves the best available Gemini Live API (`bidiGenerateContent`) model for the configured API key.
#[tauri::command]
pub async fn jarvis_resolve_live_model(api_key: String) -> Result<String, String> {
    let clean_key = api_key.trim();
    if clean_key.is_empty() {
        return Err("Gemini API ключ не задан".to_string());
    }

    let fallback = "models/gemini-2.5-flash-native-audio-preview-12-2025".to_string();

    let client = match Client::builder()
        .timeout(std::time::Duration::from_secs(12))
        .build()
    {
        Ok(c) => c,
        Err(_) => return Ok(fallback),
    };

    let resp = match client
        .get("https://generativelanguage.googleapis.com/v1beta/models")
        .header("x-goog-api-key", clean_key)
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r,
        _ => return Ok(fallback),
    };

    let json_val: Value = match resp.json().await {
        Ok(v) => v,
        Err(_) => return Ok(fallback),
    };

    let bidi_models: Vec<String> = json_val
        .get("models")
        .and_then(|m| m.as_array())
        .map(|arr| {
            arr.iter()
                .filter(|item| {
                    item.get("supportedGenerationMethods")
                        .and_then(|m| m.as_array())
                        .map(|methods| {
                            methods
                                .iter()
                                .any(|v| v.as_str() == Some("bidiGenerateContent"))
                        })
                        .unwrap_or(false)
                })
                .filter_map(|item| item.get("name").and_then(|n| n.as_str()))
                .map(|s| s.to_string())
                .collect()
        })
        .unwrap_or_default();

    if let Some(exact) = bidi_models.iter().find(|m| *m == &fallback) {
        return Ok(exact.clone());
    }
    if let Some(native_audio) = bidi_models.iter().find(|m| m.contains("native-audio")) {
        return Ok(native_audio.clone());
    }
    if let Some(first_bidi) = bidi_models.into_iter().next() {
        return Ok(first_bidi);
    }

    Ok(fallback)
}

#[cfg(target_os = "macos")]
const KEYCHAIN_SERVICE: &str = "com.jarvishub.app.gemini_api_key";
#[cfg(target_os = "macos")]
const KEYCHAIN_ACCOUNT: &str = "gemini_api_key";

fn format_keychain_upsert_script(service: &str, account: &str, secret: &str) -> String {
    let encoded_hex = hex::encode(secret.as_bytes());
    format!(
        "add-generic-password -U -a {} -s {} -T /usr/bin/security -X {}\n",
        account, service, encoded_hex
    )
}

#[cfg(target_os = "macos")]
fn read_gemini_key_from_keychain() -> Result<Option<String>, String> {
    let output = Command::new("/usr/bin/security")
        .args([
            "find-generic-password",
            "-a",
            KEYCHAIN_ACCOUNT,
            "-s",
            KEYCHAIN_SERVICE,
            "-w",
        ])
        .output()
        .map_err(|e| format!("Не удалось обратиться к macOS Keychain: {}", e))?;

    if !output.status.success() {
        return Ok(None);
    }

    let val = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if val.is_empty() {
        Ok(None)
    } else {
        Ok(Some(val))
    }
}

#[cfg(target_os = "macos")]
fn write_gemini_key_to_keychain(api_key: &str) -> Result<(), String> {
    let clean = api_key.trim();
    if clean.is_empty() {
        let _ = Command::new("/usr/bin/security")
            .args([
                "delete-generic-password",
                "-a",
                KEYCHAIN_ACCOUNT,
                "-s",
                KEYCHAIN_SERVICE,
            ])
            .output();
        return Ok(());
    }

    let mut child = Command::new("/usr/bin/security")
        .arg("-i")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Не удалось запустить macOS security CLI: {}", e))?;

    if let Some(mut stdin) = child.stdin.take() {
        let script = format_keychain_upsert_script(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT, clean);
        stdin
            .write_all(script.as_bytes())
            .map_err(|e| format!("Ошибка записи ключа в Keychain stdin: {}", e))?;
    }

    let output = child
        .wait_with_output()
        .map_err(|e| format!("Ошибка ожидания macOS security CLI: {}", e))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!(
            "Не удалось сохранить ключ в macOS Keychain: {}",
            if err.is_empty() { "отказ доступа" } else { &err }
        ));
    }

    Ok(())
}

/// Loads Gemini API key securely (migrating legacy plaintext SQLite entries to macOS Keychain).
pub async fn load_gemini_api_key(pool: &SqlitePool) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        if let Some(kc_val) = read_gemini_key_from_keychain()? {
            let _ = sqlx::query("DELETE FROM app_settings WHERE key = 'gemini_api_key'")
                .execute(pool)
                .await;
            return Ok(kc_val);
        }

        let legacy: Option<String> = sqlx::query_scalar::<_, String>(
            "SELECT value FROM app_settings WHERE key = 'gemini_api_key' LIMIT 1",
        )
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

        if let Some(legacy_key) = legacy {
            if write_gemini_key_to_keychain(&legacy_key).is_ok() {
                let _ = sqlx::query("DELETE FROM app_settings WHERE key = 'gemini_api_key'")
                    .execute(pool)
                    .await;
            }
            return Ok(legacy_key);
        }

        Ok(String::new())
    }

    #[cfg(not(target_os = "macos"))]
    {
        let stored: Option<String> = sqlx::query_scalar::<_, String>(
            "SELECT value FROM app_settings WHERE key = 'gemini_api_key' LIMIT 1",
        )
        .fetch_optional(pool)
        .await
        .map_err(|e| format!("Ошибка чтения настройки ключа: {}", e))?;
        Ok(stored.map(|s| s.trim().to_string()).unwrap_or_default())
    }
}

/// Stores Gemini API key into macOS Keychain (and removes plaintext entries from SQLite on macOS).
pub async fn store_gemini_api_key(pool: &SqlitePool, api_key: &str) -> Result<(), String> {
    let clean = api_key.trim();

    #[cfg(target_os = "macos")]
    {
        write_gemini_key_to_keychain(clean)?;
        sqlx::query("DELETE FROM app_settings WHERE key = 'gemini_api_key'")
            .execute(pool)
            .await
            .map_err(|e| format!("Ошибка очистки устаревшего ключа в БД: {}", e))?;
        Ok(())
    }

    #[cfg(not(target_os = "macos"))]
    {
        if clean.is_empty() {
            sqlx::query("DELETE FROM app_settings WHERE key = 'gemini_api_key'")
                .execute(pool)
                .await
                .map_err(|e| format!("Ошибка удаления ключа: {}", e))?;
        } else {
            sqlx::query(
                "INSERT INTO app_settings (key, value) VALUES ('gemini_api_key', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            )
            .bind(clean)
            .execute(pool)
            .await
            .map_err(|e| format!("Ошибка сохранения ключа: {}", e))?;
        }
        Ok(())
    }
}

#[tauri::command]
pub async fn get_gemini_api_key(state: State<'_, Arc<NetworkState>>) -> Result<String, String> {
    load_gemini_api_key(&state.db_pool).await
}

#[tauri::command]
pub async fn save_gemini_api_key(
    state: State<'_, Arc<NetworkState>>,
    api_key: String,
) -> Result<(), String> {
    store_gemini_api_key(&state.db_pool, &api_key).await
}

pub fn sanitize_note_filename(title: &str) -> String {
    let cleaned: String = title
        .trim()
        .chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else if c.is_whitespace() {
                '-'
            } else {
                '_'
            }
        })
        .collect();

    let collapsed = cleaned.trim_matches(['-', '_']).to_string();
    if collapsed.is_empty() {
        "jarvis-note".to_string()
    } else {
        collapsed.chars().take(48).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_note_filename_handles_unicode_and_symbols() {
        assert_eq!(sanitize_note_filename("План релиза v2!"), "План-релиза-v2");
        assert_eq!(sanitize_note_filename("///..."), "jarvis-note");
    }

    #[test]
    fn keychain_script_encodes_secret_as_hex_without_plaintext() {
        let secret = "mock-secret-key-with-\"quotes\"-123";
        let script = format_keychain_upsert_script(
            "com.jarvishub.app.gemini_api_key",
            "gemini_api_key",
            secret,
        );
        assert!(script.contains("add-generic-password -U -a gemini_api_key"));
        assert!(script.contains("-T /usr/bin/security -X "));
        assert!(!script.contains(secret));
        assert!(script.contains(&hex::encode(secret.as_bytes())));
    }
}
