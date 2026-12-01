mod db;
mod launch;
mod meta;
mod scan;

use std::sync::Mutex;
use tauri::{Manager, State};
use tauri_plugin_opener::OpenerExt;

/// Connexion SQLite partagée entre les commandes.
// ponytail: un seul Mutex global, suffisant pour une app mono-utilisateur.
struct Db(Mutex<rusqlite::Connection>);

/// Renvoie toute la bibliothèque au front.
#[tauri::command]
fn get_games(db: State<Db>) -> Result<Vec<db::GameRow>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    db::all_games(&conn).map_err(|e| e.to_string())
}

/// Choisit la source du jeu en base et renvoie (magasin, id).
fn source_of(db: &State<Db>, game_id: i64) -> Result<(String, String), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let sources = db::game_sources(&conn, game_id).map_err(|e| e.to_string())?;
    launch::pick_source(&sources).ok_or_else(|| "jeu introuvable".to_string())
}

/// Lance le jeu. Le front n'envoie que l'id : l'URI est construite ici.
#[tauri::command]
fn launch_game(app: tauri::AppHandle, db: State<Db>, game_id: i64) -> Result<(), String> {
    let (store, id) = source_of(&db, game_id)?;
    let uri = launch::launch_uri(&store, &id)?;
    app.opener().open_url(uri, None::<&str>).map_err(|e| e.to_string())
}

/// Ouvre la page magasin du jeu dans le navigateur.
#[tauri::command]
fn open_store(app: tauri::AppHandle, db: State<Db>, game_id: i64) -> Result<(), String> {
    let (store, id) = source_of(&db, game_id)?;
    let url = launch::store_url(&store, &id)?;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

/// Marque un jeu comme fini (ou non).
#[tauri::command]
fn set_finished(db: State<Db>, game_id: i64, finished: bool) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    db::set_finished(&conn, game_id, finished).map_err(|e| e.to_string())
}

/// Infos Steam d'un jeu : cache d'abord, sinon réseau. Un échec réseau donne
/// `Ok(None)` et n'est jamais mis en cache (la fiche s'affiche sans les infos).
#[tauri::command]
async fn get_meta(db: State<'_, Db>, app_id: String) -> Result<Option<meta::SteamMeta>, String> {
    if app_id.is_empty() || !app_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("appid invalide".into());
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs() as i64;
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        if let Some(m) = meta::cache_get(&conn, &app_id, now) {
            return Ok(Some(m));
        }
    } // verrou relâché avant le réseau
    let id = app_id.clone();
    let fetched = tauri::async_runtime::spawn_blocking(move || meta::fetch(&id))
        .await
        .map_err(|e| e.to_string())?;
    if let Some(m) = &fetched {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        meta::cache_put(&conn, &app_id, m, now);
    }
    Ok(fetched)
}

/// Ouvre la base (dans le dossier de données de l'utilisateur).
/// 1. Si elle est vide et qu'un export Playnite a été déposé dans `<données de l'app>\seed\`
///    (game.csv + data.js facultatif), il est importé (facultatif, pour garder ses notes).
/// 2. À chaque démarrage, les jeux installés (Steam, Epic) et les jeux Steam déjà lancés
///    (avec temps de jeu et dernière partie) sont détectés et ajoutés.
// ponytail: les jeux Steam possédés mais jamais lancés ne sont pas visibles sans l'API Steam
// (clé personnelle, docs/sources-de-jeux.md) ; à ajouter si quelqu'un les réclame.
fn init_db(app: &tauri::App) -> Result<rusqlite::Connection, Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?; // %APPDATA%\dev.local.manettelauncher
    std::fs::create_dir_all(&dir)?;
    let mut conn = db::open(&dir.join("library.db"))?;
    let seed = dir.join("seed");
    if db::is_empty(&conn)? && seed.join("game.csv").exists() {
        let csv = std::fs::read_to_string(seed.join("game.csv"))?;
        let js = std::fs::read_to_string(seed.join("data.js")).unwrap_or_else(|_| "{}".into());
        let stats = db::import(&mut conn, &csv, &js)?;
        println!("Import initial : {stats:?}");
    }
    let epic_manifests = std::path::PathBuf::from(std::env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".into()))
        .join(r"Epic\EpicGamesLauncher\Data\Manifests");
    let mut found = scan::steam_installed();
    found.extend(scan::epic_installed(&epic_manifests));
    match scan::sync_installed(&mut conn, &found) {
        Ok(added) => println!("Jeux installés détectés : {} ({added} nouveaux)", found.len()),
        Err(e) => eprintln!("Détection des jeux installés impossible : {e}"), // l'app démarre quand même
    }
    let (played, names) = scan::steam_played();
    match scan::sync_played(&mut conn, &played, &names) {
        Ok(added) => println!("Jeux Steam déjà lancés : {} ({added} nouveaux)", played.len()),
        Err(e) => eprintln!("Lecture du temps de jeu Steam impossible : {e}"),
    }
    Ok(conn)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let conn = init_db(app)?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_games, launch_game, open_store, set_finished, get_meta])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
