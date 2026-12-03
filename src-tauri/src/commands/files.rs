use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

const MAX_READ_BYTES: usize = 32 * 1024;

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
}
