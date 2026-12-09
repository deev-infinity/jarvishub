use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const MAX_READ_BYTES: usize = 32 * 1024;
const MAX_NOTEPAD_READ_BYTES: usize = 512 * 1024;
const MAX_ATTACHMENT_TEXT_BYTES: usize = 64 * 1024;
const MAX_ATTACHMENT_MEDIA_BYTES: u64 = 6 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatAttachmentReadResult {
    pub kind: String,
    pub path: String,
    pub name: String,
    pub extension: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub base64: Option<String>,
    pub text_content: Option<String>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantFileResult {
    pub path: String,
    pub name: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssistantReadResult {
    pub path: String,
    pub name: String,
    pub content: String,
    pub total_bytes: u64,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FsDirResult {
    pub path: String,
    pub created: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FsTransferOpResult {
    pub source_path: String,
    pub destination_path: String,
    pub mode: String,
    pub is_dir: bool,
}

/// Expands leading `~` or `~/` / `~\` to the current user's home directory.
pub fn expand_user_path(raw: &str) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("Путь не может быть пустым.".to_string());
    }

    if trimmed == "~" || trimmed.starts_with("~/") || trimmed.starts_with("~\\") {
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(PathBuf::from)
            .ok_or_else(|| "Не удалось определить домашнюю директорию пользователя.".to_string())?;
        let suffix = trimmed
            .trim_start_matches('~')
            .trim_start_matches(['/', '\\']);
        if suffix.is_empty() {
            return Ok(home);
        }
        return Ok(home.join(suffix));
    }

    Ok(PathBuf::from(trimmed))
}

fn copy_dir_recursive(src: &Path, dst: &Path) -> Result<(), String> {
    fs::create_dir_all(dst).map_err(|e| {
        format!(
            "Не удалось создать целевую папку '{}': {}",
            dst.display(),
            e
        )
    })?;

    for entry in fs::read_dir(src)
        .map_err(|e| format!("Не удалось прочитать папку '{}': {}", src.display(), e))?
    {
        let entry =
            entry.map_err(|e| format!("Ошибка чтения элемента в '{}': {}", src.display(), e))?;
        let entry_path = entry.path();
        let target_path = dst.join(entry.file_name());
        if entry_path.is_dir() {
            copy_dir_recursive(&entry_path, &target_path)?;
        } else {
            fs::copy(&entry_path, &target_path).map_err(|e| {
                format!(
                    "Не удалось скопировать '{}' в '{}': {}",
                    entry_path.display(),
                    target_path.display(),
                    e
                )
            })?;
        }
    }

    Ok(())
}

pub fn create_directory_impl(path: &str) -> Result<FsDirResult, String> {
    let target = expand_user_path(path)?;
    if target.is_file() {
        return Err(format!(
            "По указанному пути уже существует файл (а не папка): {}",
            target.display()
        ));
    }
    let already_exists = target.is_dir();
    fs::create_dir_all(&target).map_err(|e| {
        format!(
            "Не удалось создать папку '{}': {}",
            target.display(),
            e
        )
    })?;

    Ok(FsDirResult {
        path: target.to_string_lossy().to_string(),
        created: !already_exists,
    })
}

pub fn move_or_copy_impl(
    source_path: &str,
    destination_path: &str,
    mode: &str,
) -> Result<FsTransferOpResult, String> {
    let normalized_mode = mode.trim().to_lowercase();
    if normalized_mode != "move" && normalized_mode != "copy" {
        return Err(format!(
            "Неподдерживаемый режим '{}'. Используйте 'move' или 'copy'.",
            mode
        ));
    }

    let src = expand_user_path(source_path)?;
    if !src.exists() {
        return Err(format!(
            "Исходный файл или папка не найдены на диске: {}",
            src.display()
        ));
    }

    let dst_raw = expand_user_path(destination_path)?;
    let src_name = src
        .file_name()
        .ok_or_else(|| format!("Некорректное имя источника: {}", src.display()))?;

    let final_dst = if dst_raw.is_dir() {
        dst_raw.join(src_name)
    } else {
        dst_raw
    };

    if src == final_dst {
        return Err(format!(
            "Источник и назначение совпадают: {}",
            src.display()
        ));
    }

    let is_dir = src.is_dir();
    if is_dir && final_dst.starts_with(&src) {
        return Err(format!(
            "Нельзя переместить или скопировать папку внутрь самой себя ('{}' -> '{}').",
            src.display(),
            final_dst.display()
        ));
    }

    if final_dst.exists() {
        return Err(format!(
            "В месте назначения уже существует файл или папка: {}",
            final_dst.display()
        ));
    }

    if let Some(parent) = final_dst.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            format!(
                "Не удалось создать родительскую папку '{}': {}",
                parent.display(),
                e
            )
        })?;
    }

    if normalized_mode == "copy" {
        if is_dir {
            copy_dir_recursive(&src, &final_dst)?;
        } else {
            fs::copy(&src, &final_dst).map_err(|e| {
                format!(
                    "Не удалось скопировать '{}' в '{}': {}",
                    src.display(),
                    final_dst.display(),
                    e
                )
            })?;
        }
    } else if fs::rename(&src, &final_dst).is_err() {
        // Cross-filesystem fallback: copy recursively and remove source
        if is_dir {
            copy_dir_recursive(&src, &final_dst)?;
            fs::remove_dir_all(&src).map_err(|e| {
                format!(
                    "Скопировано в '{}', но не удалось удалить исходную папку '{}': {}",
                    final_dst.display(),
                    src.display(),
                    e
                )
            })?;
        } else {
            fs::copy(&src, &final_dst).map_err(|e| {
                format!(
                    "Не удалось перенести '{}' в '{}': {}",
                    src.display(),
                    final_dst.display(),
                    e
                )
            })?;
            fs::remove_file(&src).map_err(|e| {
                format!(
                    "Скопировано в '{}', но не удалось удалить исходный файл '{}': {}",
                    final_dst.display(),
                    src.display(),
                    e
                )
            })?;
        }
    }

    Ok(FsTransferOpResult {
        source_path: src.to_string_lossy().to_string(),
        destination_path: final_dst.to_string_lossy().to_string(),
        mode: normalized_mode,
        is_dir,
    })
}

fn resolve_target_path(
    app: Option<&AppHandle>,
    path_or_name: &str,
    target_dir: Option<&str>,
) -> Result<PathBuf, String> {
    let trimmed = path_or_name.trim();
    if trimmed.is_empty() {
        return Err("Путь или имя файла не могут быть пустыми.".to_string());
    }

    let raw_path = Path::new(trimmed);
    if raw_path.is_absolute() {
        return Ok(raw_path.to_path_buf());
    }

    if let Some(dir) = target_dir.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(PathBuf::from(dir).join(trimmed));
    }

    if let Some(app_handle) = app {
        let data_dir = app_handle
            .path()
            .app_data_dir()
            .map_err(|e| format!("Не удалось определить app_data_dir: {}", e))?;
        return Ok(data_dir.join("workspace").join(trimmed));
    }

    Ok(std::env::temp_dir().join("jarvishub_workspace").join(trimmed))
}

pub fn create_file_impl(
    app: Option<&AppHandle>,
    path_or_name: &str,
    content: &str,
    target_dir: Option<&str>,
    overwrite: bool,
) -> Result<AssistantFileResult, String> {
    let dest = resolve_target_path(app, path_or_name, target_dir)?;

    if dest.exists() && !overwrite {
        return Err(format!(
            "Файл уже существует: '{}'. Укажите overwrite: true для перезаписи.",
            dest.display()
        ));
    }

    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| {
            format!("Не удалось создать директорию '{}': {}", parent.display(), e)
        })?;
    }

    fs::write(&dest, content)
        .map_err(|e| format!("Не удалось записать файл '{}': {}", dest.display(), e))?;

    let size_bytes = fs::metadata(&dest).map(|m| m.len()).unwrap_or(content.len() as u64);
    let name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("file")
        .to_string();

    Ok(AssistantFileResult {
        path: dest.to_string_lossy().to_string(),
        name,
        size_bytes,
    })
}

pub fn read_file_impl(path: &str) -> Result<AssistantReadResult, String> {
    let target = Path::new(path.trim());
    if !target.exists() {
        return Err(format!("Файл не найден на диске: {}", path));
    }
    if target.is_dir() {
        return Err(format!("Указанный путь является папкой, а не файлом: {}", path));
    }

    let meta = fs::metadata(target)
        .map_err(|e| format!("Не удалось прочитать метаданные '{}': {}", path, e))?;
    let total_bytes = meta.len();

    let mut file = fs::File::open(target)
        .map_err(|e| format!("Не удалось открыть файл '{}': {}", path, e))?;

    let to_read = (total_bytes as usize).min(MAX_READ_BYTES);
    let mut buf = vec![0u8; to_read];
    let n = file
        .read(&mut buf)
        .map_err(|e| format!("Ошибка чтения файла '{}': {}", path, e))?;
    buf.truncate(n);

    let content = String::from_utf8_lossy(&buf).into_owned();
    let truncated = total_bytes > MAX_READ_BYTES as u64;
    let name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();

    Ok(AssistantReadResult {
        path: target.to_string_lossy().to_string(),
        name,
        content,
        total_bytes,
        truncated,
    })
}

pub fn edit_file_impl(
    path: &str,
    content: &str,
    mode: &str,
) -> Result<AssistantFileResult, String> {
    let target = Path::new(path.trim());
    if !target.exists() {
        return Err(format!("Файл не найден на диске: {}", path));
    }
    if target.is_dir() {
        return Err(format!("Нельзя редактировать директорию как файл: {}", path));
    }

    let normalized_mode = mode.trim().to_lowercase();
    let updated = match normalized_mode.as_str() {
        "replace" => content.to_string(),
        "append" => {
            let existing = fs::read_to_string(target)
                .map_err(|e| format!("Не удалось прочитать файл '{}': {}", path, e))?;
            if existing.is_empty() || existing.ends_with('\n') {
                format!("{}{}", existing, content)
            } else {
                format!("{}\n{}", existing, content)
            }
        }
        other => {
            return Err(format!(
                "Неподдерживаемый режим '{}'. Используйте 'append' или 'replace'.",
                other
            ));
        }
    };

    fs::write(target, updated)
        .map_err(|e| format!("Не удалось обновить файл '{}': {}", path, e))?;

    let size_bytes = fs::metadata(target).map(|m| m.len()).unwrap_or(0);
    let name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();

    Ok(AssistantFileResult {
        path: target.to_string_lossy().to_string(),
        name,
        size_bytes,
    })
}

#[tauri::command]
pub fn assistant_create_file(
    app: AppHandle,
    path_or_name: String,
    content: String,
    target_dir: Option<String>,
    overwrite: Option<bool>,
) -> Result<AssistantFileResult, String> {
    create_file_impl(
        Some(&app),
        &path_or_name,
        &content,
        target_dir.as_deref(),
        overwrite.unwrap_or(false),
    )
}

#[tauri::command]
pub fn assistant_read_file(path: String) -> Result<AssistantReadResult, String> {
    read_file_impl(&path)
}

pub fn read_text_file_full_impl(path: &str) -> Result<AssistantReadResult, String> {
    let target = Path::new(path.trim());
    if !target.exists() {
        return Err(format!("Файл не найден на диске: {}", path));
    }
    if target.is_dir() {
        return Err(format!("Указанный путь является папкой, а не файлом: {}", path));
    }

    let meta = fs::metadata(target)
        .map_err(|e| format!("Не удалось прочитать метаданные '{}': {}", path, e))?;
    let total_bytes = meta.len();

    let mut file = fs::File::open(target)
        .map_err(|e| format!("Не удалось открыть файл '{}': {}", path, e))?;

    let to_read = (total_bytes as usize).min(MAX_NOTEPAD_READ_BYTES);
    let mut buf = vec![0u8; to_read];
    let n = file
        .read(&mut buf)
        .map_err(|e| format!("Ошибка чтения файла '{}': {}", path, e))?;
    buf.truncate(n);

    if buf[..buf.len().min(4096)].contains(&0) {
        return Err("Этот файл содержит бинарные данные и не может быть открыт в Блокноте.".to_string());
    }

    let content = String::from_utf8_lossy(&buf).into_owned();
    let truncated = total_bytes > MAX_NOTEPAD_READ_BYTES as u64;
    let name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();

    Ok(AssistantReadResult {
        path: target.to_string_lossy().to_string(),
        name,
        content,
        total_bytes,
        truncated,
    })
}

fn image_mime_for_ext(ext: &str) -> Option<&'static str> {
    match ext {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        "gif" => Some("image/gif"),
        _ => None,
    }
}

fn extract_office_doc_text(path: &Path, ext: &str) -> Option<String> {
    if !matches!(ext, "docx" | "doc" | "rtf") {
        return None;
    }
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("/usr/bin/textutil")
            .args(["-convert", "txt", "-stdout"])
            .arg(path)
            .output()
            .ok()?;
        if out.status.success() {
            let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !txt.is_empty() {
                return Some(txt);
            }
        }
    }
    #[cfg(target_os = "windows")]
    {
        if ext == "docx" {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let escaped = path.to_string_lossy().replace('\'', "''");
            let ps = format!(
                r#"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::OpenRead('{escaped}')
try {{
  $entry = $zip.GetEntry('word/document.xml')
  if ($entry) {{
    $sr = New-Object System.IO.StreamReader($entry.Open(), [System.Text.Encoding]::UTF8)
    $xml = $sr.ReadToEnd(); $sr.Close()
    $xml = $xml -replace '</w:p>', "`n"
    $plain = [System.Text.RegularExpressions.Regex]::Replace($xml, '<[^>]+>', '')
    [System.Net.WebUtility]::HtmlDecode($plain)
  }}
}} finally {{ $zip.Dispose() }}
"#
            );
            let out = std::process::Command::new("powershell")
                .args(["-NoProfile", "-NonInteractive", "-Command", &ps])
                .creation_flags(CREATE_NO_WINDOW)
                .output()
                .ok()?;
            if out.status.success() {
                let txt = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !txt.is_empty() {
                    return Some(txt);
                }
            }
        }
    }
    let _ = path;
    None
}

pub fn read_chat_attachment_impl(path: &str) -> Result<ChatAttachmentReadResult, String> {
    let target = Path::new(path.trim());
    if !target.exists() {
        return Err(format!("Файл не найден на диске: {}", path));
    }
    if target.is_dir() {
        return Err(format!("Нельзя прикрепить папку, выберите файл: {}", path));
    }

    let meta = fs::metadata(target)
        .map_err(|e| format!("Не удалось прочитать метаданные '{}': {}", path, e))?;
    let size_bytes = meta.len();
    let name = target
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("file")
        .to_string();
    let ext = target
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_default();
    let path_str = target.to_string_lossy().to_string();

    if let Some(mime) = image_mime_for_ext(&ext) {
        if size_bytes > MAX_ATTACHMENT_MEDIA_BYTES {
            return Err(format!(
                "Изображение слишком велико ({} МБ, максимум 6 МБ).",
                size_bytes / (1024 * 1024)
            ));
        }
        let bytes = fs::read(target)
            .map_err(|e| format!("Не удалось прочитать изображение '{}': {}", path, e))?;
        let b64 = crate::commands::vision::encode_base64(&bytes);
        return Ok(ChatAttachmentReadResult {
            kind: "image".to_string(),
            path: path_str,
            name,
            extension: ext,
            mime_type: mime.to_string(),
            size_bytes,
            base64: Some(b64),
            text_content: None,
            truncated: false,
        });
    }

    if ext == "pdf" {
        if size_bytes > MAX_ATTACHMENT_MEDIA_BYTES {
            return Err(format!(
                "PDF-файл слишком велик ({} МБ, максимум 6 МБ).",
                size_bytes / (1024 * 1024)
            ));
        }
        let bytes = fs::read(target)
            .map_err(|e| format!("Не удалось прочитать PDF '{}': {}", path, e))?;
        let b64 = crate::commands::vision::encode_base64(&bytes);
        return Ok(ChatAttachmentReadResult {
            kind: "pdf".to_string(),
            path: path_str,
            name,
            extension: ext,
            mime_type: "application/pdf".to_string(),
            size_bytes,
            base64: Some(b64),
            text_content: None,
            truncated: false,
        });
    }

    if let Some(extracted) = extract_office_doc_text(target, &ext) {
        let truncated = extracted.len() > MAX_ATTACHMENT_TEXT_BYTES;
        let snippet: String = extracted.chars().take(MAX_ATTACHMENT_TEXT_BYTES).collect();
        return Ok(ChatAttachmentReadResult {
            kind: "text".to_string(),
            path: path_str,
            name,
            extension: ext,
            mime_type: "text/plain".to_string(),
            size_bytes,
            base64: None,
            text_content: Some(snippet),
            truncated,
        });
    }

    let mut file = fs::File::open(target)
        .map_err(|e| format!("Не удалось открыть файл '{}': {}", path, e))?;
    let to_read = (size_bytes as usize).min(MAX_ATTACHMENT_TEXT_BYTES);
    let mut buf = vec![0u8; to_read];
    let n = file
        .read(&mut buf)
        .map_err(|e| format!("Ошибка чтения файла '{}': {}", path, e))?;
    buf.truncate(n);

    if buf[..buf.len().min(4096)].contains(&0) {
        return Ok(ChatAttachmentReadResult {
            kind: "binary".to_string(),
            path: path_str,
            name,
            extension: ext,
            mime_type: "application/octet-stream".to_string(),
            size_bytes,
            base64: None,
            text_content: None,
            truncated: false,
        });
    }

    let text_content = String::from_utf8_lossy(&buf).into_owned();
    let truncated = size_bytes > MAX_ATTACHMENT_TEXT_BYTES as u64;
    Ok(ChatAttachmentReadResult {
        kind: "text".to_string(),
        path: path_str,
        name,
        extension: ext,
        mime_type: "text/plain".to_string(),
        size_bytes,
        base64: None,
        text_content: Some(text_content),
        truncated,
    })
}

#[tauri::command]
pub fn read_text_file_full(path: String) -> Result<AssistantReadResult, String> {
    read_text_file_full_impl(&path)
}

#[tauri::command]
pub fn read_chat_attachment(path: String) -> Result<ChatAttachmentReadResult, String> {
    read_chat_attachment_impl(&path)
}

#[tauri::command]
pub fn assistant_edit_file(
    path: String,
    content: String,
    mode: String,
) -> Result<AssistantFileResult, String> {
    edit_file_impl(&path, &content, &mode)
}

#[tauri::command]
pub fn fs_create_directory(path: String) -> Result<FsDirResult, String> {
    create_directory_impl(&path)
}

#[tauri::command]
pub fn fs_move_or_copy(
    source_path: String,
    destination_path: String,
    mode: String,
) -> Result<FsTransferOpResult, String> {
    move_or_copy_impl(&source_path, &destination_path, &mode)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn create_file_blocks_overwrite_unless_explicitly_allowed() {
        let dir = std::env::temp_dir().join(format!("jarvis_files_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let dir_str = dir.to_string_lossy().to_string();
        let created = create_file_impl(None, "hello.txt", "v1", Some(&dir_str), false).unwrap();
        assert_eq!(created.name, "hello.txt");

        let blocked = create_file_impl(None, "hello.txt", "v2", Some(&dir_str), false);
        assert!(blocked.is_err());

        let overwritten = create_file_impl(None, "hello.txt", "v2", Some(&dir_str), true).unwrap();
        assert_eq!(fs::read_to_string(&overwritten.path).unwrap(), "v2");

        let appended = edit_file_impl(&overwritten.path, "line2", "append").unwrap();
        assert_eq!(fs::read_to_string(&appended.path).unwrap(), "v2\nline2");

        let replaced = edit_file_impl(&appended.path, "fresh", "replace").unwrap();
        assert_eq!(fs::read_to_string(&replaced.path).unwrap(), "fresh");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn read_file_caps_output_at_32kb() {
        let file_path = std::env::temp_dir().join(format!("jarvis_big_read_{}.txt", std::process::id()));
        let big = "A".repeat(40 * 1024);
        fs::write(&file_path, &big).unwrap();

        let res = read_file_impl(&file_path.to_string_lossy()).unwrap();
        assert!(res.truncated);
        assert_eq!(res.total_bytes, 40 * 1024);
        assert_eq!(res.content.len(), MAX_READ_BYTES);

        let _ = fs::remove_file(&file_path);
    }

    #[test]
    fn create_directory_and_move_or_copy_work_cleanly() {
        let base = std::env::temp_dir().join(format!("jarvis_fs_tools_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);

        let sub_a = base.join("folder_a").join("nested");
        let dir_res = create_directory_impl(&sub_a.to_string_lossy()).unwrap();
        assert!(dir_res.created);
        assert!(sub_a.is_dir());

        // Idempotent second call
        let dir_res_again = create_directory_impl(&sub_a.to_string_lossy()).unwrap();
        assert!(!dir_res_again.created);

        let src_file = base.join("track.txt");
        fs::write(&src_file, "audio-bytes").unwrap();

        // Copy into existing folder_a/nested
        let copied = move_or_copy_impl(
            &src_file.to_string_lossy(),
            &sub_a.to_string_lossy(),
            "copy",
        )
        .unwrap();
        assert!(Path::new(&copied.destination_path).exists());
        assert!(src_file.exists());

        // Conflict fails cleanly
        assert!(move_or_copy_impl(
            &src_file.to_string_lossy(),
            &sub_a.to_string_lossy(),
            "copy"
        )
        .is_err());

        // Move to new folder
        let dest_b = base.join("folder_b");
        create_directory_impl(&dest_b.to_string_lossy()).unwrap();
        let moved = move_or_copy_impl(
            &src_file.to_string_lossy(),
            &dest_b.to_string_lossy(),
            "move",
        )
        .unwrap();
        assert!(!src_file.exists());
        assert!(Path::new(&moved.destination_path).exists());

        // Tilde expansion smoke test
        let expanded = expand_user_path("~/Desktop").unwrap();
        assert!(expanded.ends_with("Desktop"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn notepad_and_chat_attachment_readers_handle_text_binary_and_images() {
        let dir = std::env::temp_dir().join(format!("jarvis_notepad_attach_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let md_path = dir.join("notes.md");
        fs::write(&md_path, "# Title\nHello Notepad").unwrap();
        let full = read_text_file_full_impl(&md_path.to_string_lossy()).unwrap();
        assert_eq!(full.content, "# Title\nHello Notepad");
        assert!(!full.truncated);

        let att_txt = read_chat_attachment_impl(&md_path.to_string_lossy()).unwrap();
        assert_eq!(att_txt.kind, "text");
        assert_eq!(att_txt.text_content.as_deref(), Some("# Title\nHello Notepad"));

        let png_path = dir.join("tiny.png");
        fs::write(&png_path, &[0x89, b'P', b'N', b'G', 0x00, 0x01]).unwrap();
        assert!(read_text_file_full_impl(&png_path.to_string_lossy()).is_err());
        let att_img = read_chat_attachment_impl(&png_path.to_string_lossy()).unwrap();
        assert_eq!(att_img.kind, "image");
        assert_eq!(att_img.mime_type, "image/png");
        assert!(att_img.base64.is_some());

        let bin_path = dir.join("blob.bin");
        fs::write(&bin_path, &[0x00, 0xFF, 0x10, 0x20]).unwrap();
        let att_bin = read_chat_attachment_impl(&bin_path.to_string_lossy()).unwrap();
        assert_eq!(att_bin.kind, "binary");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn list_or_manage_files_lists_creates_renames_and_copies() {
        let base = std::env::temp_dir().join(format!("jarvis_list_manage_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let sub = base.join("docs");
        list_or_manage_files_impl("mkdir", &sub.to_string_lossy(), None).unwrap();
        let file_a = sub.join("note.txt");
        fs::write(&file_a, "hello").unwrap();

        let listed = list_or_manage_files_impl("list", &sub.to_string_lossy(), None).unwrap();
        assert_eq!(listed["count"].as_u64(), Some(1));

        list_or_manage_files_impl("rename", &file_a.to_string_lossy(), Some("renamed.txt")).unwrap();
        assert!(sub.join("renamed.txt").exists());

        let _ = fs::remove_dir_all(&base);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ManagedFileEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size_bytes: u64,
}

pub fn list_or_manage_files_impl(
    action: &str,
    path: &str,
    target: Option<&str>,
) -> Result<serde_json::Value, String> {
    let act = action.trim().to_lowercase();
    let clean_path = expand_user_path(path)?;

    match act.as_str() {
        "list" | "ls" | "dir" => {
            if !clean_path.exists() {
                return Err(format!("Папка не найдена: {}", clean_path.display()));
            }
            if !clean_path.is_dir() {
                return Err(format!("Путь не является папкой: {}", clean_path.display()));
            }
            let mut entries = Vec::new();
            let rd = fs::read_dir(&clean_path)
                .map_err(|e| format!("Не удалось прочитать папку '{}': {}", clean_path.display(), e))?;
            for entry in rd.flatten().take(200) {
                let p = entry.path();
                let meta = entry.metadata().ok();
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('.') {
                    continue;
                }
                entries.push(ManagedFileEntry {
                    name,
                    path: p.to_string_lossy().to_string(),
                    is_dir: meta.as_ref().map(|m| m.is_dir()).unwrap_or(false),
                    size_bytes: meta.as_ref().map(|m| if m.is_dir() { 0 } else { m.len() }).unwrap_or(0),
                });
            }
            entries.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
            Ok(serde_json::json!({
                "ok": true,
                "action": "list",
                "path": clean_path.to_string_lossy(),
                "count": entries.len(),
                "entries": entries,
            }))
        }
        "mkdir" | "create_dir" => {
            let res = create_directory_impl(&clean_path.to_string_lossy())?;
            Ok(serde_json::json!({
                "ok": true,
                "action": "mkdir",
                "path": res.path,
                "created": res.created,
            }))
        }
        "move" | "copy" => {
            let dst = target
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Укажите целевую папку (target) для перемещения/копирования.".to_string())?;
            let res = move_or_copy_impl(&clean_path.to_string_lossy(), dst, &act)?;
            Ok(serde_json::json!({
                "ok": true,
                "action": res.mode,
                "sourcePath": res.source_path,
                "destinationPath": res.destination_path,
            }))
        }
        "rename" => {
            let new_name_raw = target
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Укажите новое имя или путь (target) для переименования.".to_string())?;
            if !clean_path.exists() {
                return Err(format!("Исходный путь не найден: {}", clean_path.display()));
            }
            let new_path = if new_name_raw.contains('/') || new_name_raw.contains('\\') || new_name_raw.starts_with('~') {
                expand_user_path(new_name_raw)?
            } else {
                let parent = clean_path.parent().ok_or_else(|| "Не удалось определить родительскую папку.".to_string())?;
                parent.join(new_name_raw)
            };
            if new_path.exists() {
                return Err(format!("Целевой путь уже существует: {}", new_path.display()));
            }
            fs::rename(&clean_path, &new_path)
                .map_err(|e| format!("Не удалось переименовать: {}", e))?;
            Ok(serde_json::json!({
                "ok": true,
                "action": "rename",
                "sourcePath": clean_path.to_string_lossy(),
                "destinationPath": new_path.to_string_lossy(),
            }))
        }
        other => Err(format!(
            "Неизвестное действие '{}'. Допустимы: list, mkdir, move, copy, rename.",
            other
        )),
    }
}

#[tauri::command]
pub fn list_or_manage_files(
    action: String,
    path: String,
    target: Option<String>,
) -> Result<serde_json::Value, String> {
    list_or_manage_files_impl(&action, &path, target.as_deref())
}
