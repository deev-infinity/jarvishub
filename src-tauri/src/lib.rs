mod commands;
mod db;
mod models;
mod network;
mod system;

use std::sync::Arc;

use tauri::Manager;

use commands::apps::launch_app;
use commands::browser::{open_url, read_active_browser_tab, read_local_clipboard};
use commands::device::get_device_info;
use commands::files::{
    assistant_create_file, assistant_edit_file, assistant_read_file, fs_create_directory,
    fs_move_or_copy,
};
use commands::fs_ops::{inspect_path, open_in_editor, open_in_system, open_in_terminal};
use commands::jarvis::{
    create_note_file, get_gemini_api_key, jarvis_gemini_generate, jarvis_resolve_live_model,
    save_gemini_api_key,
};
use commands::projects::{
    delete_project, list_projects, run_project_dev_server, toggle_project_task, upsert_project,
};
use db::{get_db_url, get_default_transfer_dir};
use network::client::{
    connect_peer_manual, control_local_session, control_peer_session, copy_to_clipboard,
    create_access_profile, delete_access_profile, fetch_peer_remote_tree, get_network_settings,
    list_access_profiles, list_discovered_peers, notify_peers_tree_changed, pull_from_peer,
    send_clipboard_to_peer, sync_peer, toggle_access_profile, transfer_to_peer,
    update_network_settings, update_peer_mac, wake_peer,
};
use system::monitor::get_hardware_stats;
use system::tray::{handle_window_close_to_tray, setup_tray};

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

            app.manage(Arc::clone(&network_state.hardware_monitor));
            app.manage(network_state);

            if let Err(err) = setup_tray(app.handle()) {
                eprintln!("[JarvisHub Tray] setup error: {}", err);
            }

            Ok(())
        })
        .on_window_event(handle_window_close_to_tray)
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
            jarvis_resolve_live_model,
            get_gemini_api_key,
            save_gemini_api_key,
            update_peer_mac,
            wake_peer,
            control_local_session,
            control_peer_session,
            get_hardware_stats,
            list_access_profiles,
            create_access_profile,
            toggle_access_profile,
            delete_access_profile,
            launch_app,
            assistant_create_file,
            assistant_read_file,
            assistant_edit_file,
            fs_create_directory,
            fs_move_or_copy,
            open_url,
            read_active_browser_tab,
            read_local_clipboard,
            list_projects,
            upsert_project,
            delete_project,
            toggle_project_task,
            run_project_dev_server,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
