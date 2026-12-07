use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent};

use crate::network::protocol::DEFAULT_SERVER_PORT;

pub fn setup_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let open_item = MenuItem::with_id(app, "open", "Открыть JarvisHub", true, None::<&str>)?;
    let vision_item = MenuItem::with_id(
        app,
        "vision_capture",
        "Глаза Джарвиса (Скриншот)",
        true,
        Some("CmdOrCtrl+Shift+J"),
    )?;
    let status_item = MenuItem::with_id(
        app,
        "status",
        &format!("Статус сервера: активен (порт {})", DEFAULT_SERVER_PORT),
        false,
        None::<&str>,
    )?;
    let quit_item = MenuItem::with_id(app, "quit", "Выход", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&open_item, &vision_item, &status_item, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("jarvishub-tray")
        .menu(&menu)
        .tooltip("JarvisHub • 24/7 P2P Mesh & Mobile Portal")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => show_main_window(app),
            "vision_capture" => {
                show_main_window(app);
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
                show_main_window(tray.app_handle());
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
        if window.label() == "main" {
            api.prevent_close();
            let _ = window.hide();
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}
