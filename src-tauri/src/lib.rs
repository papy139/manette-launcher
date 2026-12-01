mod db;
mod launch;
mod meta;
mod scan;
mod steamapi;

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

/// Liste complète des jeux Steam avec la clé `key` : interroge Steam (hors verrou) puis met la
/// base à jour. Renvoie le nombre de jeux ajoutés.
async fn steam_owned_sync(db: &State<'_, Db>, key: String) -> Result<usize, String> {
    let steamid = steamapi::steam_id().ok_or("Compte Steam introuvable sur ce PC")?;
    let (played, names) = tauri::async_runtime::spawn_blocking(move || steamapi::fetch_owned(&key, &steamid))
        .await
        .map_err(|e| e.to_string())??;
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    scan::sync_played(&mut conn, &played, &names).map_err(|e| e.to_string())
}

/// Enregistre la clé API Steam après l'avoir essayée (une clé refusée n'est pas gardée).
#[tauri::command]
async fn steam_key_set(db: State<'_, Db>, key: String) -> Result<usize, String> {
    let key = key.trim().to_string();
    if !steamapi::valid_key(&key) {
        return Err("Une clé Steam fait 32 caractères (chiffres et lettres A à F)".into());
    }
    let added = steam_owned_sync(&db, key.clone()).await?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    steamapi::set_key(&conn, &key).map_err(|e| e.to_string())?;
    Ok(added)
}

/// Oublie la clé (les jeux déjà ajoutés restent).
#[tauri::command]
fn steam_key_clear(db: State<Db>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    steamapi::clear_key(&conn).map_err(|e| e.to_string())
}

/// Une clé est-elle enregistrée ? (la clé elle-même ne sort jamais)
#[tauri::command]
fn steam_key_status(db: State<Db>) -> Result<bool, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    Ok(steamapi::get_key(&conn).is_some())
}

/// Au démarrage, si une clé est enregistrée : remet à jour la liste complète. `None` sans clé.
#[tauri::command]
async fn steam_sync(db: State<'_, Db>) -> Result<Option<usize>, String> {
    let key = { steamapi::get_key(&*db.0.lock().map_err(|e| e.to_string())?) };
    match key {
        Some(k) => steam_owned_sync(&db, k).await.map(Some),
        None => Ok(None),
    }
}

/// Adresses des images Steam des jeux dont l'image classique a échoué (100 jeux max par appel).
#[tauri::command]
async fn steam_assets(appids: Vec<String>) -> Result<std::collections::HashMap<String, std::collections::HashMap<String, String>>, String> {
    if appids.len() > 100 || appids.iter().any(|a| a.is_empty() || a.len() > 10 || !a.bytes().all(|b| b.is_ascii_digit())) {
        return Err("appids invalides".into());
    }
    tauri::async_runtime::spawn_blocking(move || meta::fetch_assets(&appids)).await.map_err(|e| e.to_string())
}

/// Pseudo Steam du compte connecté sur ce PC (pseudo par défaut du profil), `None` sans Steam.
#[tauri::command]
fn steam_persona() -> Option<String> {
    steamapi::persona()
}

/// Ouvre la page Steam où l'on obtient sa clé (adresse fixe).
#[tauri::command]
fn open_steam_key_page(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://steamcommunity.com/dev/apikey", None::<&str>).map_err(|e| e.to_string())
}

/// Jeux sans source Steam (Epic, Ubisoft…) : cherche le même jeu sur le magasin Steam pour avoir
/// sa jaquette, ses infos et sa bande-annonce. Traite un paquet (≈ 30 s, débit limité) et renvoie
/// (jeux trouvés dans ce paquet, jeux restant à chercher). Le front rappelle tant qu'il en reste.
#[tauri::command]
async fn art_batch(db: State<'_, Db>) -> Result<(usize, usize), String> {
    const PER_BATCH: usize = 20;
    let todo: Vec<(i64, String)> = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT g.id, g.name FROM games g JOIN game_sources s ON s.game_id = g.id
                 WHERE g.art_appid IS NULL GROUP BY g.id HAVING sum(s.store = 'Steam') = 0
                 ORDER BY max(s.installed) DESC, sum(s.playtime) DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map([PER_BATCH as i64 + 1], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|e| e.to_string())?
    };
    let mut found = 0;
    for (id, name) in todo.iter().take(PER_BATCH) {
        let n = name.clone();
        let Some(appid) = tauri::async_runtime::spawn_blocking(move || meta::search_appid(&n)).await.map_err(|e| e.to_string())? else {
            return Err("magasin Steam injoignable".into()); // hors ligne : on retentera au prochain démarrage
        };
        found += appid.is_some() as usize;
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.execute("UPDATE games SET art_appid = ?1 WHERE id = ?2", rusqlite::params![appid.unwrap_or_default(), id])
            .map_err(|e| e.to_string())?;
    }
    Ok((found, todo.len().saturating_sub(PER_BATCH)))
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
        .invoke_handler(tauri::generate_handler![
            get_games, launch_game, open_store, set_finished, get_meta,
            steam_key_set, steam_key_clear, steam_key_status, steam_sync, open_steam_key_page, art_batch, steam_persona, steam_assets
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
