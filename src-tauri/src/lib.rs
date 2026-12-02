mod commands;
mod db;
mod models;
mod network;

use tauri::Manager;

use commands::device::get_device_info;
use commands::fs_ops::{inspect_path, open_in_editor, open_in_system, open_in_terminal};
use commands::jarvis::{create_note_file, jarvis_gemini_generate};
use db::{get_db_url, get_default_transfer_dir};
use network::client::{
    connect_peer_manual, copy_to_clipboard, fetch_peer_remote_tree, get_network_settings,
    list_discovered_peers, notify_peers_tree_changed, pull_from_peer, send_clipboard_to_peer,
    sync_peer, transfer_to_peer, update_network_settings,
};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let db_path = db::resolve_db_path(app.handle())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            let db_url = format!("sqlite:{}", db_path.to_string_lossy());

            app.handle().plugin(
                tauri_plugin_sql::Builder::default()
                    .add_migrations(&db_url, db::migrations())
                    .build(),
            )?;

            let network_state = tauri::async_runtime::block_on(
                network::init_and_start_network(app.handle().clone(), db_path),
            )
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            app.manage(network_state);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_device_info,
            get_db_url,
            get_default_transfer_dir,
            inspect_path,
            open_in_system,
            open_in_editor,
            open_in_terminal,
            get_network_settings,
            update_network_settings,
            list_discovered_peers,
            connect_peer_manual,
            sync_peer,
            fetch_peer_remote_tree,
            notify_peers_tree_changed,
            send_clipboard_to_peer,
            copy_to_clipboard,
            transfer_to_peer,
            pull_from_peer,
            create_note_file,
            jarvis_gemini_generate,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
