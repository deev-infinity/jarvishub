use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, State};
use tokio::sync::{Mutex, RwLock};

#[derive(Debug, Default)]
pub struct FocusModeState {
    pub active: RwLock<bool>,
    pub saved_main_geometry: Mutex<Option<(PhysicalPosition<i32>, PhysicalSize<u32>)>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusModePayload {
    pub active: bool,
}

#[derive(Debug, Default)]
pub struct AudioFocusState {
    pub active_owner: RwLock<String>,
}

impl AudioFocusState {
    pub fn new(initial: &str) -> Self {
        Self {
            active_owner: RwLock::new(initial.to_string()),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioFocusPayload {
    pub owner: String,
}

pub fn normalize_audio_owner(raw: &str) -> &'static str {
    if raw.trim().eq_ignore_ascii_case("widget") {
        "widget"
    } else {
        "main"
    }
}

pub async fn set_audio_owner_internal(
    app: &AppHandle,
    focus: &AudioFocusState,
    owner: &str,
) -> String {
    let normalized = normalize_audio_owner(owner).to_string();
    {
        let mut guard = focus.active_owner.write().await;
        *guard = normalized.clone();
    }
    let _ = app.emit(
        "jarvis-audio-owner-changed",
        AudioFocusPayload {
            owner: normalized.clone(),
        },
    );
    normalized
}

pub fn show_main_window_sync(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
    if let Some(focus) = app.try_state::<Arc<AudioFocusState>>() {
        let app_clone = app.clone();
        let focus_clone = Arc::clone(&*focus);
        tauri::async_runtime::spawn(async move {
            let _ = set_audio_owner_internal(&app_clone, &focus_clone, "main").await;
        });
    }
}

pub fn show_widget_window_sync(app: &AppHandle) -> bool {
    if let Some(win) = app.get_webview_window("widget") {
        let _ = win.unminimize();
        let _ = win.set_always_on_top(true);
        let _ = win.set_visible_on_all_workspaces(true);
        let _ = win.show();
        let _ = win.set_focus();
        if let Some(focus) = app.try_state::<Arc<AudioFocusState>>() {
            let app_clone = app.clone();
            let focus_clone = Arc::clone(&*focus);
            tauri::async_runtime::spawn(async move {
                let _ = set_audio_owner_internal(&app_clone, &focus_clone, "widget").await;
            });
        }
        return true;
    }
    false
}

pub fn hide_widget_window_sync(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("widget") {
        let _ = win.hide();
    }
    if let Some(focus) = app.try_state::<Arc<AudioFocusState>>() {
        let app_clone = app.clone();
        let focus_clone = Arc::clone(&*focus);
        tauri::async_runtime::spawn(async move {
            let _ = set_audio_owner_internal(&app_clone, &focus_clone, "main").await;
        });
    }
}

#[tauri::command]
pub async fn open_main_window_cmd(
    app: AppHandle,
    focus: State<'_, Arc<AudioFocusState>>,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        win.show()
            .map_err(|e| format!("Не удалось показать главное окно JarvisHub: {}", e))?;
        let _ = win.set_focus();
        let _ = set_audio_owner_internal(&app, &focus, "main").await;
        Ok(())
    } else {
        Err("Главное окно JarvisHub не найдено.".to_string())
    }
}

#[tauri::command]
pub async fn open_widget_window_cmd(
    app: AppHandle,
    focus: State<'_, Arc<AudioFocusState>>,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("widget") {
        let _ = win.unminimize();
        let _ = win.set_always_on_top(true);
        let _ = win.set_visible_on_all_workspaces(true);
        win.show()
            .map_err(|e| format!("Не удалось открыть окно Мини-Джарвис: {}", e))?;
        let _ = win.set_focus();
        let _ = set_audio_owner_internal(&app, &focus, "widget").await;
        Ok(())
    } else {
        Err("Окно виджета Мини-Джарвис не найдено.".to_string())
    }
}

#[tauri::command]
pub async fn hide_widget_window_cmd(
    app: AppHandle,
    focus: State<'_, Arc<AudioFocusState>>,
) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("widget") {
        win.hide()
            .map_err(|e| format!("Не удалось скрыть виджет: {}", e))?;
    }
    let _ = set_audio_owner_internal(&app, &focus, "main").await;
    Ok(())
}

#[tauri::command]
pub async fn toggle_widget_window_cmd(
    app: AppHandle,
    focus: State<'_, Arc<AudioFocusState>>,
) -> Result<bool, String> {
    let Some(win) = app.get_webview_window("widget") else {
        return Err("Окно виджета Мини-Джарвис не найдено.".to_string());
    };
    let visible = win.is_visible().unwrap_or(false);
    if visible {
        win.hide()
            .map_err(|e| format!("Не удалось скрыть виджет: {}", e))?;
        let _ = set_audio_owner_internal(&app, &focus, "main").await;
        Ok(false)
    } else {
        let _ = win.unminimize();
        let _ = win.set_always_on_top(true);
        let _ = win.set_visible_on_all_workspaces(true);
        win.show()
            .map_err(|e| format!("Не удалось показать виджет: {}", e))?;
        let _ = win.set_focus();
        let _ = set_audio_owner_internal(&app, &focus, "widget").await;
        Ok(true)
    }
}

#[tauri::command]
pub fn set_widget_always_on_top(app: AppHandle, always_on_top: bool) -> Result<bool, String> {
    let Some(win) = app.get_webview_window("widget") else {
        return Err("Окно виджета Мини-Джарвис не найдено.".to_string());
    };
    win.set_always_on_top(always_on_top)
        .map_err(|e| format!("Не удалось обновить alwaysOnTop: {}", e))?;
    let _ = win.set_visible_on_all_workspaces(always_on_top);
    Ok(always_on_top)
}

#[tauri::command]
pub async fn set_main_focus_mode(
    app: AppHandle,
    focus_mode: State<'_, Arc<FocusModeState>>,
    active: bool,
) -> Result<bool, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Err("Главное окно JarvisHub не найдено.".to_string());
    };

    if active {
        {
            let mut saved = focus_mode.saved_main_geometry.lock().await;
            if saved.is_none() {
                if let (Ok(pos), Ok(size)) = (win.outer_position(), win.inner_size()) {
                    *saved = Some((pos, size));
                }
            }
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_min_size(Some(LogicalSize::new(340.0, 520.0)));
        let _ = win.set_size(LogicalSize::new(410.0, 740.0));
        let _ = win.set_always_on_top(true);
        let _ = win.set_visible_on_all_workspaces(true);
        let _ = win.set_focus();
    } else {
        let _ = win.set_always_on_top(false);
        let _ = win.set_visible_on_all_workspaces(false);
        let _ = win.set_min_size(Some(LogicalSize::new(960.0, 620.0)));
        let restored = {
            let mut saved = focus_mode.saved_main_geometry.lock().await;
            saved.take()
        };
        if let Some((pos, size)) = restored {
            let _ = win.set_size(size);
            let _ = win.set_position(pos);
        } else {
            let _ = win.set_size(LogicalSize::new(1280.0, 820.0));
        }
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }

    {
        let mut flag = focus_mode.active.write().await;
        *flag = active;
    }
    let _ = app.emit("jarvis-focus-mode-changed", FocusModePayload { active });
    Ok(active)
}

#[tauri::command]
pub fn set_main_always_on_top(app: AppHandle, always_on_top: bool) -> Result<bool, String> {
    let Some(win) = app.get_webview_window("main") else {
        return Err("Главное окно JarvisHub не найдено.".to_string());
    };
    win.set_always_on_top(always_on_top)
        .map_err(|e| format!("Не удалось обновить alwaysOnTop для главного окна: {}", e))?;
    let _ = win.set_visible_on_all_workspaces(always_on_top);
    Ok(always_on_top)
}

#[tauri::command]
pub async fn get_audio_focus_owner(
    focus: State<'_, Arc<AudioFocusState>>,
) -> Result<String, String> {
    let current = focus.active_owner.read().await.clone();
    if current.trim().is_empty() {
        Ok("main".to_string())
    } else {
        Ok(current)
    }
}

#[tauri::command]
pub async fn claim_audio_focus(
    app: AppHandle,
    focus: State<'_, Arc<AudioFocusState>>,
    owner: String,
) -> Result<String, String> {
    Ok(set_audio_owner_internal(&app, &focus, &owner).await)
}

#[cfg(test)]
mod tests {
    use super::normalize_audio_owner;

    #[test]
    fn normalizes_audio_focus_owners() {
        assert_eq!(normalize_audio_owner("widget"), "widget");
        assert_eq!(normalize_audio_owner("WIDGET"), "widget");
        assert_eq!(normalize_audio_owner("main"), "main");
        assert_eq!(normalize_audio_owner("unknown"), "main");
    }
}
