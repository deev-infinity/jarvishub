use std::fs;
use std::path::PathBuf;
use std::process::Command;

/// Maps common Russian/English app aliases to canonical application names.
pub fn normalize_app_query(raw: &str) -> String {
    let lower = raw.trim().to_lowercase();
    let mapped = match lower.as_str() {
        "курсор" | "cursor" => "Cursor",
        "вс код" | "вскод" | "vscode" | "vs code" | "код" => "Visual Studio Code",
        "винамп" | "winamp" => "Winamp",
        "сафари" | "safari" => "Safari",
        "опера" | "opera" => "Opera",
        "хром" | "гугл хром" | "chrome" | "google chrome" => "Google Chrome",
        "терминал" | "terminal" => "Terminal",
        "телеграм" | "телеграмм" | "telegram" => "Telegram",
        "дискорд" | "discord" => "Discord",
        "слак" | "slack" => "Slack",
        "блокнот" | "notepad" => "Notepad",
        "калькулятор" | "calculator" => "Calculator",
        "файндер" | "finder" => "Finder",
        "проводник" | "explorer" => "Explorer",
        "заметки" | "notes" => "Notes",
        "музыка" | "music" => "Music",
        "спотифай" | "spotify" => "Spotify",
        "фигма" | "figma" => "Figma",
        "обс" | "obs" => "OBS",
        _ => return raw.trim().to_string(),
    };
    mapped.to_string()
}

/// Finds the best matching installed application name/path from candidate entries.
pub fn find_best_app_match<'a>(query: &str, candidates: &'a [String]) -> Option<&'a String> {
    let normalized = normalize_app_query(query).to_lowercase();
    if normalized.is_empty() {
        return None;
    }

    // 1. Exact match (case-insensitive)
    if let Some(exact) = candidates.iter().find(|c| c.to_lowercase() == normalized) {
        return Some(exact);
    }

    // 2. Prefix match
    if let Some(prefix) = candidates
        .iter()
        .find(|c| c.to_lowercase().starts_with(&normalized))
    {
        return Some(prefix);
    }

    // 3. Substring match
    if let Some(sub) = candidates
        .iter()
        .find(|c| c.to_lowercase().contains(&normalized))
    {
        return Some(sub);
    }

    // 4. Token-stripped match (e.g., "visualstudio" matches "Visual Studio Code")
    let compact_query: String = normalized.chars().filter(|c| c.is_alphanumeric()).collect();
    if compact_query.len() >= 2 {
        if let Some(compact_match) = candidates.iter().find(|c| {
            let compact_cand: String = c
                .to_lowercase()
                .chars()
                .filter(|ch| ch.is_alphanumeric())
                .collect();
            compact_cand.contains(&compact_query)
        }) {
            return Some(compact_match);
        }
    }

    None
}

#[cfg(target_os = "macos")]
fn collect_macos_apps() -> Vec<(String, PathBuf)> {
    let mut dirs_to_scan = vec![
        PathBuf::from("/Applications"),
        PathBuf::from("/System/Applications"),
        PathBuf::from("/System/Applications/Utilities"),
    ];
    if let Some(home) = dirs::home_dir() {
        dirs_to_scan.push(home.join("Applications"));
    }

    let mut apps = Vec::new();
    for dir in dirs_to_scan {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("app") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    apps.push((stem.to_string(), path));
                }
            }
        }
    }
    apps
}

#[cfg(target_os = "windows")]
fn collect_windows_apps() -> Vec<(String, PathBuf)> {
    use walkdir::WalkDir;

    let mut roots = Vec::new();
    for env_key in ["ProgramData", "APPDATA", "ProgramFiles", "ProgramFiles(x86)", "LOCALAPPDATA"] {
        if let Ok(val) = std::env::var(env_key) {
            let base = PathBuf::from(&val);
            if env_key == "ProgramData" || env_key == "APPDATA" {
                roots.push(base.join("Microsoft").join("Windows").join("Start Menu").join("Programs"));
            } else if env_key == "LOCALAPPDATA" {
                roots.push(base.join("Programs"));
            } else {
                roots.push(base);
            }
        }
    }

    let mut apps = Vec::new();
    for root in roots {
        if !root.exists() {
            continue;
        }
        for entry in WalkDir::new(&root).max_depth(3).into_iter().flatten() {
            let path = entry.path();
            let ext = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|s| s.to_lowercase());
            if matches!(ext.as_deref(), Some("lnk") | Some("exe")) {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    apps.push((stem.to_string(), path.to_path_buf()));
                }
            }
        }
    }
    apps
}

/// Launches an installed application by name or alias (cross-platform macOS & Windows).
#[tauri::command]
pub fn launch_app(app_name: String) -> Result<String, String> {
    let trimmed = app_name.trim();
    if trimmed.is_empty() {
        return Err("Укажите название или путь программы для запуска.".to_string());
    }

    // Direct executable / .app / .lnk path support
    let direct_path = std::path::Path::new(trimmed);
    if direct_path.exists() {
        #[cfg(target_os = "macos")]
        {
            let status = Command::new("/usr/bin/open")
                .arg(direct_path)
                .status()
                .map_err(|e| format!("Не удалось запустить '{}': {}", trimmed, e))?;
            if status.success() {
                return Ok(format!("Запущено: {}", trimmed));
            }
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            let status = Command::new("cmd")
                .args(["/C", "start", "", trimmed])
                .creation_flags(CREATE_NO_WINDOW)
                .status()
                .map_err(|e| format!("Не удалось запустить '{}': {}", trimmed, e))?;
            if status.success() {
                return Ok(format!("Запущено: {}", trimmed));
            }
        }
    }

    let normalized = normalize_app_query(trimmed);

    #[cfg(target_os = "macos")]
    {
        let installed = collect_macos_apps();
        let names: Vec<String> = installed.iter().map(|(n, _)| n.clone()).collect();
        let matched_name = find_best_app_match(&normalized, &names).cloned();

        let target_arg = if let Some(ref name) = matched_name {
            if let Some((_, app_path)) = installed.iter().find(|(n, _)| n == name) {
                app_path.to_string_lossy().to_string()
            } else {
                name.clone()
            }
        } else {
            normalized.clone()
        };

        let output = Command::new("/usr/bin/open")
            .args(["-a", &target_arg])
            .output()
            .map_err(|e| format!("Не удалось запустить '{}': {}", normalized, e))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if stderr.is_empty() {
                format!("Приложение '{}' не найдено на macOS", normalized)
            } else {
                format!("Не удалось открыть '{}': {}", normalized, stderr)
            });
        }

        let display_name = matched_name.unwrap_or(normalized);
        return Ok(format!("Запущено приложение: {}", display_name));
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let installed = collect_windows_apps();
        let names: Vec<String> = installed.iter().map(|(n, _)| n.clone()).collect();
        let matched_name = find_best_app_match(&normalized, &names).cloned();

        let target = if let Some(ref name) = matched_name {
            installed
                .iter()
                .find(|(n, _)| n == name)
                .map(|(_, p)| p.to_string_lossy().to_string())
                .unwrap_or_else(|| name.clone())
        } else {
            normalized.clone()
        };

        let status = Command::new("cmd")
            .args(["/C", "start", "", &target])
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| format!("Не удалось запустить '{}': {}", normalized, e))?;

        if !status.success() {
            return Err(format!("Приложение '{}' не найдено в Windows", normalized));
        }

        let display_name = matched_name.unwrap_or(normalized);
        return Ok(format!("Запущено приложение: {}", display_name));
    }

    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let bin = std::path::Path::new(&normalized)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(&normalized)
            .to_lowercase();
        Command::new(&bin)
            .spawn()
            .map_err(|e| format!("Не удалось запустить '{}': {}", bin, e))?;
        Ok(format!("Запущено приложение: {}", normalized))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alias_and_fuzzy_app_matching_work() {
        assert_eq!(normalize_app_query("курсор"), "Cursor");
        assert_eq!(normalize_app_query("винамп"), "Winamp");
        assert_eq!(normalize_app_query("вс код"), "Visual Studio Code");

        let candidates = vec![
            "Safari".to_string(),
            "Google Chrome".to_string(),
            "Cursor".to_string(),
            "Visual Studio Code".to_string(),
            "Winamp".to_string(),
        ];

        assert_eq!(
            find_best_app_match("курсор", &candidates).map(String::as_str),
            Some("Cursor")
        );
        assert_eq!(
            find_best_app_match("винамп", &candidates).map(String::as_str),
            Some("Winamp")
        );
        assert_eq!(
            find_best_app_match("chrome", &candidates).map(String::as_str),
            Some("Google Chrome")
        );
        assert!(find_best_app_match("nonexistent-xyz-app", &candidates).is_none());
    }
}
