use crate::*;

#[tauri::command(async)]
pub(crate) fn get_games(db: State<Db>) -> Result<serde_json::Value, String> {
    let conn = db.conn();
    let (keys, rows) = db::all_games_compact(&conn).map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "v": 1, "keys": keys, "rows": rows }))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Platform {
    store: String,
    installed: bool,
    can_launch: bool,
    can_install: bool,
}

#[tauri::command(async)]
pub(crate) fn game_platforms(db: State<Db>, game_id: i64) -> Result<Vec<Platform>, String> {
    let sources = db::game_sources(&db.conn(), game_id).map_err(|e| e.to_string())?;
    Ok(sources
        .into_iter()
        .map(|(store, id, installed)| Platform {
            can_launch: launch::action(&store, &id, false).is_ok(),
            can_install: launch::action(&store, &id, true).is_ok(),
            store,
            installed,
        })
        .collect())
}

#[tauri::command(async)]
pub(crate) fn set_hidden(db: State<Db>, game_id: i64, hidden: bool) -> Result<(), String> {
    let conn = db.conn();
    db::set_hidden(&conn, game_id, hidden).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn sizes_batch(db: State<'_, Db>) -> Result<usize, String> {
    let (steam, dirs): (Vec<String>, Vec<(String, String, String)>) = {
        let conn = db.conn();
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
            .map(|data| scan::appinfo_sizes(&data, &wanted, &steam_language()));
        let steam = if sizes.is_some() { steam } else { vec![] };
        let sizes = sizes.unwrap_or_default();
        let steam_sizes: Vec<(String, i64)> = steam
            .into_iter()
            .map(|a| {
                let size = a.parse().ok().and_then(|n: u32| sizes.get(&n).copied()).unwrap_or(0);
                (a, size)
            })
            .collect();
        let dir_sizes: Vec<(String, String, i64)> = dirs
            .into_iter()
            .filter_map(|(store, id, dir)| {
                let dir = if dir.is_empty() {
                    std::path::Path::new(&id).parent().map(|p| p.display().to_string()).unwrap_or_default()
                } else {
                    dir
                };
                let dir = track::folder(&dir).unwrap_or_default();
                let size = if dir.is_empty() { 0 } else { scan::dir_size(std::path::Path::new(&dir)) as i64 };
                (size > 0 || dir.is_empty()).then_some((store, id, size))
            })
            .collect();
        (steam_sizes, dir_sizes)
    })
    .await
    .map_err(|e| e.to_string())?;
    let mut conn = db.conn();
    let n = steam_sizes.len() + dir_sizes.len();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    for (id, size) in steam_sizes {
        let _ = tx.execute(
            "UPDATE game_sources SET size = ?2 WHERE store = 'Steam' AND store_id = ?1 AND installed = 0",
            rusqlite::params![id, size],
        );
    }
    for (store, id, size) in dir_sizes {
        let _ = tx.execute("UPDATE game_sources SET size = ?3 WHERE store = ?1 AND store_id = ?2", rusqlite::params![store, id, size]);
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(n)
}

#[tauri::command(async)]
pub(crate) fn set_favorite(db: State<Db>, game_id: i64, favorite: bool) -> Result<(), String> {
    let conn = db.conn();
    db::set_favorite(&conn, game_id, favorite).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn est_size_batch(db: State<'_, Db>) -> Result<usize, String> {
    let todo = { db::est_size_todo(&db.conn(), 10).map_err(|e| e.to_string())? };
    if todo.is_empty() {
        return Ok(0);
    }
    let ids = todo.clone();
    let sizes: Vec<(String, i64)> = tauri::async_runtime::spawn_blocking(move || {
        ids.into_iter()
            .map_while(|a| {
                meta::fetch(&a, "english").ok().map(|m| {
                    let s = m.and_then(|m| m.storage).unwrap_or(0) as i64;
                    (a, s)
                })
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())?;
    if sizes.is_empty() {
        return Err("magasin Steam injoignable".into());
    }
    let conn = db.conn();
    for (a, s) in &sizes {
        let _ = conn.execute("UPDATE steam_info SET est_size = ?2 WHERE appid = ?1", rusqlite::params![a, s]);
    }
    Ok(sizes.len())
}

#[tauri::command]
pub(crate) async fn add_game_exe(app: tauri::AppHandle, db: State<'_, Db>) -> Result<Option<i64>, String> {
    use tauri_plugin_dialog::DialogExt;
    let Some(file) = app.dialog().file().set_title("Choisir le programme du jeu (.exe)").add_filter("Jeu", &["exe"]).blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    let name = scan::manual_name(&path);
    let mut conn = db.conn();
    let path = path.to_string_lossy();
    scan::add_manual(&mut conn, &path, &name).map_err(|e| e.to_string())?;
    conn.query_row("SELECT game_id FROM game_sources WHERE store = 'Manuel' AND store_id = ?1", [&*path], |r| r.get(0))
        .map(Some)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn set_game_exe(app: tauri::AppHandle, db: State<'_, Db>, game_id: i64) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;
    let Some(file) = app.dialog().file().set_title("Choisir le programme du jeu (.exe)").add_filter("Jeu", &["exe"]).blocking_pick_file()
    else {
        return Ok(false);
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    db.conn()
        .execute(
            "UPDATE game_sources SET store = 'Manuel', store_id = ?1, dir = NULL, size = NULL
             WHERE rowid = (SELECT rowid FROM game_sources WHERE game_id = ?2 AND store IN ('Manuel', 'Dossier') LIMIT 1)",
            rusqlite::params![path.to_string_lossy(), game_id],
        )
        .map(|n| n > 0)
        .map_err(|e| e.to_string())
}

pub(crate) static ICON_LOCK: Mutex<()> = Mutex::new(());

#[tauri::command]
pub(crate) async fn exe_icon(app: tauri::AppHandle, path: String) -> Result<String, String> {
    use std::hash::{Hash, Hasher};
    use std::os::windows::process::CommandExt;
    let p = std::path::Path::new(&path);
    if !(path.as_bytes().get(1) == Some(&b':') && p.is_absolute() && p.extension().is_some_and(|e| e.eq_ignore_ascii_case("exe"))) {
        return Err("chemin refusé".into());
    }
    let mut h = std::collections::hash_map::DefaultHasher::new();
    path.hash(&mut h);
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("icons");
    let file = dir.join(format!("{:x}.b64", h.finish()));
    if let Ok(s) = std::fs::read_to_string(&file) {
        return Ok(s);
    }
    tauri::async_runtime::spawn_blocking(move || {
        let _one = ICON_LOCK.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Ok(s) = std::fs::read_to_string(&file) {
            return Ok(s);
        }
        let out = std::process::Command::new(crate::system_exe(r"WindowsPowerShell\v1.0\powershell.exe"))
            .args(["-NoProfile", "-NonInteractive", "-Command", include_str!("../exe_icon.ps1")])
            .env("ML_EXE", &path)
            .creation_flags(0x0800_0000)
            .output()
            .map_err(|e| e.to_string())?;
        let b64 = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if out.status.success() && !b64.is_empty() {
            let _ = std::fs::create_dir_all(&dir).and_then(|_| std::fs::write(&file, &b64));
        }
        Ok(b64)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub(crate) async fn pick_image(app: tauri::AppHandle) -> Result<tauri::ipc::Response, String> {
    use tauri_plugin_dialog::DialogExt;
    let Some(file) = app
        .dialog()
        .file()
        .set_title("Choisir une image")
        .add_filter("Image", &["png", "jpg", "jpeg", "webp", "bmp", "gif"])
        .blocking_pick_file()
    else {
        return Ok(tauri::ipc::Response::new(Vec::new()));
    };
    let path = file.into_path().map_err(|e| e.to_string())?;
    if std::fs::metadata(&path).map_err(|e| e.to_string())?.len() > 8 << 20 {
        return Err("image trop lourde (8 Mo max)".into());
    }
    std::fs::read(path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn set_game_extra(db: State<Db>, game_id: i64, art: Option<String>, note: Option<String>) -> Result<(), String> {
    let conn = db.conn();
    if let Some(art) = art {
        if !(art.is_empty() || art.starts_with("data:image/")) || art.len() > 12_000_000 {
            return Err("image refusée".into());
        }
        conn.execute("UPDATE games SET custom_art = NULLIF(?1, '') WHERE id = ?2", rusqlite::params![art, game_id])
            .map_err(|e| e.to_string())?;
    }
    if let Some(note) = note {
        conn.execute("UPDATE games SET note = NULLIF(trim(?1), '') WHERE id = ?2", rusqlite::params![note, game_id])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn remove_game(db: State<Db>, game_id: i64) -> Result<(), String> {
    let mut conn = db.conn();
    scan::remove_manual(&mut conn, game_id).map_err(|e| e.to_string())
}

pub(crate) struct ScanResult {
    found: Vec<scan::Found>,
    failed: Vec<&'static str>,
    played: Vec<scan::Played>,
    names: scan::Names,
    catalog: Vec<scan::EpicEntry>,
    owned: Vec<(String, String)>,
    ubisoft: Vec<(String, String)>,
    heroic: Vec<heroic::Owned>,
    gog: Vec<gog::Owned>,
}

pub(crate) fn collect_scan() -> ScanResult {
    let mut failed = vec![];
    // En bac à sable : pas de Steam ni de disques réels, seulement les fixtures.
    let simulated = crate::paths::active();
    let mut found = if simulated {
        vec![]
    } else {
        scan::steam_installed().unwrap_or_else(|| {
            failed.push("Steam");
            vec![]
        })
    };
    found.extend(scan::epic_installed(&epic_data()).unwrap_or_else(|| {
        if !simulated {
            failed.push("Epic");
        }
        vec![]
    }));
    stores::reset_exe_cache();
    found.extend(stores::installed(&mut failed));
    let mut drives = std::collections::HashMap::new();
    found.retain(|f| {
        let p = f.dir.as_deref().unwrap_or(&f.id);
        p.as_bytes().get(1) != Some(&b':')
            || *drives.entry(p[..1].to_ascii_uppercase()).or_insert_with(|| std::path::Path::new(&format!("{}:\\", &p[..1])).exists())
    });
    let skip: std::collections::HashSet<String> =
        found.iter().filter_map(|f| f.dir.as_ref()).map(|d| d.replace('/', "\\").trim_end_matches('\\').to_lowercase()).collect();
    let (disque, complet) = if simulated { (vec![], true) } else { stores::disk_games(&skip) };
    found.extend(disque);
    if !complet {
        // Scan interrompu (budget) : on ne conclura pas que les jeux « Dossier » ont disparu.
        failed.push("Dossier");
    }
    let steam_ids: Vec<u32> = found.iter().filter(|f| f.store == "Steam").filter_map(|f| f.id.parse().ok()).collect();
    let (played, names) = if simulated { (Vec::new(), Default::default()) } else { scan::steam_played(&steam_ids) };
    found.retain(|f| {
        f.store != "Steam"
            || !f
                .id
                .parse()
                .ok()
                .and_then(|a: u32| names.get(&a))
                .is_some_and(|(_, t)| ["tool", "config", "music"].iter().any(|x| t.eq_ignore_ascii_case(x)))
    });
    ScanResult {
        found,
        failed,
        played,
        names,
        catalog: scan::epic_catalog(),
        owned: scan::epic_owned_apps(),
        ubisoft: stores::ubisoft_owned(),
        heroic: heroic::owned(),
        gog: gog::owned(),
    }
}

pub(crate) fn library_state(conn: &rusqlite::Connection) -> [f64; 5] {
    conn.query_row(
        "SELECT count(*), total(installed * rowid), total(needs_update * rowid), total(coalesce(size, 0)), total(coalesce(update_size, 0)) FROM game_sources",
        [],
        |r| Ok([r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?]),
    )
    .unwrap_or_default()
}

pub(crate) fn apply_scan(conn: &mut rusqlite::Connection, mut s: ScanResult) {
    let manual: Vec<String> = conn
        .prepare("SELECT store_id FROM game_sources WHERE store = 'Manuel' UNION SELECT substr(k, 13) FROM settings WHERE substr(k, 1, 12) = 'removed_dir:'")
        .and_then(|mut st| st.query_map([], |r| r.get::<_, String>(0).map(|s| s.to_lowercase()))?.collect())
        .unwrap_or_default();
    s.found.retain(|f| {
        f.store != "Dossier" || !f.dir.as_ref().is_some_and(|d| manual.iter().any(|m| m.starts_with(&format!("{}\\", d.to_lowercase()))))
    });
    match scan::sync_installed(conn, &s.found, &s.failed) {
        Ok(added) => println!("Jeux installés détectés : {} ({added} nouveaux)", s.found.len()),
        Err(e) => eprintln!("Détection des jeux installés impossible : {e}"),
    }
    let paths: Vec<(i64, String)> = conn
        .prepare("SELECT rowid, store_id FROM game_sources WHERE store = 'Manuel'")
        .and_then(|mut st| st.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())
        .unwrap_or_default();
    for (row, path) in paths {
        let _ = conn.execute(
            "UPDATE game_sources SET installed = ?1 WHERE rowid = ?2",
            rusqlite::params![std::path::Path::new(&path).is_file(), row],
        );
    }
    let prune = if s.failed.contains(&"Dossier") {
        println!("Scan des dossiers interrompu : nettoyage des jeux disparus ignoré");
        Ok(0)
    } else {
        scan::prune_missing(conn)
    };
    match prune {
        Ok(n) if n > 0 => println!("Jeux retirés (plus sur le disque) : {n}"),
        Err(e) => eprintln!("Nettoyage des jeux disparus impossible : {e}"),
        Ok(_) => {}
    }
    match scan::sync_played(conn, &s.played, &s.names) {
        Ok(added) => println!("Jeux Steam déjà lancés : {} ({added} nouveaux)", s.played.len()),
        Err(e) => eprintln!("Lecture du temps de jeu Steam impossible : {e}"),
    }
    if let Err(e) = db::set_epic_meta(conn, &s.catalog) {
        eprintln!("Images Epic non enregistrées : {e}");
    }
    let epic: Vec<(String, String)> = s.owned;
    match scan::sync_owned(conn, "Epic", &epic) {
        Ok(added) => println!("Jeux Epic possédés : {} ({added} nouveaux)", epic.len()),
        Err(e) => eprintln!("Lecture de la bibliothèque Epic impossible : {e}"),
    }
    match scan::sync_owned(conn, "Ubisoft Connect", &s.ubisoft) {
        Ok(added) => println!("Jeux Ubisoft possédés : {} ({added} nouveaux)", s.ubisoft.len()),
        Err(e) => eprintln!("Lecture de la bibliothèque Ubisoft impossible : {e}"),
    }
    // Heroic : caches locaux Epic/GOG/Amazon (aucune clé).
    for store in ["Epic", "GOG", "Amazon Games"] {
        let pairs: Vec<(String, String)> = s.heroic.iter().filter(|o| o.store == store).map(|o| (o.id.clone(), o.name.clone())).collect();
        if pairs.is_empty() {
            continue;
        }
        match scan::sync_owned(conn, store, &pairs) {
            Ok(added) => println!("Jeux {store} possédés via Heroic : {} ({added} nouveaux)", pairs.len()),
            Err(e) => eprintln!("Lecture de la bibliothèque Heroic impossible : {e}"),
        }
    }
    heroic::save_covers(conn, &s.heroic);
    // GOG Galaxy : bibliothèque lue dans sa base locale (aucune clé).
    if !s.gog.is_empty() {
        let pairs: Vec<(String, String)> = s.gog.iter().map(|o| (o.id.clone(), o.name.clone())).collect();
        match scan::sync_owned(conn, "GOG", &pairs) {
            Ok(added) => println!("Jeux GOG possédés via Galaxy : {} ({added} nouveaux)", pairs.len()),
            Err(e) => eprintln!("Lecture de la bibliothèque GOG Galaxy impossible : {e}"),
        }
    }
}

#[tauri::command]
pub(crate) async fn rescan(db: State<'_, Db>) -> Result<bool, String> {
    let result = tauri::async_runtime::spawn_blocking(collect_scan).await.map_err(|e| e.to_string())?;
    let mut conn = db.conn();
    let before = library_state(&conn);
    apply_scan(&mut conn, result);
    Ok(library_state(&conn) != before)
}
