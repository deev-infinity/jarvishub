use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

use crate::commands::widget::{hide_widget_window_sync, show_main_window_sync, show_widget_window_sync};

pub fn setup_tray(app: &AppHandle, server_port: u16) -> Result<(), Box<dyn std::error::Error>> {
    let open_item = MenuItem::with_id(app, "open", "Открыть полный JarvisHub", true, None::<&str>)?;
    let widget_item = MenuItem::with_id(
        app,
        "toggle_widget",
        "Мини-Джарвис (Виджет)",
        true,
        Some("CmdOrCtrl+Shift+M"),
    )?;
    let toggle_wake_item = MenuItem::with_id(
        app,
        "toggle_wake",
        "Прослушивание «Привет Джарвис»",
        true,
        Some("CmdOrCtrl+Shift+J"),
    )?;
    let vision_item = MenuItem::with_id(
        app,
        "vision_capture",
        "Глаза Джарвиса (Скриншот по требованию)",
        true,
        Some("CmdOrCtrl+Shift+E"),
    )?;
    let status_item = MenuItem::with_id(
        app,
        "status",
        &format!("P2P / WebSocket активен (порт {})", server_port),
        false,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "quit", "Выход из JarvisHub", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &open_item,
            &widget_item,
            &toggle_wake_item,
            &vision_item,
            &status_item,
            &quit_item,
        ],
    )?;

    let mut builder = TrayIconBuilder::with_id("jarvishub-tray")
        .menu(&menu)
        .tooltip(&format!(
            "JarvisHub • Фон 24/7 (Виджет + Wake-Word + P2P :{})",
            server_port
        ))
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main_window_sync(app),
            "toggle_widget" => {
                if let Some(win) = app.get_webview_window("widget") {
                    if win.is_visible().unwrap_or(false) {
                        hide_widget_window_sync(app);
                    } else {
                        let _ = show_widget_window_sync(app);
                    }
                }
            }
            "toggle_wake" => {
                let _ = app.emit("jarvis-toggle-wake", ());
            }
            "vision_capture" => {
                show_main_window_sync(app);
                let _ = app.emit("jarvis-vision-capture", ());
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main_window_sync(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

pub fn handle_window_close_to_tray(window: &tauri::Window, event: &WindowEvent) {
    if let WindowEvent::CloseRequested { api, .. } = event {
        match window.label() {
            "main" => {
                api.prevent_close();
                let _ = window.hide();
            }
            "widget" => {
                api.prevent_close();
                hide_widget_window_sync(window.app_handle());
            }
            _ => {}
        }
    }
}
