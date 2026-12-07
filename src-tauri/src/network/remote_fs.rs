use std::collections::HashSet;
use std::fs;
use std::path::{Component, Path, PathBuf};

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::SqlitePool;
use sysinfo::Disks;
use walkdir::WalkDir;

use crate::commands::files::expand_user_path;

const SKIPPED_SEARCH_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "__pycache__",
    ".cache",
    ".cargo",
    ".trash",
    "library",
    "appdata",
    "windows",
    "system volume information",
    "$recycle.bin",
];

const MAX_SEARCH_SCAN_ENTRIES: usize = 20_000;
const DEFAULT_SEARCH_LIMIT: usize = 60;
const MAX_SEARCH_LIMIT: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteRootDto {
    pub label: String,
    pub path: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFsEntryDto {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    pub modified_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFsListResponse {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub root_path: String,
    pub entries: Vec<RemoteFsEntryDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFsSearchResponse {
    pub query: String,
    pub results: Vec<RemoteFsEntryDto>,
    pub truncated: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteFsPullResult {
    pub saved_path: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub attached_item_id: Option<i64>,
}

/// Returns default whitelisted root folders/drives for the current OS.
pub fn default_allowed_remote_roots() -> Vec<String> {
    #[cfg(target_os = "windows")]
    {
        let mut roots = Vec::new();
        if let Some(profile) = std::env::var_os("USERPROFILE") {
            let desktop = PathBuf::from(profile).join("Desktop");
            roots.push(desktop.to_string_lossy().to_string());
        }
        let drive_d = Path::new("D:\\");
        if drive_d.exists() {
            roots.push("D:\\".to_string());
        }
        roots
    }

    #[cfg(not(target_os = "windows"))]
    {
        let mut roots = Vec::new();
        for candidate in ["~/Desktop", "~/Downloads"] {
            if let Ok(expanded) = expand_user_path(candidate) {
                roots.push(expanded.to_string_lossy().to_string());
            }
        }
        roots
    }
}

/// Loads `allowed_remote_roots` from SQLite `app_settings`, initializing OS defaults on first run.
pub async fn load_or_init_allowed_remote_roots(pool: &SqlitePool) -> Vec<String> {
    let _ = sqlx::query(
        "CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    )
    .execute(pool)
    .await;

    let row: Result<Option<(String,)>, _> = sqlx::query_as(
        "SELECT value FROM app_settings WHERE key = 'allowed_remote_roots' LIMIT 1",
    )
    .fetch_optional(pool)
    .await;

    if let Ok(Some((raw_json,))) = row {
        if let Ok(parsed) = serde_json::from_str::<Vec<String>>(&raw_json) {
            return normalize_root_strings(&parsed);
        }
    }

    let defaults = normalize_root_strings(&default_allowed_remote_roots());
    let serialized = serde_json::to_string(&defaults).unwrap_or_else(|_| "[]".to_string());

    let _ = sqlx::query(
        "INSERT OR IGNORE INTO app_settings (key, value) VALUES ('allowed_remote_roots', ?1)",
    )
    .bind(&serialized)
    .execute(pool)
    .await;

    defaults
}

/// Persists updated `allowed_remote_roots` in SQLite `app_settings`.
pub async fn save_allowed_remote_roots(
    pool: &SqlitePool,
    roots: &[String],
) -> Result<Vec<String>, String> {
    let _ = sqlx::query(
        "CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    )
    .execute(pool)
    .await;

    let normalized = normalize_root_strings(roots);
    let json = serde_json::to_string(&normalized)
        .map_err(|e| format!("Ошибка сериализации allowed_remote_roots: {}", e))?;

    sqlx::query(
        "INSERT INTO app_settings (key, value) VALUES ('allowed_remote_roots', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    )
    .bind(&json)
    .execute(pool)
    .await
    .map_err(|e| format!("Не удалось сохранить allowed_remote_roots: {}", e))?;

    Ok(normalized)
}

fn normalize_root_strings(raw_roots: &[String]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in raw_roots {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let expanded = expand_user_path(trimmed)
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|_| trimmed.to_string());
        if seen.insert(expanded.clone()) {
            out.push(expanded);
        }
    }
    out
}

/// Canonicalizes configured roots that currently exist as directories on disk.
pub fn canonicalize_roots(raw_roots: &[String]) -> Vec<PathBuf> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for raw in raw_roots {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Ok(expanded) = expand_user_path(trimmed) else {
            continue;
        };
        if let Ok(canon) = fs::canonicalize(&expanded) {
            if canon.is_dir() && seen.insert(canon.clone()) {
                out.push(canon);
            }
        }
    }
    out
}

fn has_parent_dir_traversal(raw: &str) -> bool {
    Path::new(raw)
        .components()
        .any(|c| matches!(c, Component::ParentDir))
}

/// Strictly validates that `raw_path` has no `..` components, resolves symlinks via `canonicalize`,
/// and resides strictly inside one of `canonical_roots`.
pub fn validate_path_within_roots(
    raw_path: &str,
    canonical_roots: &[PathBuf],
) -> Result<(PathBuf, PathBuf), String> {
    if canonical_roots.is_empty() {
        return Err("Список разрешённых корневых папок (allowed_remote_roots) пуст.".to_string());
    }

    let trimmed = raw_path.trim();
    if trimmed.is_empty() {
        return Err("Путь не может быть пустым.".to_string());
    }

    if has_parent_dir_traversal(trimmed) {
        return Err("Доступ запрещён: путь содержит недопустимый переход '..'.".to_string());
    }

    let expanded = expand_user_path(trimmed)?;
    if has_parent_dir_traversal(&expanded.to_string_lossy()) {
        return Err("Доступ запрещён: путь содержит недопустимый переход '..'.".to_string());
    }

    let canon = fs::canonicalize(&expanded).map_err(|_| {
        format!(
            "Путь не найден или недоступен на диске: {}",
            expanded.display()
        )
    })?;

    for root in canonical_roots {
        if canon.starts_with(root) {
            return Ok((canon, root.clone()));
        }
    }

    Err(format!(
        "Доступ запрещён: '{}' находится за пределами разрешённых корневых директорий.",
        trimmed
    ))
}

fn format_root_label(path: &Path) -> String {
    if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
        if !name.is_empty() {
            return name.to_string();
        }
    }
    path.to_string_lossy().to_string()
}

fn disk_space_for_path(target: &Path) -> (u64, u64) {
    let disks = Disks::new_with_refreshed_list();
    let mut best_match: Option<(usize, u64, u64)> = None;

    for disk in &disks {
        let mount = disk.mount_point();
        if target.starts_with(mount) {
            let depth = mount.as_os_str().len();
            if best_match.map_or(true, |(best_depth, _, _)| depth > best_depth) {
                best_match = Some((depth, disk.total_space(), disk.available_space()));
            }
        }
    }

    best_match
        .map(|(_, total, avail)| (total, avail))
        .unwrap_or((0, 0))
}

pub fn build_roots_response(canonical_roots: &[PathBuf]) -> Vec<RemoteRootDto> {
    canonical_roots
        .iter()
        .map(|root| {
            let (total_bytes, available_bytes) = disk_space_for_path(root);
            RemoteRootDto {
                label: format_root_label(root),
                path: root.to_string_lossy().to_string(),
                total_bytes,
                available_bytes,
            }
        })
        .collect()
}

fn entry_dto_from_path(path: &Path, meta: &fs::Metadata) -> RemoteFsEntryDto {
    let is_dir = meta.is_dir();
    let size = if is_dir { 0 } else { meta.len() };
    let modified_at = meta
        .modified()
        .ok()
        .map(|t| DateTime::<Utc>::from(t).to_rfc3339());
    let name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_string();

    RemoteFsEntryDto {
        name,
        path: path.to_string_lossy().to_string(),
        is_dir,
        size,
        modified_at,
    }
}

pub fn list_dir_within_roots(
    raw_path: &str,
    canonical_roots: &[PathBuf],
) -> Result<RemoteFsListResponse, String> {
    let (canon_dir, matched_root) = validate_path_within_roots(raw_path, canonical_roots)?;
    if !canon_dir.is_dir() {
        return Err(format!("Указанный путь не является папкой: {}", canon_dir.display()));
    }

    let parent_path = if canon_dir == matched_root {
        None
    } else {
        canon_dir
            .parent()
            .filter(|p| p.starts_with(&matched_root))
            .map(|p| p.to_string_lossy().to_string())
    };

    let read_dir = fs::read_dir(&canon_dir).map_err(|e| {
        format!(
            "Не удалось прочитать директорию '{}': {}",
            canon_dir.display(),
            e
        )
    })?;

    let mut entries = Vec::new();
    for item_res in read_dir {
        let Ok(entry) = item_res else {
            continue;
        };
        let raw_entry_path = entry.path();
        // Resolve symlinks to guarantee child targets never escape whitelisted roots
        let Ok(canon_entry) = fs::canonicalize(&raw_entry_path) else {
            continue;
        };
        if !canonical_roots.iter().any(|r| canon_entry.starts_with(r)) {
            continue;
        }
        let Ok(meta) = fs::metadata(&canon_entry) else {
            continue;
        };
        let mut dto = entry_dto_from_path(&canon_entry, &meta);
        if let Some(os_name) = entry.file_name().to_str() {
            dto.name = os_name.to_string();
        }
        entries.push(dto);
    }

    entries.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(RemoteFsListResponse {
        current_path: canon_dir.to_string_lossy().to_string(),
        parent_path,
        root_path: matched_root.to_string_lossy().to_string(),
        entries,
    })
}

pub fn search_within_roots(
    query: &str,
    root_filter: Option<&str>,
    canonical_roots: &[PathBuf],
    limit_opt: Option<usize>,
) -> Result<RemoteFsSearchResponse, String> {
    let clean_query = query.trim().to_lowercase();
    if clean_query.is_empty() {
        return Err("Поисковый запрос не может быть пустым.".to_string());
    }

    let search_roots: Vec<PathBuf> = if let Some(rf) = root_filter.map(str::trim).filter(|s| !s.is_empty()) {
        let (canon, _) = validate_path_within_roots(rf, canonical_roots)?;
        vec![canon]
    } else {
        canonical_roots.to_vec()
    };

    let limit = limit_opt
        .unwrap_or(DEFAULT_SEARCH_LIMIT)
        .clamp(1, MAX_SEARCH_LIMIT);

    let mut results = Vec::new();
    let mut scanned = 0usize;
    let mut truncated = false;

    'outer: for root in &search_roots {
        let walker = WalkDir::new(root)
            .follow_links(false)
            .max_depth(10)
            .into_iter()
            .filter_entry(|e| {
                if e.depth() == 0 {
                    return true;
                }
                if e.file_type().is_dir() {
                    let name_lower = e.file_name().to_string_lossy().to_lowercase();
                    if SKIPPED_SEARCH_DIRS.contains(&name_lower.as_str()) {
                        return false;
                    }
                }
                true
            });

        for entry_res in walker {
            scanned += 1;
            if scanned > MAX_SEARCH_SCAN_ENTRIES {
                truncated = true;
                break 'outer;
            }

            let Ok(entry) = entry_res else {
                continue;
            };
            if entry.depth() == 0 {
                continue;
            }

            let name_str = entry.file_name().to_string_lossy();
            if name_str.to_lowercase().contains(&clean_query) {
                let Ok(canon) = fs::canonicalize(entry.path()) else {
                    continue;
                };
                if !canonical_roots.iter().any(|r| canon.starts_with(r)) {
                    continue;
                }
                if let Ok(meta) = fs::metadata(&canon) {
                    results.push(entry_dto_from_path(&canon, &meta));
                    if results.len() >= limit {
                        truncated = true;
                        break 'outer;
                    }
                }
            }
        }
    }

    results.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(RemoteFsSearchResponse {
        query: query.trim().to_string(),
        results,
        truncated,
    })
}

/// Picks a collision-safe destination path inside `target_dir` so existing local files are not overwritten.
pub fn pick_unique_dest(target_dir: &Path, rel_path: &Path) -> PathBuf {
    let candidate = target_dir.join(rel_path);
    if !candidate.exists() {
        return candidate;
    }

    let parent = candidate.parent().unwrap_or(target_dir);
    let stem = candidate
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("file");
    let ext = candidate.extension().and_then(|e| e.to_str());

    for idx in 1..10000 {
        let filename = match ext {
            Some(e) if !e.is_empty() => format!("{}_{}.{}", stem, idx, e),
            _ => format!("{}_{}", stem, idx),
        };
        let next = parent.join(filename);
        if !next.exists() {
            return next;
        }
    }

    candidate
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::open_sqlite_pool;

    #[test]
    fn validate_path_allows_nested_children_and_blocks_traversal_and_symlink_escape() {
        let base = std::env::temp_dir().join(format!("jarvis_rfs_sec_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);

        let allowed_dir = base.join("allowed_root");
        let nested_dir = allowed_dir.join("projects");
        let outside_dir = base.join("outside_secret");
        fs::create_dir_all(&nested_dir).unwrap();
        fs::create_dir_all(&outside_dir).unwrap();

        let allowed_file = nested_dir.join("notes.txt");
        let outside_file = outside_dir.join("private.key");
        fs::write(&allowed_file, "ok").unwrap();
        fs::write(&outside_file, "top-secret").unwrap();

        let roots = canonicalize_roots(&[allowed_dir.to_string_lossy().to_string()]);
        assert_eq!(roots.len(), 1);

        // Allowed child file passes
        let (canon, matched_root) =
            validate_path_within_roots(&allowed_file.to_string_lossy(), &roots).unwrap();
        assert!(canon.starts_with(&matched_root));

        // Traversal via '..' is rejected
        let traversal_attempt = format!("{}/../outside_secret/private.key", allowed_dir.display());
        assert!(validate_path_within_roots(&traversal_attempt, &roots).is_err());

        // Direct outside path is rejected
        assert!(validate_path_within_roots(&outside_file.to_string_lossy(), &roots).is_err());

        // Symlink inside allowed_root pointing to outside_secret must be blocked via canonicalize
        #[cfg(unix)]
        {
            let escape_link = allowed_dir.join("escape_link");
            std::os::unix::fs::symlink(&outside_file, &escape_link).unwrap();
            assert!(validate_path_within_roots(&escape_link.to_string_lossy(), &roots).is_err());
        }

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn list_and_search_work_strictly_inside_allowed_roots() {
        let base = std::env::temp_dir().join(format!("jarvis_rfs_list_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);

        let root_dir = base.join("root");
        let sub_dir = root_dir.join("music");
        let ignored_dir = root_dir.join("node_modules");
        fs::create_dir_all(&sub_dir).unwrap();
        fs::create_dir_all(&ignored_dir).unwrap();

        fs::write(sub_dir.join("ambient_track.mp3"), "audio").unwrap();
        fs::write(ignored_dir.join("ambient_ignored.js"), "ignored").unwrap();

        let roots = canonicalize_roots(&[root_dir.to_string_lossy().to_string()]);
        let listed = list_dir_within_roots(&root_dir.to_string_lossy(), &roots).unwrap();
        assert!(listed.parent_path.is_none()); // Cannot navigate above whitelisted root
        assert!(listed.entries.iter().any(|e| e.name == "music" && e.is_dir));

        let listed_sub = list_dir_within_roots(&sub_dir.to_string_lossy(), &roots).unwrap();
        assert_eq!(
            listed_sub.parent_path.as_deref(),
            Some(roots[0].to_string_lossy().as_ref())
        );

        let search = search_within_roots("ambient", None, &roots, Some(10)).unwrap();
        assert_eq!(search.results.len(), 1);
        assert_eq!(search.results[0].name, "ambient_track.mp3");

        let _ = fs::remove_dir_all(&base);
    }

    #[tokio::test]
    async fn allowed_remote_roots_persists_defaults_in_app_settings() {
        let db_path = std::env::temp_dir().join(format!(
            "jarvis_rfs_db_test_{}.db",
            std::process::id()
        ));
        let _ = fs::remove_file(&db_path);
        let pool = open_sqlite_pool(&db_path).await.unwrap();

        let defaults = load_or_init_allowed_remote_roots(&pool).await;
        assert!(!defaults.is_empty());

        let custom = vec!["~/Desktop".to_string()];
        let saved = save_allowed_remote_roots(&pool, &custom).await.unwrap();
        let reloaded = load_or_init_allowed_remote_roots(&pool).await;
        assert_eq!(saved, reloaded);

        let _ = fs::remove_file(&db_path);
    }
}
