use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use chrono::{DateTime, Utc};

use crate::models::PathInspection;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

/// Inspects a filesystem path without failing if the target does not exist.
#[tauri::command]
pub fn inspect_path(path: String) -> Result<PathInspection, String> {
    let expanded = super::files::expand_user_path(&path).unwrap_or_else(|_| PathBuf::from(&path));
    let resolved_str = expanded.to_string_lossy().to_string();
    let path_ref = expanded.as_path();

    if !path_ref.exists() {
        return Ok(PathInspection {
            path: resolved_str,
            exists: false,
            status: "missing".to_string(),
            item_type: None,
            size_bytes: None,
            modified_at: None,
            extension: None,
        });
    }

    let metadata = fs::metadata(path_ref)
        .map_err(|err| format!("Не удалось прочитать метаданные пути '{}': {}", resolved_str, err))?;

    let is_dir = metadata.is_dir();
    let item_type = Some(if is_dir { "folder" } else { "file" }.to_string());
    let size_bytes = if is_dir { None } else { Some(metadata.len()) };

    let modified_at = metadata
        .modified()
        .ok()
        .map(|system_time| DateTime::<Utc>::from(system_time).to_rfc3339());

    let extension = if is_dir {
        None
    } else {
        path_ref
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|s| s.to_lowercase())
    };

    Ok(PathInspection {
        path: resolved_str,
        exists: true,
        status: "ok".to_string(),
        item_type,
        size_bytes,
        modified_at,
        extension,
    })
}

/// Opens a file or folder with the OS default file manager / handler.
#[tauri::command]
pub fn open_in_system(path: String) -> Result<(), String> {
    ensure_exists(&path)?;

    #[cfg(target_os = "macos")]
    {
        return run_mac_open(&[&path], "Не удалось открыть в Finder / системе");
    }

    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Не удалось открыть в Проводнике: {}", e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("xdg-open")
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Не удалось открыть в системе: {}", e))?;
        Ok(())
    }
}

/// Opens a file or folder in VS Code (`code`) or Cursor (`cursor`).
#[tauri::command]
pub fn open_in_editor(path: String, editor: String) -> Result<(), String> {
    ensure_exists(&path)?;

    let normalized = editor.trim().to_lowercase();
    let (cli_name, mac_app_name) = match normalized.as_str() {
        "code" | "vscode" => ("code", "Visual Studio Code"),
        "cursor" => ("cursor", "Cursor"),
        other => {
            return Err(format!(
                "Неподдерживаемый редактор '{}'. Используйте 'code' или 'cursor'.",
                other
            ));
        }
    };

    #[cfg(target_os = "macos")]
    {
        if Command::new(cli_name).arg(&path).spawn().is_ok() {
            return Ok(());
        }

        for candidate in [
            format!("/usr/local/bin/{}", cli_name),
            format!("/opt/homebrew/bin/{}", cli_name),
        ] {
            if Path::new(&candidate).exists() && Command::new(&candidate).arg(&path).spawn().is_ok()
            {
                return Ok(());
            }
        }

        return run_mac_open(
            &["-a", mac_app_name, &path],
            &format!("Не удалось запустить {} ({})", mac_app_name, cli_name),
        );
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;

        let _ = mac_app_name;
        Command::new("cmd")
            .args(["/C", cli_name, &path])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Не удалось запустить редактор '{}': {}", cli_name, e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = mac_app_name;
        Command::new(cli_name)
            .arg(&path)
            .spawn()
            .map_err(|e| format!("Не удалось запустить редактор '{}': {}", cli_name, e))?;
        Ok(())
    }
}

/// Opens the native OS terminal at the path (or parent directory if path is a file).
#[tauri::command]
pub fn open_in_terminal(path: String) -> Result<(), String> {
    ensure_exists(&path)?;
    let target_dir = resolve_directory(&path)?;

    #[cfg(target_os = "macos")]
    {
        let dir_str = target_dir.to_string_lossy();
        return run_mac_open(&["-a", "Terminal", &dir_str], "Не удалось открыть Terminal.app");
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;

        let dir_str = target_dir.to_string_lossy().to_string();
        if Command::new("wt")
            .args(["-d", &dir_str])
            .spawn()
            .is_ok()
        {
            return Ok(());
        }

        Command::new("cmd")
            .args(["/C", "start", "cmd.exe", "/K", "cd", "/d", &dir_str])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Не удалось открыть терминал Windows: {}", e))?;
        return Ok(());
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        Command::new("x-terminal-emulator")
            .current_dir(&target_dir)
            .spawn()
            .map_err(|e| format!("Не удалось открыть терминал: {}", e))?;
        Ok(())
    }
}

#[cfg(target_os = "macos")]
fn run_mac_open(args: &[&str], err_prefix: &str) -> Result<(), String> {
    let output = Command::new("/usr/bin/open")
        .args(args)
        .output()
        .map_err(|e| format!("{}: {}", err_prefix, e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("{} (код {})", err_prefix, output.status)
        } else {
            format!("{}: {}", err_prefix, stderr)
        });
    }
    Ok(())
}

fn ensure_exists(path: &str) -> Result<(), String> {
    if !Path::new(path).exists() {
        return Err(format!("Путь не найден на диске: {}", path));
    }
    Ok(())
}

fn resolve_directory(path: &str) -> Result<PathBuf, String> {
    let path_ref = Path::new(path);
    if path_ref.is_dir() {
        return Ok(path_ref.to_path_buf());
    }
    path_ref
        .parent()
        .map(|p| p.to_path_buf())
        .ok_or_else(|| format!("Не удалось определить родительскую директорию для '{}'", path))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::File;
    use std::io::Write;

    #[test]
    fn inspect_missing_path_returns_missing_status_without_error() {
        let missing = std::env::temp_dir().join("jarvishub_nonexistent_path_12345.txt");
        let _ = fs::remove_file(&missing);

        let res = inspect_path(missing.to_string_lossy().to_string())
            .expect("missing path should not return Err");
        assert!(!res.exists);
        assert_eq!(res.status, "missing");
        assert!(res.item_type.is_none());
        assert!(res.size_bytes.is_none());
        assert!(res.extension.is_none());
    }

    #[test]
    fn inspect_existing_file_and_folder() {
        let dir = std::env::temp_dir().join(format!("jarvishub_test_{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file_path = dir.join("sample.RS");
        let mut f = File::create(&file_path).unwrap();
        f.write_all(b"hello jarvishub").unwrap();

        let file_res = inspect_path(file_path.to_string_lossy().to_string()).unwrap();
        assert!(file_res.exists);
        assert_eq!(file_res.status, "ok");
        assert_eq!(file_res.item_type.as_deref(), Some("file"));
        assert_eq!(file_res.size_bytes, Some(15));
        assert_eq!(file_res.extension.as_deref(), Some("rs"));
        assert!(file_res.modified_at.is_some());

        let dir_res = inspect_path(dir.to_string_lossy().to_string()).unwrap();
        assert!(dir_res.exists);
        assert_eq!(dir_res.status, "ok");
        assert_eq!(dir_res.item_type.as_deref(), Some("folder"));
        assert!(dir_res.size_bytes.is_none());
        assert!(dir_res.extension.is_none());

        assert_eq!(
            resolve_directory(&file_path.to_string_lossy()).unwrap(),
            dir
        );
        assert_eq!(resolve_directory(&dir.to_string_lossy()).unwrap(), dir);

        let _ = fs::remove_file(&file_path);
        let _ = fs::remove_dir(&dir);
    }

    #[test]
    fn open_commands_return_clean_error_on_missing_path_and_invalid_editor() {
        let missing = std::env::temp_dir()
            .join("jarvishub_missing_target_98765")
            .to_string_lossy()
            .to_string();

        assert!(open_in_system(missing.clone()).is_err());
        assert!(open_in_terminal(missing.clone()).is_err());
        assert!(open_in_editor(missing, "code".to_string()).is_err());

        let existing = std::env::temp_dir().to_string_lossy().to_string();
        let bad_editor = open_in_editor(existing, "notepad".to_string());
        assert!(bad_editor.is_err());
    }
}
