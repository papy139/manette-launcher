mod db;

use std::sync::Mutex;
use tauri::{Manager, State};

/// Connexion SQLite partagée entre les commandes.
// ponytail: un seul Mutex global, suffisant pour une app mono-utilisateur.
struct Db(Mutex<rusqlite::Connection>);

/// Renvoie toute la bibliothèque au front.
#[tauri::command]
fn get_games(db: State<Db>) -> Result<Vec<db::GameRow>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    db::all_games(&conn).map_err(|e| e.to_string())
}

/// Ouvre la base (dans le dossier de données de l'utilisateur). Si elle est vide
/// et qu'un export Playnite a été déposé dans `<données de l'app>\seed\`
/// (game.csv + data.js facultatif), il est importé. Sinon la bibliothèque reste
/// vide : la détection automatique des launchers prendra le relais.
// ponytail: import CSV provisoire, remplacé par la détection Steam/Epic (docs/sources-de-jeux.md).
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
    Ok(conn)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let conn = init_db(app)?;
            app.manage(Db(Mutex::new(conn)));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_games])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
