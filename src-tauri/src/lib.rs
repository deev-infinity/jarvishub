mod commands;
mod db;
mod models;

use commands::device::get_device_info;
use commands::fs_ops::{inspect_path, open_in_editor, open_in_system, open_in_terminal};
use db::get_db_url;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let db_url = db::build_sqlite_url(app.handle())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            app.handle().plugin(
                tauri_plugin_sql::Builder::default()
                    .add_migrations(&db_url, db::migrations())
                    .build(),
            )?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_device_info,
            get_db_url,
            inspect_path,
            open_in_system,
            open_in_editor,
            open_in_terminal,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
