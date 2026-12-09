mod commands;
mod db;
mod models;
mod network;
mod system;

use std::sync::Arc;

use tauri::Manager;

use commands::apps::launch_app;
use commands::browser::{
    browser_automate, open_url, open_url_or_search, read_active_browser_tab, read_local_clipboard,
};
use commands::device::get_device_info;
use commands::files::{
    assistant_create_file, assistant_edit_file, assistant_read_file, fs_create_directory,
    fs_move_or_copy, list_or_manage_files, read_chat_attachment, read_text_file_full,
};
use commands::fs_ops::{inspect_path, open_in_editor, open_in_system, open_in_terminal};
use commands::jarvis::{
    create_note_file, get_gemini_api_key, jarvis_gemini_generate, jarvis_resolve_live_model,
    save_gemini_api_key,
};
use commands::jobs::{
    create_jarvis_job, delete_jarvis_job, list_jarvis_job_runs, list_jarvis_jobs,
    run_jarvis_job_now, toggle_jarvis_job,
};
use commands::memory::{
    init_memory_store_at_path, memory_forget, memory_list, memory_remember, memory_search,
    resolve_memory_db_path,
};
use commands::projects::{
    delete_project, list_projects, run_project_dev_server, toggle_project_task, upsert_project,
};
use commands::skills::{
    delete_jarvis_skill, list_jarvis_skills, toggle_jarvis_skill, upsert_jarvis_skill,
};
use commands::vision::{capture_screen, get_active_window_context};
use commands::widget::{
    claim_audio_focus, get_audio_focus_owner, hide_widget_window_cmd, is_widget_visible_cmd,
    open_main_window_cmd, open_widget_window_cmd, set_main_always_on_top, set_main_focus_mode,
    set_widget_always_on_top, toggle_widget_window_cmd, AudioFocusState, FocusModeState,
};
use db::{get_db_url, get_default_drop_dir, get_default_transfer_dir};
use network::client::{
    browser_companion_command, browser_companion_status, connect_peer_manual, control_local_session,
    control_peer_session, copy_to_clipboard, create_access_profile, delete_access_profile,
    drop_paths_to_peer, fetch_peer_remote_tree, get_local_node_capabilities, get_network_settings,
    get_peer_capabilities, get_peer_telemetry, list_access_profiles, list_discovered_peers,
    list_mobile_drops_cmd, notify_peers_tree_changed, pull_from_peer, push_file_to_mobile,
    regenerate_mobile_pin, remote_fs_list, remote_fs_pull, remote_fs_roots, remote_fs_search,
    run_distributed_task, send_clipboard_to_peer, set_local_node_capabilities, sync_peer,
    toggle_access_profile, transfer_to_peer, update_network_settings, update_peer_mac, wake_peer,
};
use system::monitor::{get_hardware_stats, kill_local_process};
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

            let memory_db_path = resolve_memory_db_path(app.handle())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            let memory_store = Arc::new(
                tauri::async_runtime::block_on(init_memory_store_at_path(&memory_db_path))
                    .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?,
            );

            let network_state = tauri::async_runtime::block_on(
                network::init_and_start_network(
                    app.handle().clone(),
                    db_path,
                    Some(Arc::clone(&memory_store)),
                ),
            )
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;

            let tray_port = network_state.port;
            app.manage(Arc::new(AudioFocusState::new("main")));
            app.manage(Arc::new(FocusModeState::default()));
            app.manage(memory_store);
            app.manage(Arc::clone(&network_state.hardware_monitor));
            app.manage(network_state);

            if let Err(err) = setup_tray(app.handle(), tray_port) {
                eprintln!("[JarvisHub Tray] setup error: {}", err);
            }

            #[cfg(target_os = "windows")]
            for win_label in ["main", "widget"] {
                if let Some(target_win) = app.get_webview_window(win_label) {
                    let _ = target_win.with_webview(|platform_webview| unsafe {
                        use webview2_com::Microsoft::Web::WebView2::Win32::{
                            COREWEBVIEW2_PERMISSION_KIND, COREWEBVIEW2_PERMISSION_KIND_MICROPHONE,
                            COREWEBVIEW2_PERMISSION_STATE_ALLOW,
                        };
                        use webview2_com::PermissionRequestedEventHandler;

                        if let Ok(core) = platform_webview.controller().CoreWebView2() {
                            let mut token: i64 = 0;
                            let _ = core.add_PermissionRequested(
                                &PermissionRequestedEventHandler::create(Box::new(|_, args| {
                                    let Some(args) = args else {
                                        return Ok(());
                                    };
                                    let mut kind = COREWEBVIEW2_PERMISSION_KIND::default();
                                    args.PermissionKind(&mut kind)?;
                                    if kind == COREWEBVIEW2_PERMISSION_KIND_MICROPHONE {
                                        args.SetState(COREWEBVIEW2_PERMISSION_STATE_ALLOW)?;
                                    }
                                    Ok(())
                                })),
                                &mut token,
                            );
                        }
                    });
                }
            }

            Ok(())
        })
        .on_window_event(handle_window_close_to_tray)
        .invoke_handler(tauri::generate_handler![
            get_device_info,
            get_db_url,
            get_default_transfer_dir,
            get_default_drop_dir,
            drop_paths_to_peer,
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
            remote_fs_roots,
            remote_fs_list,
            remote_fs_search,
            remote_fs_pull,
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
            kill_local_process,
            get_peer_telemetry,
            list_access_profiles,
            create_access_profile,
            toggle_access_profile,
            delete_access_profile,
            launch_app,
            assistant_create_file,
            assistant_read_file,
            assistant_edit_file,
            read_text_file_full,
            read_chat_attachment,
            fs_create_directory,
            fs_move_or_copy,
            list_or_manage_files,
            open_url,
            open_url_or_search,
            read_active_browser_tab,
            read_local_clipboard,
            browser_automate,
            list_projects,
            upsert_project,
            delete_project,
            toggle_project_task,
            run_project_dev_server,
            capture_screen,
            get_active_window_context,
            memory_remember,
            memory_list,
            memory_search,
            memory_forget,
            list_jarvis_skills,
            upsert_jarvis_skill,
            toggle_jarvis_skill,
            delete_jarvis_skill,
            get_local_node_capabilities,
            set_local_node_capabilities,
            get_peer_capabilities,
            run_distributed_task,
            list_jarvis_jobs,
            create_jarvis_job,
            toggle_jarvis_job,
            delete_jarvis_job,
            run_jarvis_job_now,
            list_jarvis_job_runs,
            open_main_window_cmd,
            open_widget_window_cmd,
            hide_widget_window_cmd,
            toggle_widget_window_cmd,
            is_widget_visible_cmd,
            set_widget_always_on_top,
            set_main_focus_mode,
            set_main_always_on_top,
            get_audio_focus_owner,
            claim_audio_focus,
            regenerate_mobile_pin,
            push_file_to_mobile,
            list_mobile_drops_cmd,
            browser_companion_status,
            browser_companion_command,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
