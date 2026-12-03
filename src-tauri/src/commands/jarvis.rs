use std::fs;
use std::path::PathBuf;

use chrono::Utc;
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreatedNoteResult {
    pub file_path: String,
    pub file_name: String,
}

/// Creates a physical Markdown note/task file in `<app_data_dir>/notes/` so it can be linked and opened in JarvisHub.
#[tauri::command]
pub fn create_note_file(
    app: AppHandle,
    title: String,
    content: String,
) -> Result<CreatedNoteResult, String> {
    let data_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Не удалось определить app_data_dir: {}", e))?;

    let notes_dir = data_dir.join("notes");
    fs::create_dir_all(&notes_dir).map_err(|e| {
        format!(
            "Не удалось создать директорию заметок '{}': {}",
            notes_dir.display(),
            e
        )
    })?;

    let slug = sanitize_note_filename(&title);
    let stamp = Utc::now().format("%Y%m%d-%H%M%S");
    let file_name = format!("{}-{}.md", slug, stamp);
    let file_path: PathBuf = notes_dir.join(&file_name);

    let markdown = format!(
        "# {}\n\n_Создано JarvisHub • {}_\n\n{}\n",
        title.trim(),
        Utc::now().to_rfc3339(),
        content.trim()
    );

    fs::write(&file_path, markdown)
        .map_err(|e| format!("Не удалось записать заметку '{}': {}", file_path.display(), e))?;

    Ok(CreatedNoteResult {
        file_path: file_path.to_string_lossy().to_string(),
        file_name,
    })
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
}
