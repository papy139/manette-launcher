use crate::*;

#[tauri::command]
pub(crate) async fn xbox_meta_batch(db: State<'_, Db>, lang: Option<String>) -> Result<usize, String> {
    let todo: Vec<String> = {
        let conn = db.conn();
        xbox_todo(&conn).map_err(|e| e.to_string())?.into_iter().filter(|id| launch::xbox_ok(id)).take(40).collect()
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
        // Produit absent du catalogue : rien à enregistrer, le jeu reste à retenter.
        let Some(a) = art else { continue };
        if save_xbox_art(&db.conn(), &id, &a)? {
            found += 1;
        }
    }
    Ok(found)
}

/// Xbox dont la fiche n'a pas encore d'image affichable : même critère que l'affichage
/// (`tall` ou `wide`, cf. `ALL_GAMES_SQL`), pour qu'une fiche vide ne bloque pas le jeu.
fn xbox_todo(conn: &rusqlite::Connection) -> rusqlite::Result<Vec<String>> {
    conn.prepare(
        "SELECT store_id FROM game_sources WHERE store = 'Xbox' AND NOT EXISTS (SELECT 1 FROM epic_meta WHERE app = 'xbox:' || store_id AND (tall IS NOT NULL OR wide IS NOT NULL))",
    )?
    .query_map([], |r| r.get::<_, String>(0))?
    .collect()
}

/// N'enregistre une fiche Xbox que si elle apporte une image affichable ; une fiche
/// sans image (produit absent, réponse inexploitable) n'écrit rien et sera retentée.
fn save_xbox_art(conn: &rusqlite::Connection, store_id: &str, a: &meta::XboxArt) -> Result<bool, String> {
    if a.tall.is_none() && a.wide.is_none() {
        return Ok(false);
    }
    save_meta(conn, &format!("xbox:{store_id}"), a)?;
    Ok(true)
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
    let found = tauri::async_runtime::spawn_blocking(move || find_meta(&name, keys, grid)).await.map_err(|e| e.to_string())?;
    // Steam injoignable : le renommage a réussi, `art_batch` retentera la fiche.
    let Ok((appid, other)) = found else {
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

pub(crate) fn find_meta(name: &str, igdb: Option<(String, String)>, grid: Option<String>) -> Result<MetaMatch, meta::FetchError> {
    let found = igdb.and_then(|(i, s)| meta::igdb_exact(&i, &s, name).ok().flatten());
    if let Some((_, _, Some(appid))) = &found {
        return Ok((Some(appid.clone()), None));
    }
    let steam = meta::search_appid_checked(name);
    choose_meta(found, steam, || grid.and_then(|k| sgdb::art(&k, name)))
}

/// Choisit la fiche à enregistrer. Une panne Steam (`Err`) ne jette pas un résultat
/// IGDB valide ; SGDB n'est consulté que si Steam a répondu « aucune correspondance ».
fn choose_meta(
    found: Option<(String, meta::XboxArt, Option<String>)>,
    steam: Result<Option<String>, meta::FetchError>,
    fallback: impl FnOnce() -> Option<(String, meta::XboxArt)>,
) -> Result<MetaMatch, meta::FetchError> {
    match steam {
        Ok(Some(appid)) => Ok((Some(appid), None)),
        Ok(None) => Ok(match found {
            Some((key, art, _)) => (None, Some((key, art))),
            None => fallback().map_or((None, None), |(key, art)| (None, Some((key, art)))),
        }),
        Err(e) => found.map_or(Err(e), |(key, art, _)| Ok((None, Some((key, art))))),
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
    if let Err(e) = store_igdb_keys(&db, &id, &secret) {
        // Évite un jeton en mémoire sans clés enregistrées (état incohérent pour l'UI).
        meta::igdb_forget_token();
        return Err(e);
    }
    Ok(())
}

/// Enregistre la paire de clés IGDB dans une transaction, puis réarme les jeux dont
/// la recherche d'images était restée sans résultat (`art_appid = ''`) et les fiches
/// marquées comme tentées avant l'ajout de la clé (même principe que `sgdb_key_set`).
fn store_igdb_keys(db: &Db, id: &str, secret: &str) -> Result<(), String> {
    let mut conn = db.conn();
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    steamapi::set_secret(&tx, "igdb_id", id).and_then(|_| steamapi::set_secret(&tx, "igdb_secret", secret)).map_err(|e| e.to_string())?;
    tx.execute("UPDATE games SET art_appid = NULL WHERE art_appid = ''", []).map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM meta_tried WHERE kind IN ('game', 'epic')", []).map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())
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
    let mut failed = 0;
    let mut settled = 0;
    for (id, name, manual) in todo.iter().take(PER_BATCH) {
        let (n, k, g) = (name.clone(), keys.clone().filter(|_| *manual), grid.clone());
        // Un échec individuel (Steam injoignable) ne doit pas abandonner le reste du lot.
        let found_one = match tauri::async_runtime::spawn_blocking(move || find_meta(&n, k, g)).await {
            Ok(Ok(m)) => m,
            _ => {
                failed += 1;
                continue;
            }
        };
        let (appid, other) = found_one;
        found += (appid.is_some() || other.is_some()) as usize;
        save_found(&db.conn(), *id, appid, other)?;
        settled += 1;
    }
    // Tout le lot a échoué : inutile de boucler, l'erreur est signalée à l'appelant.
    if failed > 0 && settled == 0 {
        return Err("magasin Steam injoignable".into());
    }
    Ok((found, todo.len().saturating_sub(PER_BATCH)))
}

/// Deux trous à combler : les fiches Epic réduites au titre, et les jeux sans aucune information.
const META_PER_BATCH: usize = 6;
const META_RETRY: i64 = 30 * 24 * 3600;

fn meta_pending(conn: &rusqlite::Connection) -> Vec<(i64, String, &'static str, String)> {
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
               AND NOT EXISTS (SELECT 1 FROM game_sources s JOIN epic_meta e2
                   ON e2.app = CASE WHEN s.store = 'Xbox' THEN 'xbox:' || s.store_id ELSE s.store_id END
                   WHERE s.game_id = g.id AND s.store IN ('Epic', 'Xbox') AND (coalesce(e2.about, '') != '' OR coalesce(e2.genre, '') != ''))
               AND NOT EXISTS (SELECT 1 FROM steam_info i WHERE i.appid IN (SELECT s.store_id FROM game_sources s WHERE s.game_id = g.id AND s.store = 'Steam') AND (coalesce(i.tags, '') != '' OR coalesce(i.modes, '') != ''))
             ORDER BY g.id LIMIT 200",
        )
        .and_then(|mut st| st.query_map([since], |r| Ok((r.get(0)?, r.get(1)?)))?.collect())
        .unwrap_or_default();
    let mut epic = epic.into_iter().map(|(id, name, app)| (id, name, "epic", app));
    let mut plain = plain.into_iter().map(|(id, name)| (id, name, "game", String::new()));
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

/// Complète les fiches manquantes depuis IGDB. Une absence confirmée n'est refaite
/// qu'après un mois ; une panne (réseau, 429/5xx, timeout) n'est jamais mémorisée.
#[tauri::command]
pub(crate) async fn meta_batch(db: State<'_, Db>) -> Result<usize, String> {
    let Some((id, secret)) = igdb_keys(&db) else { return Ok(0) };
    let todo = meta_pending(&db.conn());
    if todo.is_empty() {
        return Ok(0);
    }
    let attempts = todo.len();
    for (game_id, name, kind, app) in todo {
        let (i, s, n) = (id.clone(), secret.clone(), name.clone());
        let found = tauri::async_runtime::spawn_blocking(move || meta::igdb_exact(&i, &s, &n)).await;
        if let Ok(found) = found {
            apply_meta_result(&db.conn(), game_id, kind, &app, found);
        }
        std::thread::sleep(std::time::Duration::from_millis(120));
    }
    Ok(attempts)
}

/// Applique la réponse d'IGDB pour un jeu : écrit la fiche trouvée et ne pose le
/// marqueur `meta_tried` que si IGDB a réellement répondu (trouvé ou absent confirmé).
/// Une panne ou une écriture impossible laisse le jeu à retenter ; renvoie `true` si
/// la tentative a été mémorisée.
fn apply_meta_result(
    conn: &rusqlite::Connection,
    game_id: i64,
    kind: &str,
    app: &str,
    result: Result<Option<(String, meta::XboxArt, Option<String>)>, meta::FetchError>,
) -> bool {
    let Ok(found) = result else { return false };
    let written = match found {
        Some((_, art, _)) => {
            let about = art.about.filter(|a| a.chars().count() >= 40);
            if kind == "epic" {
                about.as_deref().map_or(Ok(()), |about| {
                    conn.execute("INSERT OR IGNORE INTO epic_meta (app) VALUES (?1)", [app]).and_then(|_| {
                        conn.execute(
                            "UPDATE epic_meta SET about = ?2, genre = coalesce(genre, ?3) WHERE app = ?1",
                            rusqlite::params![app, about, art.genre],
                        )
                        .map(|_| ())
                    })
                })
            } else if about.is_some() || art.tall.is_some() || art.wide.is_some() || art.genre.is_some() {
                let key = format!("game:{game_id}");
                conn.execute(
                    "INSERT OR REPLACE INTO epic_meta (app, tall, wide, about, genre, rev_pct, rev_count) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    rusqlite::params![key, art.tall, art.wide, about, art.genre, art.rev_pct, art.rev_count],
                )
                .map(|_| ())
            } else {
                Ok(())
            }
        }
        None => Ok(()),
    };
    if written.is_err() {
        return false;
    }
    conn.execute(
        "INSERT OR REPLACE INTO meta_tried (game_id, kind, at) VALUES (?1, ?2, ?3)",
        rusqlite::params![game_id, kind, crate::scan::now()],
    )
    .is_ok()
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{meta, scan, steamapi};
    use rusqlite::Connection;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(crate::db::SCHEMA).unwrap();
        c
    }

    fn art(tall: Option<&str>, wide: Option<&str>, about: Option<&str>) -> meta::XboxArt {
        meta::XboxArt { tall: tall.map(String::from), wide: wide.map(String::from), about: about.map(String::from), ..Default::default() }
    }

    fn count(c: &Connection, table: &str) -> i64 {
        c.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0)).unwrap()
    }

    fn pending_ids(c: &Connection) -> Vec<i64> {
        meta_pending(c).iter().map(|t| t.0).collect()
    }

    #[test]
    fn xbox_sans_image_n_est_ni_ecrite_ni_consideree_comme_traitee() {
        let c = mem();
        // Une fiche sans image n'est pas affichable : elle n'est pas enregistrée.
        assert!(!save_xbox_art(&c, "FAM!APP", &art(None, None, Some("Une description"))).unwrap());
        assert!(!save_xbox_art(&c, "FAM!APP", &meta::XboxArt::default()).unwrap());
        assert_eq!(count(&c, "epic_meta"), 0);
        // Seule une image rend la fiche utile (tall ou wide, critère d'affichage).
        assert!(save_xbox_art(&c, "FAM!APP", &art(None, Some("https://img/wide"), None)).unwrap());
        let wide: Option<String> = c.query_row("SELECT wide FROM epic_meta WHERE app = 'xbox:FAM!APP'", [], |r| r.get(0)).unwrap();
        assert_eq!(wide.as_deref(), Some("https://img/wide"));
    }

    #[test]
    fn xbox_todo_suit_le_critere_d_affichage() {
        let c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1,'A','a'),(2,'B','b'),(3,'C','c'),(4,'D','d')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1,'Xbox','F!A',1,0,0),(2,'Xbox','F!B',1,0,0),(3,'Xbox','F!C',1,0,0),(4,'Xbox','F!D',1,0,0)",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO epic_meta (app, tall, wide) VALUES
                ('xbox:F!A', NULL, NULL), ('xbox:F!B', 'https://t', NULL), ('xbox:F!C', NULL, 'https://w')",
            [],
        )
        .unwrap();
        let mut todo = xbox_todo(&c).unwrap();
        todo.sort();
        // A (ligne vide) et D (aucune ligne) restent à traiter ; B et C ont une image.
        assert_eq!(todo, vec!["F!A".to_string(), "F!D".to_string()]);
    }

    #[test]
    fn meta_pending_connait_les_fiches_epic_et_xbox() {
        let c = mem();
        c.execute_batch(
            "INSERT INTO games (id, name, norm) VALUES
                (1, 'EpicGame', 'epicgame'), (2, 'XboxGame', 'xboxgame'), (3, 'Nu', 'nu');
             INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1, 'Epic', 'epicapp', 1, 0, 0), (2, 'Xbox', 'FAM!APP', 1, 0, 0), (3, 'Manuel', 'C:\\x\\nu.exe', 1, 0, 0);
             INSERT INTO epic_meta (app, about, genre) VALUES
                ('epicapp', 'Une fiche Epic assez longue pour dépasser quarante caractères sans peine.', NULL),
                ('xbox:FAM!APP', NULL, 'Tir');",
        )
        .unwrap();
        // Les jeux Epic et Xbox déjà enrichis ne sont plus candidats ; seul le jeu nu l'est.
        assert_eq!(pending_ids(&c), vec![3]);
    }

    #[test]
    fn meta_pending_respecte_le_delai_d_un_mois() {
        let c = mem();
        c.execute_batch(
            "INSERT INTO games (id, name, norm) VALUES (1, 'Recent', 'recent'), (2, 'Ancien', 'ancien');
             INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1, 'Manuel', 'C:\\x\\a.exe', 1, 0, 0), (2, 'Manuel', 'C:\\x\\b.exe', 1, 0, 0);",
        )
        .unwrap();
        let now = scan::now();
        c.execute(
            "INSERT INTO meta_tried (game_id, kind, at) VALUES (1, 'game', ?1), (2, 'game', ?2)",
            rusqlite::params![now, now - META_RETRY - 1],
        )
        .unwrap();
        assert_eq!(pending_ids(&c), vec![2]);
    }

    #[test]
    fn une_panne_igdb_n_est_jamais_marquee_comme_un_echec() {
        let c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Jeu', 'jeu')", []).unwrap();
        // 429, timeout, réseau : rien n'est écrit, la fiche sera retentée.
        assert!(!apply_meta_result(&c, 1, "game", "", Err(meta::FetchError::Status(429))));
        assert!(!apply_meta_result(&c, 1, "game", "", Err(meta::FetchError::Transport)));
        assert_eq!((count(&c, "epic_meta"), count(&c, "meta_tried")), (0, 0));
        // Réponse IGDB vide : absence confirmée, marqueur posé pour un mois.
        assert!(apply_meta_result(&c, 1, "game", "", Ok(None)));
        assert_eq!((count(&c, "epic_meta"), count(&c, "meta_tried")), (0, 1));
    }

    #[test]
    fn fiche_generique_et_fiche_epic_suivent_la_reponse_igdb() {
        let long = "Une description assez longue pour dépasser quarante caractères sans peine.";
        let c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Jeu', 'jeu')", []).unwrap();
        let found = Some(("igdb:1".to_string(), art(Some("https://t"), None, Some(long)), None));
        assert!(apply_meta_result(&c, 1, "game", "", Ok(found)));
        let (tall, about): (Option<String>, Option<String>) =
            c.query_row("SELECT tall, about FROM epic_meta WHERE app = 'game:1'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!((tall.as_deref(), about.as_deref()), (Some("https://t"), Some(long)));
        assert_eq!(count(&c, "meta_tried"), 1);

        let c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'EpicGame', 'epicgame')", []).unwrap();
        let found = Some(("igdb:7".to_string(), art(Some("https://t"), None, Some(long)), None));
        assert!(apply_meta_result(&c, 1, "epic", "epicapp", Ok(found)));
        let about: String = c.query_row("SELECT about FROM epic_meta WHERE app = 'epicapp'", [], |r| r.get(0)).unwrap();
        assert_eq!(about, long);
        // Description trop courte : pas de fiche, mais la tentative est bien marquée.
        let c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'EpicGame', 'epicgame')", []).unwrap();
        let short = Some(("igdb:7".to_string(), art(None, None, Some("court")), None));
        assert!(apply_meta_result(&c, 1, "epic", "epicapp", Ok(short)));
        assert_eq!((count(&c, "epic_meta"), count(&c, "meta_tried")), (0, 1));
    }

    #[test]
    fn une_panne_steam_ne_perd_pas_la_fiche_igdb() {
        let igdb = Some(("igdb:42".to_string(), art(Some("https://t"), None, Some("desc")), None));
        let expected = (None, Some(("igdb:42".to_string(), art(Some("https://t"), None, Some("desc")))));
        let kept = choose_meta(igdb.clone(), Err(meta::FetchError::Status(503)), || panic!("SGDB ne doit pas être consulté")).unwrap();
        assert_eq!(kept, expected);
        // Sans fiche IGDB, une panne Steam reste une panne : le jeu n'est pas marqué comme traité.
        assert!(choose_meta(None, Err(meta::FetchError::Transport), || None).is_err());
    }

    #[test]
    fn correspondance_steam_prioritaire_puis_igdb_puis_sgdb() {
        let igdb = Some(("igdb:42".to_string(), art(Some("https://t"), None, None), None));
        assert_eq!(choose_meta(igdb.clone(), Ok(Some("620".into())), || None).unwrap(), (Some("620".into()), None));
        let kept = choose_meta(igdb, Ok(None), || panic!("SGDB ne doit pas être consulté si IGDB a trouvé")).unwrap();
        assert_eq!((kept.0, kept.1.as_ref().map(|(k, _)| k.as_str())), (None, Some("igdb:42")));
        let sgdb = choose_meta(None, Ok(None), || Some(("sgdb:9".into(), art(None, Some("https://w"), None)))).unwrap();
        assert_eq!((sgdb.0, sgdb.1.as_ref().map(|(k, _)| k.as_str())), (None, Some("sgdb:9")));
        // Steam a répondu « aucune correspondance » et rien d'autre : absence confirmée, pas une erreur.
        assert_eq!(choose_meta(None, Ok(None), || None).unwrap(), (None, None));
    }

    #[test]
    fn ajouter_la_cle_igdb_rearme_les_fiches_et_les_essais() {
        let c = mem();
        c.execute("INSERT INTO games (id, name, norm, art_appid) VALUES (1, 'A', 'a', ''), (2, 'B', 'b', '620'), (3, 'C', 'c', NULL)", [])
            .unwrap();
        c.execute("INSERT INTO epic_meta (app, about) VALUES ('game:1', 'fiche existante')", []).unwrap();
        c.execute("INSERT INTO meta_tried (game_id, kind, at) VALUES (1, 'game', 1), (1, 'epic', 1), (1, 'autre', 1), (2, 'game', 1)", [])
            .unwrap();
        let db = Db(std::sync::Mutex::new(c));
        store_igdb_keys(&db, "client", "secret").unwrap();
        let conn = db.conn();
        // Les deux secrets sont persistés ensemble.
        assert_eq!(steamapi::get_secret(&conn, "igdb_id").as_deref(), Some("client"));
        assert_eq!(steamapi::get_secret(&conn, "igdb_secret").as_deref(), Some("secret"));
        let appids: Vec<(i64, Option<String>)> = conn
            .prepare("SELECT id, art_appid FROM games ORDER BY id")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert_eq!(appids, vec![(1, None), (2, Some("620".into())), (3, None)]);
        // Seuls les marqueurs game/epic sont purgés ; les fiches déjà trouvées restent.
        let tried: Vec<(i64, String)> = conn
            .prepare("SELECT game_id, kind FROM meta_tried ORDER BY game_id, kind")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert_eq!(tried, vec![(1, "autre".to_string())]);
        assert_eq!(count(&conn, "epic_meta"), 1);
    }
}
