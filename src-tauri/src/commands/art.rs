use crate::*;
use std::sync::Mutex;

#[tauri::command]
pub(crate) async fn xbox_meta_batch(db: State<'_, Db>, lang: Option<String>) -> Result<usize, String> {
    let todo: Vec<String> = {
        let conn = db.conn();
        conn.prepare("SELECT store_id FROM game_sources WHERE store = 'Xbox' AND NOT EXISTS (SELECT 1 FROM epic_meta WHERE app = 'xbox:' || store_id)")
            .and_then(|mut st| st.query_map([], |r| r.get::<_, String>(0))?.collect::<rusqlite::Result<Vec<_>>>())
            .map_err(|e| e.to_string())?
            .into_iter()
            .filter(|id| launch::xbox_ok(id))
            .take(40)
            .collect()
    };
    let english = lang.as_deref() == Some("en");
    let mut found = 0;
    for id in todo {
        let family = id.split('!').next().unwrap_or("").to_string();
        let Some(art) =
            tauri::async_runtime::spawn_blocking(move || meta::xbox_catalog(&family, english)).await.map_err(|e| e.to_string())?
        else {
            return Err("Microsoft Store injoignable".into());
        };
        let a = art.unwrap_or_default();
        found += a.tall.is_some() as usize;
        save_meta(&db.conn(), &format!("xbox:{id}"), &a)?;
    }
    Ok(found)
}

#[tauri::command]
pub(crate) async fn rename_game(db: State<'_, Db>, game_id: i64, name: String) -> Result<(i64, bool), String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Err("nom vide".into());
    }
    {
        let mut conn = db.conn();
        if let Some(target) = scan::rename_merge(&mut conn, game_id, &name).map_err(|e| e.to_string())? {
            return Ok((target, true));
        }
    }
    let keys = igdb_keys(&db);
    let grid = sgdb_key(&db);
    let Some((appid, other)) =
        tauri::async_runtime::spawn_blocking(move || find_meta(&name, keys, grid)).await.map_err(|e| e.to_string())?
    else {
        return Ok((game_id, false));
    };
    let found = appid.is_some() || other.is_some();
    save_found(&db.conn(), game_id, appid, other)?;
    Ok((game_id, found))
}

pub(crate) fn save_meta(conn: &rusqlite::Connection, key: &str, a: &meta::XboxArt) -> Result<(), String> {
    conn.execute(
        "INSERT OR REPLACE INTO epic_meta (app, tall, wide, about, genre, rev_pct, rev_count) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        rusqlite::params![key, a.tall, a.wide, a.about, a.genre, a.rev_pct, a.rev_count],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

pub(crate) type MetaMatch = (Option<String>, Option<(String, meta::XboxArt)>);

pub(crate) fn find_meta(name: &str, igdb: Option<(String, String)>, grid: Option<String>) -> Option<MetaMatch> {
    let found = igdb.and_then(|(i, s)| meta::igdb_exact(&i, &s, name));
    if let Some((_, _, Some(appid))) = found {
        return Some((Some(appid), None));
    }
    let appid = meta::search_appid(name);
    match (appid, found) {
        (None, _) => None,
        (Some(Some(a)), _) => Some((Some(a), None)),
        (Some(None), Some((key, art, _))) => Some((None, Some((key, art)))),
        (Some(None), None) => Some((None, grid.and_then(|k| sgdb::art(&k, name)))),
    }
}

pub(crate) fn save_found(
    conn: &rusqlite::Connection,
    game_id: i64,
    appid: Option<String>,
    other: Option<(String, meta::XboxArt)>,
) -> Result<(), String> {
    if let Some((key, art)) = &other {
        save_meta(conn, key, art)?;
    }
    conn.execute(
        "UPDATE games SET art_appid = ?1, pick = ?2 WHERE id = ?3",
        rusqlite::params![appid.unwrap_or_default(), other.map(|o| o.0), game_id],
    )
    .map(|_| ())
    .map_err(|e| e.to_string())
}

pub(crate) fn igdb_keys(db: &Db) -> Option<(String, String)> {
    let conn = db.conn();
    Some((steamapi::get_secret(&conn, "igdb_id")?, steamapi::get_secret(&conn, "igdb_secret")?))
}

#[tauri::command]
pub(crate) async fn igdb_key_set(db: State<'_, Db>, id: String, secret: String) -> Result<(), String> {
    let (id, secret) = (id.trim().to_string(), secret.trim().to_string());
    let (i, s) = (id.clone(), secret.clone());
    if !tauri::async_runtime::spawn_blocking(move || meta::igdb_check(&i, &s)).await.map_err(|e| e.to_string())? {
        return Err("Twitch a refusé cet ID client ou ce secret".into());
    }
    let conn = db.conn();
    steamapi::set_secret(&conn, "igdb_id", &id).and_then(|_| steamapi::set_secret(&conn, "igdb_secret", &secret)).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn igdb_key_clear(db: State<Db>) -> Result<(), String> {
    let conn = db.conn();
    conn.execute("DELETE FROM settings WHERE k IN ('igdb_id', 'igdb_secret')", []).map(|_| ()).map_err(|e| e.to_string())?;
    meta::igdb_forget_token();
    Ok(())
}

#[tauri::command(async)]
pub(crate) fn igdb_key_status(db: State<Db>) -> bool {
    igdb_keys(&db).is_some()
}

#[tauri::command(async)]
pub(crate) fn open_igdb_page(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://dev.twitch.tv/console/apps/create", None::<&str>).map_err(|e| e.to_string())
}

pub(crate) fn sgdb_key(db: &Db) -> Option<String> {
    steamapi::get_secret(&db.conn(), "sgdb_key")
}

#[tauri::command]
pub(crate) async fn sgdb_key_set(db: State<'_, Db>, key: String) -> Result<(), String> {
    let key = key.trim().to_string();
    if !sgdb::valid_key(&key) {
        return Err("Clé SteamGridDB invalide (32 caractères hexadécimaux attendus)".into());
    }
    let k = key.clone();
    if !tauri::async_runtime::spawn_blocking(move || sgdb::check(&k)).await.map_err(|e| e.to_string())? {
        return Err("SteamGridDB a refusé cette clé".into());
    }
    let conn = db.conn();
    steamapi::set_secret(&conn, "sgdb_key", &key).map_err(|e| e.to_string())?;
    conn.execute("UPDATE games SET art_appid = NULL WHERE art_appid = ''", []).map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn sgdb_key_clear(db: State<Db>) -> Result<(), String> {
    db.conn().execute("DELETE FROM settings WHERE k = 'sgdb_key'", []).map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn sgdb_key_status(db: State<Db>) -> bool {
    sgdb_key(&db).is_some()
}

#[tauri::command(async)]
pub(crate) fn open_sgdb_page(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://www.steamgriddb.com/profile/preferences/api", None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn store_matches(db: State<'_, Db>, name: String, lang: Option<String>) -> Result<Vec<(String, String, String)>, String> {
    let name = name.trim().to_string();
    if name.is_empty() {
        return Ok(vec![]);
    }
    if name.chars().count() > 200 {
        return Err("nom de jeu trop long".into());
    }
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
pub(crate) async fn set_match(db: State<'_, Db>, game_id: i64, id: String, lang: Option<String>) -> Result<(), String> {
    let en = lang.as_deref() == Some("en");
    let other = id.starts_with("ms:") || id.starts_with("wiki:") || id.starts_with("igdb:");
    if !other && !id.is_empty() && !launch::valid_steam(&id) {
        return Err("identifiant invalide".into());
    }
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
    let conn = db.conn();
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
pub(crate) async fn art_batch(db: State<'_, Db>) -> Result<(usize, usize), String> {
    const PER_BATCH: usize = 20;
    let keys = igdb_keys(&db);
    let grid = sgdb_key(&db);
    let todo: Vec<(i64, String, bool)> = {
        let conn = db.conn();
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
        let (n, k, g) = (name.clone(), keys.clone().filter(|_| *manual), grid.clone());
        let Some((appid, other)) = tauri::async_runtime::spawn_blocking(move || find_meta(&n, k, g)).await.map_err(|e| e.to_string())?
        else {
            return Err("magasin Steam injoignable".into());
        };
        found += (appid.is_some() || other.is_some()) as usize;
        save_found(&db.conn(), *id, appid, other)?;
    }
    Ok((found, todo.len().saturating_sub(PER_BATCH)))
}

/// Deux trous à combler : les fiches Epic réduites au titre, et les jeux sans aucune information.
const META_PER_BATCH: usize = 6;
const META_RETRY: i64 = 30 * 24 * 3600;
static META_TRIED: Mutex<Vec<(i64, &'static str)>> = Mutex::new(Vec::new());

fn meta_pending(conn: &rusqlite::Connection) -> Vec<(i64, String, &'static str, String)> {
    let tried = match META_TRIED.lock() {
        Ok(t) => t.clone(),
        Err(_) => return vec![],
    };
    let since = crate::scan::now() - META_RETRY;
    let epic: Vec<(i64, String, String)> = conn
        .prepare(
            "SELECT g.id, g.name, s.store_id FROM game_sources s JOIN games g ON g.id = s.game_id
             WHERE s.store = 'Epic'
               AND NOT EXISTS (SELECT 1 FROM epic_meta e WHERE e.app = s.store_id AND length(coalesce(e.about, '')) >= 40)
               AND NOT EXISTS (SELECT 1 FROM meta_tried t WHERE t.game_id = g.id AND t.kind = 'epic' AND t.at > ?1)
             ORDER BY s.installed DESC, s.playtime DESC, g.name LIMIT 200",
        )
        .and_then(|mut st| st.query_map([since], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect())
        .unwrap_or_default();
    let plain: Vec<(i64, String)> = conn
        .prepare(
            "SELECT g.id, g.name FROM games g
             WHERE coalesce(g.pitch, '') = '' AND coalesce(g.note, '') = ''
               AND NOT EXISTS (SELECT 1 FROM epic_meta e WHERE e.app = 'game:' || g.id)
               AND NOT EXISTS (SELECT 1 FROM meta_tried t WHERE t.game_id = g.id AND t.kind = 'game' AND t.at > ?1)
               AND NOT EXISTS (SELECT 1 FROM epic_meta e2 WHERE e2.app IN (SELECT s.store_id FROM game_sources s WHERE s.game_id = g.id AND s.store IN ('Epic', 'Xbox')) AND (coalesce(e2.about, '') != '' OR coalesce(e2.genre, '') != ''))
               AND NOT EXISTS (SELECT 1 FROM steam_info i WHERE i.appid IN (SELECT s.store_id FROM game_sources s WHERE s.game_id = g.id AND s.store = 'Steam') AND (coalesce(i.tags, '') != '' OR coalesce(i.modes, '') != ''))
             ORDER BY g.id LIMIT 200",
        )
        .and_then(|mut st| st.query_map([since], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())
        .unwrap_or_default();
    let mut epic = epic.into_iter().filter(|(id, _, _)| !tried.contains(&(*id, "epic"))).map(|(id, name, app)| (id, name, "epic", app));
    let mut plain = plain.into_iter().filter(|(id, _)| !tried.contains(&(*id, "game"))).map(|(id, name)| (id, name, "game", String::new()));
    // Un jeu de chaque à tour de rôle : les fiches génériques ne sont plus affamées par les Epic.
    let mut out = Vec::with_capacity(META_PER_BATCH);
    while out.len() < META_PER_BATCH {
        let mut added = false;
        if let Some(x) = epic.next() {
            out.push(x);
            added = true;
        }
        if out.len() < META_PER_BATCH
            && let Some(y) = plain.next()
        {
            out.push(y);
            added = true;
        }
        if !added {
            break;
        }
    }
    out
}

/// Complète les fiches manquantes depuis IGDB. Une tentative ratée n'est refaite qu'après un mois.
#[tauri::command]
pub(crate) async fn meta_batch(db: State<'_, Db>) -> Result<usize, String> {
    let Some((id, secret)) = igdb_keys(&db) else { return Ok(0) };
    let todo = meta_pending(&db.conn());
    if todo.is_empty() {
        return Ok(0);
    }
    let attempts = todo.len();
    for (game_id, name, kind, app) in todo {
        if let Ok(mut t) = META_TRIED.lock() {
            t.push((game_id, kind));
        }
        let (i, s, n) = (id.clone(), secret.clone(), name.clone());
        let found = tauri::async_runtime::spawn_blocking(move || meta::igdb_exact(&i, &s, &n)).await.map_err(|e| e.to_string())?;
        {
            let conn = db.conn();
            if let Some((_, art, _)) = found {
                let about = art.about.filter(|a| a.chars().count() >= 40);
                if kind == "epic" {
                    if about.is_some() {
                        let _ = conn.execute("INSERT OR IGNORE INTO epic_meta (app) VALUES (?1)", [&app]);
                    }
                    if let Some(about) = about {
                        let _ = conn.execute(
                            "UPDATE epic_meta SET about = ?2, genre = coalesce(genre, ?3) WHERE app = ?1",
                            rusqlite::params![app, about, art.genre],
                        );
                    }
                } else if about.is_some() || art.tall.is_some() || art.wide.is_some() || art.genre.is_some() {
                    let key = format!("game:{game_id}");
                    conn.execute("INSERT OR REPLACE INTO epic_meta (app, tall, wide, about, genre, rev_pct, rev_count) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                        rusqlite::params![key, art.tall, art.wide, about, art.genre, art.rev_pct, art.rev_count]).ok();
                }
            }
            let _ = conn.execute(
                "INSERT OR REPLACE INTO meta_tried (game_id, kind, at) VALUES (?1, ?2, ?3)",
                rusqlite::params![game_id, kind, crate::scan::now()],
            );
        }
        std::thread::sleep(std::time::Duration::from_millis(120));
    }
    Ok(attempts)
}

/// Jaquette de secours quand l'image officielle est introuvable (SteamGridDB).
#[tauri::command]
pub(crate) async fn art_fallback(db: State<'_, Db>, game_id: i64, kind: String) -> Result<Option<String>, String> {
    let Some(key) = sgdb_key(&db) else { return Ok(None) };
    let Ok(name) = db.conn().query_row("SELECT name FROM games WHERE id = ?1", [game_id], |r| r.get::<_, String>(0)) else {
        return Ok(None);
    };
    let Some((_, art)) = tauri::async_runtime::spawn_blocking(move || sgdb::art(&key, &name)).await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let url = if kind == "header" { art.wide.clone() } else { art.tall.clone() };
    if art.tall.is_some() || art.wide.is_some() {
        let conn = db.conn();
        let key = format!("game:{game_id}");
        let _ = conn.execute("INSERT OR IGNORE INTO epic_meta (app) VALUES (?1)", [&key]);
        let _ = conn.execute(
            "UPDATE epic_meta SET tall = coalesce(tall, ?2), wide = coalesce(wide, ?3) WHERE app = ?1",
            rusqlite::params![key, art.tall, art.wide],
        );
    }
    Ok(url)
}
