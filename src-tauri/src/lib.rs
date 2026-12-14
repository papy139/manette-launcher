mod achievements;
mod commands;
mod db;
mod gog;
mod heroic;
mod itch;
mod launch;
mod meta;
mod owner;
mod paths;
mod scan;
mod sgdb;
mod steamapi;
mod stores;
mod track;

use commands::*;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

pub(crate) struct Db(pub(crate) Mutex<rusqlite::Connection>);

impl Db {
    pub(crate) fn conn(&self) -> std::sync::MutexGuard<'_, rusqlite::Connection> {
        self.0.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
    }
}

fn epic_data() -> std::path::PathBuf {
    scan::epic_data_dir().unwrap_or_else(|| programdata().join(r"Epic\EpicGamesLauncher\Data"))
}

pub fn system_exe(name: &str) -> std::path::PathBuf {
    let root = std::path::PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into()));
    if name == "explorer.exe" { root.join(name) } else { root.join("System32").join(name) }
}

fn programdata() -> std::path::PathBuf {
    paths::programdata()
}

fn init_db(app: &tauri::App) -> Result<(rusqlite::Connection, bool), Box<dyn std::error::Error>> {
    let path = match paths::db_path() {
        Some(path) => {
            if let Some(dir) = path.parent() {
                std::fs::create_dir_all(dir)?;
            }
            path
        }
        None => {
            let dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&dir)?;
            dir.join("library.db")
        }
    };
    let dir = path.parent().expect("dossier de la base").to_path_buf();
    let conn = match db::open(&path) {
        Err(rusqlite::Error::SqliteFailure(e, _))
            if matches!(e.code, rusqlite::ErrorCode::DatabaseCorrupt | rusqlite::ErrorCode::NotADatabase) =>
        {
            eprintln!("Base abîmée, mise de côté : {e}");
            let stamp = scan::now();
            for ext in ["", "-wal", "-shm"] {
                let _ = std::fs::rename(dir.join(format!("library.db{ext}")), dir.join(format!("library.db{ext}.abimee-{stamp}")));
            }
            db::open(&path)?
        }
        r => r?,
    };
    let fresh = db::is_empty(&conn)?;
    Ok((conn, fresh))
}

fn first_scan(app: tauri::AppHandle, fresh: bool) {
    let result = collect_scan();
    {
        let db = app.state::<Db>();
        let mut conn = db.conn();
        apply_scan(&mut conn, result);
        if fresh {
            let _ = conn.execute_batch("UPDATE games SET added_at = NULL; UPDATE game_sources SET installed_at = NULL;");
        }
    }
    let _ = app.emit("games-changed", ());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
        }
    }));
    builder
        .plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("guard")
                .on_navigation(|_, url| {
                    matches!(url.host_str(), Some("tauri.localhost")) || (cfg!(debug_assertions) && url.host_str() == Some("localhost"))
                })
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let (conn, fresh) = init_db(app)?;
            app.manage(Db(Mutex::new(conn)));
            let handle = app.handle().clone();
            std::thread::spawn(move || first_scan(handle, fresh));
            track::start(app.handle().clone(), epic_data());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::library::get_games,
            commands::library::game_platforms,
            commands::play::game_action,
            commands::play::running_games,
            commands::play::open_store,
            commands::library::set_favorite,
            commands::steam::get_meta,
            commands::steam::steam_key_set,
            commands::steam::steam_key_clear,
            commands::steam::steam_key_status,
            commands::steam::steam_sync,
            commands::steam::open_steam_key_page,
            commands::itch::itch_key_status,
            commands::itch::itch_key_set,
            commands::itch::itch_key_clear,
            commands::itch::itch_sync,
            commands::itch::open_itch_key_page,
            commands::art::art_batch,
            commands::art::art_fallback,
            commands::art::meta_batch,
            commands::steam::steam_persona,
            commands::steam::steam_assets,
            commands::steam::steam_info_batch,
            commands::library::add_game_exe,
            commands::library::set_game_exe,
            commands::library::exe_icon,
            commands::art::rename_game,
            commands::art::store_matches,
            commands::art::set_match,
            commands::art::igdb_key_set,
            commands::art::igdb_key_clear,
            commands::art::igdb_key_status,
            commands::art::open_igdb_page,
            commands::art::sgdb_key_set,
            commands::art::sgdb_key_clear,
            commands::art::sgdb_key_status,
            commands::art::open_sgdb_page,
            commands::play::copy_text,
            commands::library::pick_image,
            commands::library::set_game_extra,
            commands::library::remove_game,
            commands::update::check_update,
            commands::update::install_update,
            commands::update::open_release,
            commands::library::est_size_batch,
            commands::steam::translate,
            commands::library::rescan,
            commands::stats::stats,
            commands::play::set_autostart,
            commands::library::set_hidden,
            commands::play::power,
            commands::play::perf_usage,
            commands::library::sizes_batch,
            commands::play::free_games,
            commands::play::open_free,
            commands::art::xbox_meta_batch,
            achievements::ach_game,
            achievements::ach_state,
            achievements::ach_sync,
            achievements::ach_stale
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
