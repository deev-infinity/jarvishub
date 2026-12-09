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

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetVisibilityPayload {
    pub visible: bool,
}

pub fn is_rect_visible_on_monitors(
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    monitors: &[(i32, i32, u32, u32)],
) -> bool {
    if width == 0 || height == 0 || monitors.is_empty() {
        return false;
    }
    let min_overlap_x = ((width as i32) / 2).min(120).max(40);
    let min_overlap_y = ((height as i32) / 2).min(48).max(24);
    let x2 = x.saturating_add(width as i32);
    let y2 = y.saturating_add(height as i32);

    monitors.iter().any(|&(mx, my, mw, mh)| {
        let mx2 = mx.saturating_add(mw as i32);
        let my2 = my.saturating_add(mh as i32);
        let overlap_x = x2.min(mx2) - x.max(mx);
        let overlap_y = y2.min(my2) - y.max(my);
        overlap_x >= min_overlap_x && overlap_y >= min_overlap_y && y >= my - 8
    })
}

pub fn compute_safe_widget_origin(
    mon_x: i32,
    mon_y: i32,
    mon_w: u32,
    mon_h: u32,
    win_w: u32,
    win_h: u32,
    scale_factor: f64,
) -> (i32, i32) {
    let scale = if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    };
    let margin_x = (24.0 * scale).round() as i32;
    let margin_y = (16.0 * scale).round() as i32;
    let top_offset = (48.0 * scale).round() as i32;
    let min_pad_x = (12.0 * scale).round() as i32;

    let x = (mon_x + mon_w as i32 - win_w as i32 - margin_x).max(mon_x + min_pad_x);
    let max_y = (mon_y + mon_h as i32 - win_h as i32 - margin_y).max(mon_y + 12);
    let y = (mon_y + top_offset).min(max_y);
    (x, y)
}

fn ensure_widget_on_screen(win: &tauri::WebviewWindow) {
    let mut size = win.outer_size().unwrap_or(PhysicalSize::new(356, 500));
    if size.width < 180 || size.height < 56 {
        let _ = win.set_size(LogicalSize::new(356.0, 500.0));
        size = win.outer_size().unwrap_or(PhysicalSize::new(356, 500));
    }

    let monitors = win.available_monitors().unwrap_or_default();
    if monitors.is_empty() {
        return;
    }
    let rects: Vec<(i32, i32, u32, u32)> = monitors
        .iter()
        .map(|m| {
            let p = m.position();
            let s = m.size();
            (p.x, p.y, s.width, s.height)
        })
        .collect();

    let is_visible_in_bounds = win
        .outer_position()
        .ok()
        .map(|pos| is_rect_visible_on_monitors(pos.x, pos.y, size.width, size.height, &rects))
        .unwrap_or(false);

    if !is_visible_in_bounds {
        let target_mon = win
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| win.primary_monitor().ok().flatten())
            .or_else(|| monitors.into_iter().next());
        if let Some(mon) = target_mon {
            let mp = mon.position();
            let ms = mon.size();
            let (safe_x, safe_y) = compute_safe_widget_origin(
                mp.x,
                mp.y,
                ms.width,
                ms.height,
                size.width,
                size.height,
                mon.scale_factor(),
            );
            let _ = win.set_position(PhysicalPosition::new(safe_x, safe_y));
        }
    }
}

fn emit_widget_visibility(app: &AppHandle, visible: bool) {
    let _ = app.emit(
        "jarvis-widget-visibility-changed",
        WidgetVisibilityPayload { visible },
    );
}

fn present_widget_window(app: &AppHandle, win: &tauri::WebviewWindow) -> tauri::Result<()> {
    let _ = win.unminimize();
    ensure_widget_on_screen(win);
    let _ = win.set_always_on_top(true);
    let _ = win.set_visible_on_all_workspaces(true);
    win.show()?;
    let _ = win.set_focus();
    let _ = win.set_always_on_top(true);
    emit_widget_visibility(app, true);
    Ok(())
}

fn dismiss_widget_window(app: &AppHandle, win: &tauri::WebviewWindow) -> tauri::Result<()> {
    win.hide()?;
    emit_widget_visibility(app, false);
    Ok(())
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
        if present_widget_window(app, &win).is_err() {
            return false;
        }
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
        let _ = dismiss_widget_window(app, &win);
    } else {
        emit_widget_visibility(app, false);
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
        present_widget_window(&app, &win)
            .map_err(|e| format!("Не удалось открыть окно Мини-Джарвис: {}", e))?;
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
        dismiss_widget_window(&app, &win)
            .map_err(|e| format!("Не удалось скрыть виджет: {}", e))?;
    } else {
        emit_widget_visibility(&app, false);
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
        dismiss_widget_window(&app, &win)
            .map_err(|e| format!("Не удалось скрыть виджет: {}", e))?;
        let _ = set_audio_owner_internal(&app, &focus, "main").await;
        Ok(false)
    } else {
        present_widget_window(&app, &win)
            .map_err(|e| format!("Не удалось показать виджет: {}", e))?;
        let _ = set_audio_owner_internal(&app, &focus, "widget").await;
        Ok(true)
    }
}

#[tauri::command]
pub fn is_widget_visible_cmd(app: AppHandle) -> bool {
    app.get_webview_window("widget")
        .and_then(|win| win.is_visible().ok())
        .unwrap_or(false)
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
    use super::{compute_safe_widget_origin, is_rect_visible_on_monitors, normalize_audio_owner};

    #[test]
    fn normalizes_audio_focus_owners() {
        assert_eq!(normalize_audio_owner("widget"), "widget");
        assert_eq!(normalize_audio_owner("WIDGET"), "widget");
        assert_eq!(normalize_audio_owner("main"), "main");
        assert_eq!(normalize_audio_owner("unknown"), "main");
    }

    #[test]
    fn validates_widget_monitor_bounds_and_computes_safe_origin() {
        let monitors = vec![(0_i32, 0_i32, 2880_u32, 1800_u32)];
        assert!(is_rect_visible_on_monitors(2000, 120, 712, 1000, &monitors));
        assert!(!is_rect_visible_on_monitors(3200, 120, 712, 1000, &monitors));
        assert!(!is_rect_visible_on_monitors(-900, 120, 712, 1000, &monitors));
        assert!(!is_rect_visible_on_monitors(400, -100, 712, 1000, &monitors));

        let (sx, sy) = compute_safe_widget_origin(0, 0, 2880, 1800, 712, 1000, 2.0);
        assert_eq!(sx, 2880 - 712 - 48);
        assert_eq!(sy, 96);
    }
}
