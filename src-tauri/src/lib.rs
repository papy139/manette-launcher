mod db;
mod launch;
mod meta;
mod scan;
mod steamapi;
mod stores;
mod track;

use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_opener::OpenerExt;

pub(crate) struct Db(pub(crate) Mutex<rusqlite::Connection>);

#[tauri::command]
fn get_games(db: State<Db>) -> Result<Vec<db::GameRow>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    db::all_games(&conn).map_err(|e| e.to_string())
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct Platform {
    store: String,
    installed: bool,
    can_launch: bool,
    can_install: bool,
}

fn programdata() -> std::path::PathBuf {
    std::path::PathBuf::from(std::env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".into()))
}

#[tauri::command]
fn game_platforms(db: State<Db>, game_id: i64) -> Result<Vec<Platform>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let sources = db::game_sources(&conn, game_id).map_err(|e| e.to_string())?;
    Ok(sources
        .into_iter()
        .map(|(store, id, installed)| Platform {
            can_launch: launch::launch_uri(&store, &id).is_ok() || launch::exe_command(&store, &id).is_ok() || (store == "Xbox" && launch::xbox_ok(&id)),
            can_install: launch::install_uri(&store, &id).is_ok() || (store == "Riot" && launch::exe_command(&store, &id).is_ok()),
            store,
            installed,
        })
        .collect())
}

#[tauri::command]
fn game_action(app: tauri::AppHandle, db: State<Db>, game_id: i64, store: String, install: bool) -> Result<(), String> {
    let id = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        db::game_sources(&conn, game_id)
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|s| s.0 == store)
            .map(|s| s.1)
            .ok_or("plateforme inconnue pour ce jeu")?
    };
    if store == "Xbox" {
        if install || !launch::xbox_ok(&id) {
            return Err("lancement impossible".into());
        }
        return std::process::Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{id}")).spawn().map(|_| ()).map_err(|e| e.to_string());
    }
    if launch::EXE_STORES.contains(&store.as_str()) {
        if install && store != "Riot" {
            return Err("installation impossible depuis l'app".into());
        }
        let (exe, args) = launch::exe_command(&store, &id)?;
        let mut cmd = std::process::Command::new(&exe);
        cmd.args(args);
        if let Some(dir) = exe.parent() {
            cmd.current_dir(dir);
        }
        return cmd.spawn().map(|_| ()).map_err(|e| e.to_string());
    }
    let epic = (store == "Epic").then(|| scan::epic_catalog(&programdata()).into_iter().find(|e| e.app == id)).flatten();
    let uri = match epic {
        Some(e) => launch::epic_uri(&e.namespace, &e.catalog, &e.app, install)?,
        None if install => launch::install_uri(&store, &id)?,
        None => launch::launch_uri(&store, &id)?,
    };
    if install && store == "Epic" && !epic_running() {
        open_epic_when_ready(app, uri);
        return Ok(());
    }
    app.opener().open_url(uri, None::<&str>).map_err(|e| e.to_string())
}

fn epic_running() -> bool {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let Ok(mut sys) = System::new() else { return false };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().values().any(|p| p.name().eq_ignore_ascii_case("EpicGamesLauncher.exe"))
}

fn epic_log_head() -> Option<(String, usize)> {
    let path = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join(r"EpicGamesLauncher\Saved\Logs\EpicGamesLauncher.log");
    let text = String::from_utf8_lossy(&std::fs::read(path).ok()?).into_owned();
    Some((text.lines().next().unwrap_or_default().to_string(), text.matches("entitled apps").count()))
}

fn open_epic_when_ready(app: tauri::AppHandle, uri: String) {
    use std::time::{Duration, Instant};
    std::thread::spawn(move || {
        let before = epic_log_head().map(|h| h.0);
        let _ = app.opener().open_url("com.epicgames.launcher://store", None::<&str>);
        let start = Instant::now();
        let (mut seen, mut changed) = (0, start);
        while start.elapsed() < Duration::from_secs(60) {
            std::thread::sleep(Duration::from_millis(500));
            let Some((head, count)) = epic_log_head() else { continue };
            if Some(&head) == before.as_ref() || count == 0 {
                continue;
            }
            if count != seen {
                (seen, changed) = (count, Instant::now());
            } else if changed.elapsed() >= Duration::from_secs(5) && start.elapsed() >= Duration::from_secs(10) {
                break;
            }
        }
        let _ = app.opener().open_url(uri, None::<&str>);
    });
}

#[tauri::command]
fn open_store(app: tauri::AppHandle, db: State<Db>, game_id: i64) -> Result<(), String> {
    let (sources, name, art) = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let sources = db::game_sources(&conn, game_id).map_err(|e| e.to_string())?;
        let (name, art): (String, Option<String>) =
            conn.query_row("SELECT name, art_appid FROM games WHERE id = ?1", [game_id], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
        (sources, name, art)
    };
    let gog = sources.iter().find(|s| s.0 == "GOG").and_then(|s| stores::gog_product(&s.1));
    open_first(app, launch::store_targets(&sources, &name, art.as_deref(), gog.as_deref()))
}

fn open_first(app: tauri::AppHandle, targets: Vec<String>) -> Result<(), String> {
    let uri = targets.into_iter().find(|u| stores::scheme_ok(u)).ok_or("aucune page")?;
    if uri.starts_with("com.epicgames.launcher:") && !epic_running() {
        open_epic_when_ready(app, uri);
        return Ok(());
    }
    app.opener().open_url(uri, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn free_games() -> Result<Vec<meta::FreeGame>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut all = meta::epic_free().unwrap_or_default();
        all.extend(meta::steam_free().unwrap_or_default());
        all
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn open_free(app: tauri::AppHandle, store: String, id: String) -> Result<(), String> {
    let steam_ok = !id.is_empty() && id.len() <= 10 && id.bytes().all(|b| b.is_ascii_digit());
    let epic_ok = !id.is_empty() && id.len() <= 120 && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'/') && !id.contains("//");
    let (native, web) = match store.as_str() {
        "Steam" if steam_ok => (format!("steam://store/{id}"), format!("https://store.steampowered.com/app/{id}")),
        "Epic" if epic_ok => (format!("com.epicgames.launcher://store/p/{id}"), format!("https://store.epicgames.com/fr/p/{id}")),
        _ => return Err("page refusée".into()),
    };
    open_first(app, vec![native, web])
}

#[tauri::command]
async fn xbox_meta_batch(db: State<'_, Db>, lang: Option<String>) -> Result<usize, String> {
    let todo: Vec<String> = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.prepare("SELECT store_id FROM game_sources WHERE store = 'Xbox' AND NOT EXISTS (SELECT 1 FROM epic_meta WHERE app = 'xbox:' || store_id) LIMIT 40")
            .and_then(|mut st| st.query_map([], |r| r.get(0))?.collect())
            .map_err(|e| e.to_string())?
    };
    let english = lang.as_deref() == Some("en");
    let mut found = 0;
    for id in todo {
        let family = id.split('!').next().unwrap_or("").to_string();
        if !launch::xbox_ok(&id) {
            continue;
        }
        let Some(art) = tauri::async_runtime::spawn_blocking(move || meta::xbox_catalog(&family, english)).await.map_err(|e| e.to_string())? else {
            return Err("Microsoft Store injoignable".into());
        };
        let a = art.unwrap_or_default();
        found += a.tall.is_some() as usize;
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR REPLACE INTO epic_meta (app, tall, wide, about, genre, rev_pct, rev_count) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            rusqlite::params![format!("xbox:{id}"), a.tall, a.wide, a.about, a.genre, a.rev_pct, a.rev_count],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(found)
}

#[tauri::command]
fn set_hidden(db: State<Db>, game_id: i64, hidden: bool) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    db::set_hidden(&conn, game_id, hidden).map_err(|e| e.to_string())
}

#[tauri::command]
fn power(action: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let mut cmd = match action.as_str() {
        "off" => { let mut c = std::process::Command::new("shutdown"); c.args(["/s", "/t", "0"]); c }
        "restart" => { let mut c = std::process::Command::new("shutdown"); c.args(["/r", "/t", "0"]); c }
        "sleep" => {
            let mut c = std::process::Command::new("powershell");
            c.args(["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"]);
            c
        }
        _ => return Err("action inconnue".into()),
    };
    cmd.creation_flags(0x0800_0000).spawn().map(|_| ()).map_err(|e| e.to_string())
}

fn steam_language() -> String {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .and_then(|k| k.get_value::<String, _>("Language"))
        .ok()
        .filter(|l| !l.is_empty())
        .unwrap_or_else(|| "english".into())
}

#[tauri::command]
async fn sizes_batch(db: State<'_, Db>) -> Result<usize, String> {
    let (steam, dirs): (Vec<String>, Vec<(String, String, String)>) = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let steam = conn
            .prepare("SELECT store_id FROM game_sources WHERE store = 'Steam' AND installed = 0 AND size IS NULL")
            .and_then(|mut st| st.query_map([], |r| r.get(0))?.collect())
            .map_err(|e| e.to_string())?;
        let dirs = conn
            .prepare("SELECT store, store_id, coalesce(dir, '') FROM game_sources WHERE installed = 1 AND size IS NULL AND (dir IS NOT NULL OR store = 'Manuel')")
            .and_then(|mut st| st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect())
            .map_err(|e| e.to_string())?;
        (steam, dirs)
    };
    if steam.is_empty() && dirs.is_empty() {
        return Ok(0);
    }
    let (steam_sizes, dir_sizes) = tauri::async_runtime::spawn_blocking(move || {
        let wanted: std::collections::HashSet<u32> = steam.iter().filter_map(|a| a.parse().ok()).collect();
        let sizes = steamlocate::SteamDir::locate()
            .ok()
            .and_then(|d| std::fs::read(d.path().join(r"appcache\appinfo.vdf")).ok())
            .map(|data| scan::appinfo_sizes(&data, &wanted, &steam_language()))
            .unwrap_or_default();
        let steam_sizes: Vec<(String, i64)> = steam.into_iter().map(|a| {
            let size = a.parse().ok().and_then(|n: u32| sizes.get(&n).copied()).unwrap_or(0);
            (a, size)
        }).collect();
        let dir_sizes: Vec<(String, String, i64)> = dirs.into_iter().map(|(store, id, dir)| {
            let dir = if dir.is_empty() { std::path::Path::new(&id).parent().and_then(|p| track::folder(&p.display().to_string())).unwrap_or_default() } else { dir };
            let size = if dir.is_empty() { 0 } else { scan::dir_size(std::path::Path::new(&dir)) as i64 };
            (store, id, size)
        }).collect();
        (steam_sizes, dir_sizes)
    })
    .await
    .map_err(|e| e.to_string())?;
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let n = steam_sizes.len() + dir_sizes.len();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for (id, size) in steam_sizes {
        let _ = tx.execute("UPDATE game_sources SET size = ?2 WHERE store = 'Steam' AND store_id = ?1 AND installed = 0", rusqlite::params![id, size]);
    }
    for (store, id, size) in dir_sizes {
        let _ = tx.execute("UPDATE game_sources SET size = ?3 WHERE store = ?1 AND store_id = ?2", rusqlite::params![store, id, size]);
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(n)
}

#[tauri::command]
fn set_favorite(db: State<Db>, game_id: i64, favorite: bool) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    db::set_favorite(&conn, game_id, favorite).map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_meta(db: State<'_, Db>, app_id: String, cached_only: Option<bool>, lang: Option<String>) -> Result<Option<meta::SteamMeta>, String> {
    let english = lang.as_deref() == Some("en");
    let key = if english { format!("{app_id}:en:3") } else { format!("{app_id}:3") };
    if app_id.is_empty() || !app_id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("appid invalide".into());
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs() as i64;
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        if let Some(m) = meta::cache_get(&conn, &key, now) {
            return Ok(Some(m));
        }
    }
    if cached_only == Some(true) {
        return Ok(None);
    }
    let id = app_id.clone();
    let fetched = tauri::async_runtime::spawn_blocking(move || meta::fetch(&id, if english { "english" } else { "french" }))
        .await
        .map_err(|e| e.to_string())??;
    if let Some(m) = &fetched {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        meta::cache_put(&conn, &key, m, now);
    }
    Ok(fetched)
}

async fn steam_owned_sync(db: &State<'_, Db>, key: String) -> Result<usize, String> {
    let steamid = steamapi::steam_id().ok_or("Compte Steam introuvable sur ce PC")?;
    let (played, names) = tauri::async_runtime::spawn_blocking(move || steamapi::fetch_owned(&key, &steamid))
        .await
        .map_err(|e| e.to_string())??;
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    scan::sync_played(&mut conn, &played, &names).map_err(|e| e.to_string())
}

#[tauri::command]
async fn steam_key_set(db: State<'_, Db>, key: String) -> Result<usize, String> {
    let key = key.trim().to_string();
    if !steamapi::valid_key(&key) {
        return Err("Une clé Steam fait 32 caractères (chiffres et lettres A à F)".into());
    }
    let since = scan::now();
    let added = steam_owned_sync(&db, key.clone()).await?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("UPDATE games SET added_at = NULL WHERE added_at >= ?1", [since]).map_err(|e| e.to_string())?;
    steamapi::set_key(&conn, &key).map_err(|e| e.to_string())?;
    Ok(added)
}

#[tauri::command]
fn steam_key_clear(db: State<Db>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    steamapi::clear_key(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
fn steam_key_status(db: State<Db>) -> Result<bool, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    Ok(steamapi::get_key(&conn).is_some())
}

#[tauri::command]
async fn steam_sync(db: State<'_, Db>) -> Result<Option<usize>, String> {
    let key = { steamapi::get_key(&*db.0.lock().map_err(|e| e.to_string())?) };
    match key {
        Some(k) => steam_owned_sync(&db, k).await.map(Some),
        None => Ok(None),
    }
}

#[tauri::command]
async fn steam_assets(appids: Vec<String>) -> Result<std::collections::HashMap<String, std::collections::HashMap<String, String>>, String> {
    if appids.len() > 100 || appids.iter().any(|a| a.is_empty() || a.len() > 10 || !a.bytes().all(|b| b.is_ascii_digit())) {
        return Err("appids invalides".into());
    }
    tauri::async_runtime::spawn_blocking(move || meta::fetch_assets(&appids)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn steam_info_batch(db: State<'_, Db>) -> Result<usize, String> {
    let todo = { db::steam_info_todo(&*db.0.lock().map_err(|e| e.to_string())?, 100).map_err(|e| e.to_string())? };
    if todo.is_empty() {
        return Ok(0);
    }
    let ids = todo.clone();
    let info = tauri::async_runtime::spawn_blocking(move || meta::fetch_info(&ids))
        .await
        .map_err(|e| e.to_string())?
        .ok_or("magasin Steam injoignable")?;
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    db::set_steam_info(&mut conn, &todo, &info).map_err(|e| e.to_string())?;
    Ok(todo.len())
}

#[tauri::command]
async fn translate(db: State<'_, Db>, text: String, to: String) -> Result<String, String> {
    if to != "fr" && to != "en" {
        return Err("langue invalide".into());
    }
    let text: String = text.trim().chars().take(1500).collect();
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        if let Ok(out) = conn.query_row("SELECT out FROM translations WHERE lang = ?1 AND src = ?2", rusqlite::params![to, text], |r| r.get::<_, String>(0)) {
            return Ok(out);
        }
    }
    let (src, lang) = (text.clone(), to.clone());
    let out = tauri::async_runtime::spawn_blocking(move || meta::translate(&src, &lang))
        .await
        .map_err(|e| e.to_string())?
        .ok_or("traduction impossible")?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let _ = conn.execute("INSERT OR REPLACE INTO translations (lang, src, out) VALUES (?1, ?2, ?3)", rusqlite::params![to, text, out]);
    Ok(out)
}

#[tauri::command]
async fn est_size_batch(db: State<'_, Db>) -> Result<usize, String> {
    let todo = { db::est_size_todo(&*db.0.lock().map_err(|e| e.to_string())?, 10).map_err(|e| e.to_string())? };
    if todo.is_empty() {
        return Ok(0);
    }
    let ids = todo.clone();
    let sizes: Vec<(String, i64)> = tauri::async_runtime::spawn_blocking(move || {
        ids.into_iter().map_while(|a| meta::fetch(&a, "english").ok().map(|m| { let s = m.and_then(|m| m.storage).unwrap_or(0) as i64; (a, s) })).collect()
    })
    .await
    .map_err(|e| e.to_string())?;
    if sizes.is_empty() {
        return Err("magasin Steam injoignable".into());
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    for (a, s) in &sizes {
        let _ = conn.execute("UPDATE steam_info SET est_size = ?2 WHERE appid = ?1", rusqlite::params![a, s]);
    }
    Ok(sizes.len())
}

#[tauri::command]
async fn add_game_exe(app: tauri::AppHandle, db: State<'_, Db>) -> Result<Option<i64>, String> {
    use tauri_plugin_dialog::DialogExt;
    let Some(file) = app.dialog().file().set_title("Choisir le programme du jeu (.exe)").add_filter("Jeu", &["exe"]).blocking_pick_file() else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let name = scan::manual_name(&path);
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let path = path.to_string_lossy();
    scan::add_manual(&mut conn, &path, &name).map_err(|e| e.to_string())?;
    conn.query_row("SELECT game_id FROM game_sources WHERE store = 'Manuel' AND store_id = ?1", [&*path], |r| r.get(0)).map(Some).map_err(|e| e.to_string())
}

#[tauri::command]
async fn exe_icon(app: tauri::AppHandle, path: String) -> Result<String, String> {
    use std::hash::{Hash, Hasher};
    use std::os::windows::process::CommandExt;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    path.hash(&mut h);
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("icons");
    let file = dir.join(format!("{:x}.b64", h.finish()));
    if let Ok(s) = std::fs::read_to_string(&file) {
        return Ok(s);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", include_str!("exe_icon.ps1")])
            .env("ML_EXE", &path)
            .creation_flags(0x0800_0000)
            .output()
            .map_err(|e| e.to_string())?;
        let b64 = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if out.status.success() {
            let _ = std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&file, &b64));
        }
        Ok(b64)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn rename_game(db: State<'_, Db>, game_id: i64, name: String) -> Result<(i64, bool), String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("nom vide".into());
    }
    {
        let mut conn = db.0.lock().map_err(|e| e.to_string())?;
        if let Some(target) = scan::rename_merge(&mut conn, game_id, &name).map_err(|e| e.to_string())? {
            return Ok((target, true));
        }
    }
    let keys = igdb_keys(&db);
    let Some((appid, other)) = tauri::async_runtime::spawn_blocking(move || find_meta(&name, keys)).await.map_err(|e| e.to_string())? else {
        return Ok((game_id, false));
    };
    let found = appid.is_some() || other.is_some();
    save_found(&*db.0.lock().map_err(|e| e.to_string())?, game_id, appid, other)?;
    Ok((game_id, found))
}

fn save_meta(conn: &rusqlite::Connection, key: &str, a: &meta::XboxArt) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO epic_meta (app, tall, wide, about, genre, rev_pct, rev_count) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params![key, a.tall, a.wide, a.about, a.genre, a.rev_pct, a.rev_count],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

fn find_meta(name: &str, igdb: Option<(String, String)>) -> Option<(Option<String>, Option<(String, meta::XboxArt)>)> {
    let found = igdb.and_then(|(i, s)| meta::igdb_exact(&i, &s, name));
    if let Some((_, _, Some(appid))) = found {
        return Some((Some(appid), None));
    }
    let appid = meta::search_appid(name);
    match (appid, found) {
        (Some(Some(a)), _) => Some((Some(a), None)),
        (_, Some((key, art, _))) => Some((None, Some((key, art)))),
        (appid, None) => Some((appid?, None)),
    }
}

fn save_found(conn: &rusqlite::Connection, game_id: i64, appid: Option<String>, other: Option<(String, meta::XboxArt)>) -> Result<(), String> {
    if let Some((key, art)) = &other {
        save_meta(conn, key, art)?;
    }
    conn.execute("UPDATE games SET art_appid = ?1, pick = ?2 WHERE id = ?3", rusqlite::params![appid.unwrap_or_default(), other.map(|o| o.0), game_id])
        .map(|_| ())
        .map_err(|e| e.to_string())
}

fn igdb_keys(db: &Db) -> Option<(String, String)> {
    let conn = db.0.lock().ok()?;
    let get = |k: &str| conn.query_row("SELECT v FROM settings WHERE k = ?1", [k], |r| r.get::<_, String>(0)).ok();
    Some((get("igdb_id")?, get("igdb_secret")?))
}

#[tauri::command]
async fn igdb_key_set(db: State<'_, Db>, id: String, secret: String) -> Result<(), String> {
    let (id, secret) = (id.trim().to_string(), secret.trim().to_string());
    let (i, s) = (id.clone(), secret.clone());
    if !tauri::async_runtime::spawn_blocking(move || meta::igdb_check(&i, &s)).await.map_err(|e| e.to_string())? {
        return Err("Twitch a refusé cet ID client ou ce secret".into());
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("INSERT OR REPLACE INTO settings (k, v) VALUES ('igdb_id', ?1), ('igdb_secret', ?2)", rusqlite::params![id, secret])
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn igdb_key_clear(db: State<Db>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM settings WHERE k IN ('igdb_id', 'igdb_secret')", []).map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn igdb_key_status(db: State<Db>) -> bool {
    igdb_keys(&db).is_some()
}

#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    use std::io::Write;
    use std::os::windows::process::CommandExt;
    let mut child = std::process::Command::new("clip").creation_flags(0x08000000).stdin(std::process::Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    child.stdin.take().ok_or("clip")?.write_all(text.as_bytes()).map_err(|e| e.to_string())?;
    child.wait().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_igdb_page(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://dev.twitch.tv/console/apps/create", None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn store_matches(db: State<'_, Db>, name: String, lang: Option<String>) -> Result<Vec<(String, String, String)>, String> {
    let en = lang.as_deref() == Some("en");
    let keys = igdb_keys(&db);
    tauri::async_runtime::spawn_blocking(move || {
        let tag = |v: Vec<(String, String)>, store: &str| v.into_iter().map(|(i, n)| (i, n, store.to_string())).collect::<Vec<_>>();
        let mut all = tag(meta::search_list(&name), "Steam");
        if let Some((i, s)) = &keys {
            all.extend(tag(meta::igdb_search(i, s, &name), "IGDB"));
        }
        all.extend(tag(meta::ms_search(&name, en), "Microsoft Store"));
        all.extend(tag(meta::wiki_search(&name, en), "Wikipedia"));
        all
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_match(db: State<'_, Db>, game_id: i64, id: String, lang: Option<String>) -> Result<(), String> {
    let en = lang.as_deref() == Some("en");
    let other = id.starts_with("ms:") || id.starts_with("wiki:") || id.starts_with("igdb:");
    let keys = igdb_keys(&db);
    let art = if other {
        let i = id.clone();
        let fetch = move || match (i.strip_prefix("igdb:"), keys) {
            (Some(g), Some((k, s))) => meta::igdb_meta(&k, &s, g).map(|m| m.0),
            (Some(_), None) => None,
            _ => meta::store_meta(&i, en),
        };
        Some(tauri::async_runtime::spawn_blocking(fetch).await.map_err(|e| e.to_string())?.ok_or("fiche introuvable")?)
    } else {
        None
    };
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    if let Some(a) = art {
        save_meta(&conn, &id, &a)?;
    }
    conn.execute(
        "UPDATE games SET art_appid = ?1, pick = ?2, custom_art = CASE WHEN ?3 = '' THEN custom_art END WHERE id = ?4",
        rusqlite::params![if other { "" } else { id.as_str() }, other.then_some(&id), id, game_id],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

#[tauri::command]
async fn pick_image(app: tauri::AppHandle) -> Result<tauri::ipc::Response, String> {
    use tauri_plugin_dialog::DialogExt;
    let Some(file) = app.dialog().file().set_title("Choisir une image").add_filter("Image", &["png", "jpg", "jpeg", "webp", "bmp", "gif"]).blocking_pick_file() else {
        return Ok(tauri::ipc::Response::new(Vec::new()));
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    std::fs::read(path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_game_extra(db: State<Db>, game_id: i64, art: Option<String>, note: Option<String>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    if let Some(art) = art {
        conn.execute("UPDATE games SET custom_art = NULLIF(?1, '') WHERE id = ?2", rusqlite::params![art, game_id]).map_err(|e| e.to_string())?;
    }
    if let Some(note) = note {
        conn.execute("UPDATE games SET note = NULLIF(trim(?1), '') WHERE id = ?2", rusqlite::params![note, game_id]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn remove_game(db: State<Db>, game_id: i64) -> Result<(), String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    scan::remove_manual(&mut conn, game_id).map_err(|e| e.to_string())
}

#[tauri::command]
async fn check_update(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| serde_json::json!({ "version": u.version, "notes": u.body })))
}

fn release_url(version: &str) -> Option<String> {
    let ok = !version.is_empty() && version.len() <= 20 && version.bytes().all(|b| b.is_ascii_digit() || b == b'.');
    ok.then(|| format!("https://github.com/papy139/manette-launcher/releases/tag/v{version}"))
}

#[tauri::command]
fn open_release(app: tauri::AppHandle, version: String) -> Result<(), String> {
    let url = release_url(&version).ok_or("version refusée")?;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())? else {
        return Ok(());
    };
    let (h, mut got, mut last) = (app.clone(), 0u64, 0u64);
    update
        .download_and_install(
            move |n, total| {
                got += n as u64;
                let pct = total.filter(|&t| t > 0).map_or(0, |t| got * 100 / t);
                if pct != last {
                    last = pct;
                    let _ = h.emit("update-progress", pct);
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    app.restart()
}

#[tauri::command]
fn steam_persona() -> Option<String> {
    steamapi::persona()
}

#[tauri::command]
fn open_steam_key_page(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://steamcommunity.com/dev/apikey", None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
async fn art_batch(db: State<'_, Db>) -> Result<(usize, usize), String> {
    const PER_BATCH: usize = 20;
    let keys = igdb_keys(&db);
    let todo: Vec<(i64, String, bool)> = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT g.id, g.name, sum(s.store NOT IN ('Manuel', 'Dossier')) = 0 FROM games g JOIN game_sources s ON s.game_id = g.id
                 WHERE g.art_appid IS NULL GROUP BY g.id HAVING sum(s.store = 'Steam') = 0
                 ORDER BY max(s.installed) DESC, sum(s.playtime) DESC LIMIT ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map([PER_BATCH as i64 + 1], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).map_err(|e| e.to_string())?;
        rows.collect::<Result<_, _>>().map_err(|e| e.to_string())?
    };
    let mut found = 0;
    for (id, name, manual) in todo.iter().take(PER_BATCH) {
        let (n, k) = (name.clone(), keys.clone().filter(|_| *manual));
        let Some((appid, other)) = tauri::async_runtime::spawn_blocking(move || find_meta(&n, k)).await.map_err(|e| e.to_string())? else {
            return Err("magasin Steam injoignable".into());
        };
        found += (appid.is_some() || other.is_some()) as usize;
        save_found(&*db.0.lock().map_err(|e| e.to_string())?, *id, appid, other)?;
    }
    Ok((found, todo.len().saturating_sub(PER_BATCH)))
}

struct ScanResult {
    found: Vec<scan::Found>,
    played: Vec<scan::Played>,
    names: std::collections::HashMap<u32, (String, String)>,
    catalog: Vec<scan::EpicEntry>,
}

fn collect_scan() -> ScanResult {
    let mut found = scan::steam_installed();
    found.extend(scan::epic_installed(&programdata().join(r"Epic\EpicGamesLauncher\Data\Manifests")));
    found.extend(stores::installed());
    let skip: std::collections::HashSet<String> = found.iter().filter_map(|f| f.dir.as_ref()).map(|d| d.trim_end_matches('\\').to_lowercase()).collect();
    found.extend(stores::disk_games(&skip));
    let (played, names) = scan::steam_played();
    ScanResult { found, played, names, catalog: scan::epic_catalog(&programdata()) }
}

fn library_state(conn: &rusqlite::Connection) -> (i64, i64) {
    conn.query_row("SELECT count(*), coalesce(sum(installed), 0) FROM game_sources", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap_or_default()
}

fn apply_scan(conn: &mut rusqlite::Connection, mut s: ScanResult) {
    let manual: Vec<String> = conn
        .prepare("SELECT lower(store_id) FROM game_sources WHERE store = 'Manuel'")
        .and_then(|mut st| st.query_map([], |r| r.get(0))?.collect())
        .unwrap_or_default();
    s.found.retain(|f| f.store != "Dossier" || !f.dir.as_ref().is_some_and(|d| manual.iter().any(|m| m.starts_with(&format!("{}\\", d.to_lowercase())))));
    match scan::sync_installed(conn, &s.found) {
        Ok(added) => println!("Jeux installés détectés : {} ({added} nouveaux)", s.found.len()),
        Err(e) => eprintln!("Détection des jeux installés impossible : {e}"),
    }
    match scan::sync_played(conn, &s.played, &s.names) {
        Ok(added) => println!("Jeux Steam déjà lancés : {} ({added} nouveaux)", s.played.len()),
        Err(e) => eprintln!("Lecture du temps de jeu Steam impossible : {e}"),
    }
    let meta: Vec<_> = s.catalog.iter().map(|e| (e.app.clone(), e.tall.clone(), e.wide.clone(), e.desc.clone())).collect();
    if let Err(e) = db::set_epic_meta(conn, &meta) {
        eprintln!("Images Epic non enregistrées : {e}");
    }
    let epic: Vec<(String, String)> = s.catalog.into_iter().map(|e| (e.app, e.title)).collect();
    match scan::sync_owned(conn, "Epic", &epic) {
        Ok(added) => println!("Jeux Epic possédés : {} ({added} nouveaux)", epic.len()),
        Err(e) => eprintln!("Lecture de la bibliothèque Epic impossible : {e}"),
    }
}

#[tauri::command]
fn set_autostart(on: bool) -> Result<(), String> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};
    let (run, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
        .map_err(|e| e.to_string())?;
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        run.set_value("Manette Launcher", &format!("\"{}\"", exe.display())).map_err(|e| e.to_string())
    } else {
        match run.delete_value("Manette Launcher") {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

#[tauri::command]
async fn rescan(db: State<'_, Db>) -> Result<bool, String> {
    let result = tauri::async_runtime::spawn_blocking(collect_scan).await.map_err(|e| e.to_string())?;
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let before = library_state(&conn);
    apply_scan(&mut conn, result);
    Ok(library_state(&conn) != before)
}

fn init_db(app: &tauri::App) -> Result<rusqlite::Connection, Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?;
    std::fs::create_dir_all(&dir)?;
    let mut conn = db::open(&dir.join("library.db"))?;
    let fresh = db::is_empty(&conn)?;
    let seed = dir.join("seed");
    if db::is_empty(&conn)? && seed.join("game.csv").exists() {
        let csv = std::fs::read_to_string(seed.join("game.csv"))?;
        let js = std::fs::read_to_string(seed.join("data.js")).unwrap_or_else(|_| "{}".into());
        let stats = db::import(&mut conn, &csv, &js)?;
        println!("Import initial : {stats:?}");
    }
    conn.execute("UPDATE game_sources SET size = NULL WHERE dir IS NOT NULL OR (store = 'Steam' AND installed = 0 AND size = 0)", [])?;
    apply_scan(&mut conn, collect_scan());
    if fresh {
        conn.execute_batch("UPDATE games SET added_at = NULL; UPDATE game_sources SET installed_at = NULL;")?;
    }
    Ok(conn)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let conn = init_db(app)?;
            app.manage(Db(Mutex::new(conn)));
            track::start(app.handle().clone(), programdata().join(r"Epic\EpicGamesLauncher\Data\Manifests"));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_games, game_platforms, game_action, open_store, set_favorite, get_meta,
            steam_key_set, steam_key_clear, steam_key_status, steam_sync, open_steam_key_page, art_batch, steam_persona, steam_assets, steam_info_batch, add_game_exe, exe_icon, rename_game, store_matches, set_match, igdb_key_set, igdb_key_clear, igdb_key_status, open_igdb_page, copy_text, pick_image, set_game_extra, remove_game, check_update, install_update, open_release, est_size_batch, translate, rescan, set_autostart, set_hidden, power, sizes_batch, free_games, open_free, xbox_meta_batch
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
