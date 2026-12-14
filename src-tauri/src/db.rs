use rusqlite::{Connection, params};
use serde::Serialize;
use std::collections::HashMap;
use unicode_normalization::UnicodeNormalization;

pub(crate) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS games (
    id       INTEGER PRIMARY KEY,
    name     TEXT NOT NULL,
    norm     TEXT NOT NULL,
    tags     TEXT NOT NULL DEFAULT '',
    finished INTEGER NOT NULL DEFAULT 0,
    favorite INTEGER NOT NULL DEFAULT 0,
    pad      INTEGER CHECK (pad BETWEEN 0 AND 3),
    genre    TEXT,
    modes    TEXT CHECK (modes NOT GLOB '*[^SLOPV]*'),
    duration TEXT CHECK (duration IN ('C','M','L','I')),
    pitch    TEXT,
    art_appid TEXT,
    hidden   INTEGER NOT NULL DEFAULT 0,
    added_at INTEGER,
    custom_art TEXT,
    note     TEXT,
    pick     TEXT
);
CREATE INDEX IF NOT EXISTS games_norm ON games(norm);

CREATE TABLE IF NOT EXISTS game_sources (
    game_id   INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    store     TEXT NOT NULL,
    store_id  TEXT NOT NULL,
    installed INTEGER NOT NULL,
    playtime  INTEGER NOT NULL,
    sessions  INTEGER NOT NULL,
    last_played INTEGER,
    installed_at INTEGER,
    size      INTEGER,
    needs_update INTEGER NOT NULL DEFAULT 0,
    update_size INTEGER,
    dir       TEXT,
    PRIMARY KEY (store, store_id)
);

CREATE TABLE IF NOT EXISTS settings (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS epic_meta (
    app  TEXT PRIMARY KEY,
    tall TEXT,
    wide TEXT,
    about TEXT,
    genre TEXT,
    rev_pct INTEGER,
    rev_count INTEGER
);

CREATE TABLE IF NOT EXISTS steam_info (
    appid      TEXT PRIMARY KEY,
    tags       TEXT NOT NULL,
    controller INTEGER,
    rev_pct    INTEGER,
    rev_count  INTEGER,
    rev_score  INTEGER,
    descriptors TEXT,
    modes      TEXT,
    est_size   INTEGER
);

CREATE TABLE IF NOT EXISTS translations (
    lang TEXT NOT NULL,
    src  TEXT NOT NULL,
    out  TEXT NOT NULL,
    PRIMARY KEY (lang, src)
);
CREATE TABLE IF NOT EXISTS steam_meta (
    appid      TEXT PRIMARY KEY,
    json       TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta_tried (
    game_id INTEGER NOT NULL,
    kind    TEXT NOT NULL,
    at      INTEGER NOT NULL,
    PRIMARY KEY (game_id, kind)
);
CREATE TABLE IF NOT EXISTS play_sessions (
    id         INTEGER PRIMARY KEY,
    game_id    INTEGER NOT NULL,
    store      TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    seconds    INTEGER
);
CREATE INDEX IF NOT EXISTS gs_game ON game_sources(game_id);
CREATE INDEX IF NOT EXISTS ps_start ON play_sessions(started_at);

CREATE TABLE IF NOT EXISTS ach_game (
    appid     TEXT PRIMARY KEY,
    total     INTEGER NOT NULL DEFAULT 0,
    unlocked  INTEGER NOT NULL DEFAULT 0,
    synced_at INTEGER NOT NULL DEFAULT 0,
    ok        INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ach_item (
    appid  TEXT NOT NULL,
    api    TEXT NOT NULL,
    name   TEXT NOT NULL DEFAULT '',
    descr  TEXT NOT NULL DEFAULT '',
    icon   TEXT NOT NULL DEFAULT '',
    gray   TEXT NOT NULL DEFAULT '',
    hidden INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (appid, api)
);
CREATE TABLE IF NOT EXISTS ach_unlocked (
    appid TEXT NOT NULL,
    api   TEXT NOT NULL,
    at    INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (appid, api)
);
";

pub fn normalize(name: &str) -> String {
    let mut out = String::new();
    let mut latin = true;
    for c in name.chars().filter(|c| !matches!(c, '™' | '℠' | '©' | '®')).nfkd() {
        if c.is_alphanumeric() {
            latin = (c as u32) < 0x250;
            out.extend(c.to_lowercase());
        } else if !latin && unicode_normalization::char::is_combining_mark(c) {
            out.push(c);
        }
    }
    out
}

pub fn open(path: &std::path::Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")?;
    conn.execute_batch(SCHEMA)?;
    conn.execute_batch("DELETE FROM steam_meta WHERE appid NOT LIKE '%:3' OR fetched_at < unixepoch() - 604800;")?;
    let version = conn.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?;
    if version < 1 {
        for (table, col, decl) in [
            ("game_sources", "last_played", "INTEGER"),
            ("games", "art_appid", "TEXT"),
            ("games", "favorite", "INTEGER NOT NULL DEFAULT 0"),
            ("games", "hidden", "INTEGER NOT NULL DEFAULT 0"),
            ("games", "added_at", "INTEGER"),
            ("games", "custom_art", "TEXT"),
            ("games", "note", "TEXT"),
            ("games", "pick", "TEXT"),
            ("game_sources", "installed_at", "INTEGER"),
            ("game_sources", "size", "INTEGER"),
            ("game_sources", "needs_update", "INTEGER NOT NULL DEFAULT 0"),
            ("game_sources", "dir", "TEXT"),
            ("game_sources", "update_size", "INTEGER"),
            ("steam_info", "rev_pct", "INTEGER"),
            ("steam_info", "rev_count", "INTEGER"),
            ("steam_info", "rev_score", "INTEGER"),
            ("steam_info", "descriptors", "TEXT"),
            ("steam_info", "modes", "TEXT"),
            ("steam_info", "est_size", "INTEGER"),
            ("epic_meta", "genre", "TEXT"),
            ("epic_meta", "rev_pct", "INTEGER"),
            ("epic_meta", "rev_count", "INTEGER"),
        ] {
            let has: bool =
                conn.query_row(&format!("SELECT count(*) FROM pragma_table_info('{table}') WHERE name = ?1"), [col], |r| r.get(0))?;
            if !has {
                conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {col} {decl}"))?;
                if col == "rev_score" || col == "descriptors" || col == "modes" {
                    conn.execute_batch("DELETE FROM steam_info")?;
                }
                if table == "epic_meta" {
                    conn.execute_batch("DELETE FROM epic_meta WHERE app LIKE 'xbox:%'")?;
                }
                if col == "modes" {
                    conn.execute_batch("UPDATE games SET art_appid = NULL WHERE art_appid = ''")?;
                }
            }
        }
    }
    if version < 2 {
        let tx = conn.unchecked_transaction()?;
        let rows: Vec<(i64, String)> =
            tx.prepare("SELECT id, name FROM games")?.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.collect::<rusqlite::Result<_>>()?;
        let mut up = tx.prepare("UPDATE games SET norm = ?2 WHERE id = ?1")?;
        for (id, name) in rows {
            up.execute(params![id, normalize(&name)])?;
        }
        drop(up);
        tx.execute_batch("PRAGMA user_version = 2")?;
        tx.commit()?;
    }
    if version < 4 {
        conn.execute_batch("DELETE FROM steam_info; PRAGMA user_version = 4;")?;
    }
    Ok(conn)
}

pub fn is_empty(conn: &Connection) -> rusqlite::Result<bool> {
    conn.query_row("SELECT NOT EXISTS (SELECT 1 FROM games)", [], |r| r.get(0))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRow {
    id: i64,
    name: String,
    norm: String,
    tags: String,
    pad: Option<u8>,
    genre: Option<String>,
    modes: Option<String>,
    duration: Option<String>,
    pitch: Option<String>,
    stores: String,
    installed: bool,
    playtime: i64,
    steam_app_id: Option<String>,
    epic_app_name: Option<String>,
    last_played: Option<i64>,
    favorite: bool,
    epic_tall: Option<String>,
    epic_wide: Option<String>,
    epic_desc: Option<String>,
    steam_tags: String,
    controller: Option<u8>,
    hidden: bool,
    recent: Option<i64>,
    size: Option<i64>,
    needs_update: bool,
    rev_pct: Option<i64>,
    rev_count: Option<i64>,
    rev_score: Option<i64>,
    descriptors: String,
    update_size: Option<i64>,
    steam_modes: String,
    store_genre: Option<String>,
    exe: Option<String>,
    custom_art: Option<String>,
    note: Option<String>,
    pick: Option<String>,
    est_size: Option<i64>,
}

pub fn est_size_todo(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT si.appid FROM steam_info si JOIN games g ON g.art_appid = si.appid JOIN game_sources s ON s.game_id = g.id
         WHERE si.est_size IS NULL GROUP BY si.appid
         HAVING sum(s.store = 'Steam') = 0 AND max(s.installed) = 0 AND max(coalesce(s.size, 0)) = 0 LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], |r| r.get(0))?;
    rows.collect()
}

pub fn steam_info_todo(conn: &Connection, limit: i64) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT a FROM (
           SELECT coalesce(max(CASE WHEN s.store = 'Steam' THEN s.store_id END), NULLIF(g.art_appid, '')) AS a,
                  max(s.installed) AS i, max(coalesce(s.last_played, 0), coalesce(g.added_at, 0)) AS p
           FROM games g JOIN game_sources s ON s.game_id = g.id GROUP BY g.id
         ) WHERE a GLOB '[0-9]*' AND a NOT GLOB '*[^0-9]*' AND length(a) <= 10 AND a NOT IN (SELECT appid FROM steam_info)
         GROUP BY a ORDER BY max(i) DESC, max(p) DESC LIMIT ?1",
    )?;
    let rows = stmt.query_map([limit], |r| r.get(0))?;
    rows.collect()
}

pub fn set_steam_info(conn: &mut Connection, appids: &[String], info: &HashMap<String, crate::meta::SteamInfo>) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    for a in appids {
        let i = info.get(a);
        tx.execute(
            "INSERT OR REPLACE INTO steam_info (appid, tags, controller, rev_pct, rev_count, rev_score, descriptors, modes) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![a, i.map_or("", |i| i.tags.as_str()), i.map(|i| i.controller), i.and_then(|i| i.rev_pct), i.and_then(|i| i.rev_count), i.and_then(|i| i.rev_score), i.map_or("", |i| i.descriptors.as_str()), i.map_or("", |i| i.modes.as_str())],
        )?;
    }
    tx.commit()
}

pub fn set_hidden(conn: &Connection, game_id: i64, hidden: bool) -> rusqlite::Result<()> {
    conn.execute("UPDATE games SET hidden = ?2 WHERE id = ?1", params![game_id, hidden])?;
    Ok(())
}

pub fn set_epic_meta(conn: &mut Connection, rows: &[crate::scan::EpicEntry]) -> rusqlite::Result<()> {
    if rows.is_empty() {
        return Ok(());
    }
    let tx = conn.transaction()?;
    for e in rows {
        // On garde la meilleure description : celle du catalogue Epic est souvent réduite au titre.
        tx.execute(
            "INSERT INTO epic_meta (app, tall, wide, about) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(app) DO UPDATE SET
               tall = coalesce(excluded.tall, epic_meta.tall),
               wide = coalesce(excluded.wide, epic_meta.wide),
               about = CASE WHEN length(coalesce(excluded.about, '')) >= length(coalesce(epic_meta.about, '')) THEN excluded.about ELSE epic_meta.about END",
            params![e.app, e.tall, e.wide, e.desc],
        )?;
    }
    // Purge des fiches qui ne viennent plus du catalogue (jeux retirés), sans toucher aux fiches
    // d'autres sources (préfixes `ART_PREFIX_KEPT`, qui sont lues par `ALL_GAMES_SQL`).
    let kept = ART_PREFIX_KEPT.iter().map(|p| format!("app NOT LIKE '{p}:%'")).collect::<Vec<_>>().join(" AND ");
    let marks = vec!["?"; rows.len()].join(", ");
    let sql = format!("DELETE FROM epic_meta WHERE {kept} AND app NOT IN ({marks})");
    tx.execute(&sql, rusqlite::params_from_iter(rows.iter().map(|e| e.app.as_str())))?;
    tx.commit()
}

/// Préfixes de `epic_meta.app` qui ne viennent pas du catalogue Epic : leurs fiches ne sont
/// jamais purgées par `set_epic_meta`. Toute nouvelle source d'image doit être ajoutée ici
/// **et** dans la liste de `ALL_GAMES_SQL` (test `purge_epic_meta_epargne_les_autres_sources`).
const ART_PREFIX_KEPT: [&str; 8] = ["xbox", "ms", "wiki", "igdb", "game", "itch", "gog", "amazon"];

pub fn game_sources(conn: &Connection, game_id: i64) -> rusqlite::Result<Vec<(String, String, bool)>> {
    let mut stmt = conn.prepare("SELECT store, store_id, installed FROM game_sources WHERE game_id = ?1")?;
    let rows = stmt.query_map([game_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    rows.collect()
}

pub fn set_favorite(conn: &Connection, game_id: i64, favorite: bool) -> rusqlite::Result<()> {
    conn.execute("UPDATE games SET favorite = ?1 WHERE id = ?2", params![favorite, game_id])?;
    Ok(())
}

const ALL_GAMES_SQL: &str = "SELECT x.*, em.tall, em.wide, em.about, coalesce(si.tags, ''), si.controller, coalesce(si.rev_pct, em.rev_pct), coalesce(si.rev_count, em.rev_count), si.rev_score, coalesce(si.descriptors, ''), x.upd, coalesce(si.modes, ''), em.genre,
           (SELECT t.store_id FROM game_sources t WHERE t.game_id = x.id AND t.store IN ('Manuel', 'Dossier') LIMIT 1),
           (SELECT custom_art FROM games WHERE id = x.id), (SELECT note FROM games WHERE id = x.id), (SELECT pick FROM games WHERE id = x.id), nullif(si.est_size, 0) FROM (
           SELECT g.id, g.name, g.norm, g.tags, g.pad, g.genre, g.modes, g.duration, g.pitch,
                  group_concat(s.store), max(s.installed), sum(s.playtime),
                  coalesce(max(CASE WHEN s.store = 'Steam' THEN s.store_id END), NULLIF(g.art_appid, '')) AS steam,
                  max(CASE WHEN s.store = 'Epic' THEN s.store_id END) AS epic, max(s.last_played), g.favorite,
                  g.hidden, max(coalesce(g.added_at, 0), coalesce(max(s.installed_at), 0)),
                  coalesce(max(CASE WHEN s.installed = 1 THEN s.size END), max(NULLIF(s.size, 0))),
                  max(s.installed = 1 AND s.needs_update = 1), max(CASE WHEN s.installed = 1 AND s.needs_update = 1 THEN s.update_size END) AS upd
           FROM games g JOIN game_sources s ON s.game_id = g.id
           GROUP BY g.id
         ) x LEFT JOIN epic_meta em ON em.app = coalesce(
             (SELECT app FROM epic_meta WHERE app = x.epic AND (tall IS NOT NULL OR wide IS NOT NULL)),
             (SELECT e.app FROM game_sources t JOIN epic_meta e ON e.app = 'xbox:' || t.store_id WHERE t.game_id = x.id AND t.store = 'Xbox' AND (e.tall IS NOT NULL OR e.wide IS NOT NULL) LIMIT 1),
             (SELECT pick FROM games WHERE id = x.id), x.epic, (SELECT 'itch:' || t.store_id FROM game_sources t WHERE t.game_id = x.id AND t.store = 'itch.io' LIMIT 1),
             (SELECT 'gog:' || t.store_id FROM game_sources t WHERE t.game_id = x.id AND t.store = 'GOG' LIMIT 1),
             (SELECT 'amazon:' || t.store_id FROM game_sources t WHERE t.game_id = x.id AND t.store = 'Amazon Games' LIMIT 1),
             (SELECT 'game:' || x.id),
             (SELECT 'xbox:' || t.store_id FROM game_sources t WHERE t.game_id = x.id AND t.store = 'Xbox' LIMIT 1))
         LEFT JOIN steam_info si ON si.appid = x.steam";

// Lecture complète (référence pour les tests) ; la commande get_games utilise le format compact.
#[allow(dead_code)]
pub fn all_games(conn: &Connection) -> rusqlite::Result<Vec<GameRow>> {
    let mut stmt = conn.prepare(ALL_GAMES_SQL)?;
    let rows = stmt.query_map([], |r| {
        Ok(GameRow {
            id: r.get(0)?,
            name: r.get(1)?,
            norm: r.get(2)?,
            tags: r.get(3)?,
            pad: r.get(4)?,
            genre: r.get(5)?,
            modes: r.get(6)?,
            duration: r.get(7)?,
            pitch: r.get(8)?,
            stores: r.get(9)?,
            installed: r.get(10)?,
            playtime: r.get(11)?,
            steam_app_id: r.get(12)?,
            epic_app_name: r.get(13)?,
            last_played: r.get(14)?,
            favorite: r.get(15)?,
            hidden: r.get(16)?,
            recent: r.get::<_, i64>(17).ok().filter(|&t| t > 0),
            size: r.get(18)?,
            needs_update: r.get(19)?,
            epic_tall: r.get(21)?,
            epic_wide: r.get(22)?,
            epic_desc: r.get(23)?,
            steam_tags: r.get(24)?,
            controller: r.get(25)?,
            rev_pct: r.get(26)?,
            rev_count: r.get(27)?,
            rev_score: r
                .get::<_, Option<i64>>(28)?
                .or_else(|| crate::meta::review_score(r.get::<_, Option<i64>>(26).ok()??, r.get::<_, Option<i64>>(27).ok()??)),
            descriptors: r.get(29)?,
            update_size: r.get(30)?,
            steam_modes: r.get(31)?,
            store_genre: r.get(32)?,
            exe: r.get(33)?,
            custom_art: r.get(34)?,
            note: r.get(35)?,
            pick: r.get(36)?,
            est_size: r.get(37)?,
        })
    })?;
    let games: Vec<GameRow> = rows.collect::<rusqlite::Result<_>>()?;
    let norms: std::collections::HashSet<&str> = games.iter().map(|g| g.norm.as_str()).collect();
    let keep: Vec<bool> = games.iter().map(|g| g.installed || !trial_of(&g.norm).is_some_and(|b| norms.contains(b))).collect();
    Ok(games.into_iter().zip(keep).filter_map(|(g, k)| k.then_some(g)).collect())
}

/// Charge la bibliothèque en format compact : une liste de clés et des lignes positionnelles.
/// Cela retire les noms de champs du JSON (la moitié du poids sur 19 700 jeux).
/// Clés de la charge utile compacte, dans l'ordre de `all_games_compact` (mêmes noms que `GameRow`).
const GAME_KEYS: [&str; 37] = [
    "id",
    "name",
    "norm",
    "tags",
    "pad",
    "genre",
    "modes",
    "duration",
    "pitch",
    "stores",
    "installed",
    "playtime",
    "steamAppId",
    "epicAppName",
    "lastPlayed",
    "favorite",
    "epicTall",
    "epicWide",
    "epicDesc",
    "steamTags",
    "controller",
    "hidden",
    "recent",
    "size",
    "needsUpdate",
    "revPct",
    "revCount",
    "revScore",
    "descriptors",
    "updateSize",
    "steamModes",
    "storeGenre",
    "exe",
    "customArt",
    "note",
    "pick",
    "estSize",
];

fn cell(r: &rusqlite::Row<'_>, i: usize) -> serde_json::Value {
    use rusqlite::types::ValueRef;
    match r.get_ref(i) {
        Ok(ValueRef::Null) | Err(_) => serde_json::Value::Null,
        Ok(ValueRef::Integer(n)) => serde_json::Value::from(n),
        Ok(ValueRef::Real(f)) => serde_json::Value::from(f),
        Ok(ValueRef::Text(t)) => serde_json::Value::from(String::from_utf8_lossy(t).into_owned()),
        Ok(ValueRef::Blob(_)) => serde_json::Value::Null,
    }
}

fn cell_bool(r: &rusqlite::Row<'_>, i: usize) -> serde_json::Value {
    serde_json::Value::from(r.get::<_, bool>(i).unwrap_or(false))
}

fn cell_opt_num(v: Option<i64>) -> serde_json::Value {
    v.map_or(serde_json::Value::Null, serde_json::Value::from)
}

/// Charge la bibliothèque en format compact : une liste de clés et des lignes positionnelles.
/// On lit directement les colonnes (sans repasser par `GameRow`) pour éviter une double sérialisation.
pub fn all_games_compact(conn: &Connection) -> rusqlite::Result<(Vec<&'static str>, Vec<Vec<serde_json::Value>>)> {
    let mut stmt = conn.prepare(ALL_GAMES_SQL)?;
    let rows = stmt.query_map([], |r| {
        let rev_pct: Option<i64> = r.get(26).ok();
        let rev_count: Option<i64> = r.get(27).ok();
        let rev_score = r.get::<_, Option<i64>>(28).ok().flatten().or_else(|| match (rev_pct, rev_count) {
            (Some(p), Some(c)) => crate::meta::review_score(p, c),
            _ => None,
        });
        Ok(vec![
            cell(r, 0),
            cell(r, 1),
            cell(r, 2),
            cell(r, 3),
            cell(r, 4),
            cell(r, 5),
            cell(r, 6),
            cell(r, 7),
            cell(r, 8),
            cell(r, 9),
            cell_bool(r, 10),
            cell(r, 11),
            cell(r, 12),
            cell(r, 13),
            cell(r, 14),
            cell_bool(r, 15),
            cell(r, 21),
            cell(r, 22),
            cell(r, 23),
            cell(r, 24),
            cell(r, 25),
            cell_bool(r, 16),
            cell_opt_num(r.get::<_, Option<i64>>(17).ok().flatten().filter(|&t| t > 0)),
            cell(r, 18),
            cell_bool(r, 19),
            cell_opt_num(rev_pct),
            cell_opt_num(rev_count),
            cell_opt_num(rev_score),
            cell(r, 29),
            cell(r, 30),
            cell(r, 31),
            cell(r, 32),
            cell(r, 33),
            cell(r, 34),
            cell(r, 35),
            cell(r, 36),
            cell(r, 37),
        ])
    })?;
    let mut out: Vec<Vec<serde_json::Value>> = Vec::new();
    for row in rows {
        out.push(row?);
    }
    // Même filtre que `all_games` : un essai/démo non installé s'efface quand le jeu de base est là.
    let norms: std::collections::HashSet<String> = out.iter().filter_map(|r| r[2].as_str().map(str::to_string)).collect();
    out.retain(|r| {
        let installed = r[10].as_bool().unwrap_or(false);
        installed || !trial_of(r[2].as_str().unwrap_or_default()).is_some_and(|b| norms.contains(b))
    });
    Ok((GAME_KEYS.to_vec(), out))
}

fn trial_of(norm: &str) -> Option<&str> {
    ["freetrial", "trial", "demo"].iter().find_map(|s| norm.strip_suffix(s)).filter(|b| b.len() >= 3)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn charge_utile_compacte_aligne_cles_et_lignes() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("INSERT INTO games (id, name, norm, tags, genre) VALUES (1, 'Half-Life', 'halflife', 'Action', 'Action')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES (1, 'Steam', '70', 1, 3600, 2)",
            [],
        )
        .unwrap();
        let (keys, rows) = all_games_compact(&c).unwrap();
        assert_eq!(keys.len(), GAME_KEYS.len());
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].len(), keys.len());
        let get = |k: &str| rows[0][keys.iter().position(|x| *x == k).unwrap()].clone();
        assert_eq!(get("name"), serde_json::json!("Half-Life"));
        assert_eq!(get("installed"), serde_json::json!(true));
        assert_eq!(get("playtime"), serde_json::json!(3600));
        assert_eq!(get("steamAppId"), serde_json::json!("70"));
        assert_eq!(get("epicTall"), serde_json::Value::Null);
        assert_eq!(get("favorite"), serde_json::json!(false));
    }

    #[test]
    fn jaquettes_gog_et_amazon_utilisees() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Prison Architect', 'prisonarchitect'), (2, 'Example Amazon Game', 'exampleamazongame')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1, 'GOG', '1002', 0, 0, 0), (2, 'Amazon Games', 'amzn1.adg.product.abc-123', 0, 0, 0)",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO epic_meta (app, tall, wide) VALUES
                ('gog:1002', 'https://images.gog-statics.com/a.jpg', 'https://images-1.gog-statics.com/b.jpg'),
                ('amazon:amzn1.adg.product.abc-123', 'https://m.media-amazon.com/a.jpg', 'https://images-na.ssl-images-amazon.com/b.jpg')",
            [],
        )
        .unwrap();
        let (keys, rows) = all_games_compact(&c).unwrap();
        let get = |name: &str, k: &str| {
            let i = keys.iter().position(|x| *x == k).unwrap();
            rows.iter().find(|r| r[keys.iter().position(|x| *x == "name").unwrap()] == serde_json::json!(name)).unwrap()[i].clone()
        };
        assert_eq!(get("Prison Architect", "epicTall"), serde_json::json!("https://images.gog-statics.com/a.jpg"));
        assert_eq!(get("Prison Architect", "epicWide"), serde_json::json!("https://images-1.gog-statics.com/b.jpg"));
        assert_eq!(get("Example Amazon Game", "epicTall"), serde_json::json!("https://m.media-amazon.com/a.jpg"));
        assert_eq!(get("Example Amazon Game", "epicWide"), serde_json::json!("https://images-na.ssl-images-amazon.com/b.jpg"));
    }

    #[test]
    fn catalogue_epic_ne_remplace_pas_une_meilleure_description() {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        let long = "Description trouvée sur IGDB, bien plus complète que le titre.".repeat(3);
        c.execute("INSERT INTO epic_meta (app, about, genre) VALUES ('g1', ?1, 'RPG')", [&long]).unwrap();
        c.execute("INSERT INTO epic_meta (app, about) VALUES ('g2', 'Court')", []).unwrap();
        let entry = |app: &str, desc: &str| crate::scan::EpicEntry {
            app: app.into(),
            namespace: "ns".into(),
            catalog: app.into(),
            title: app.into(),
            tall: None,
            wide: None,
            desc: Some(desc.into()),
        };
        let mut rows = vec![entry("g1", "G1"), entry("g2", &long)];
        set_epic_meta(&mut c, &rows).unwrap();
        let about = |conn: &Connection, app: &str| {
            conn.query_row("SELECT about FROM epic_meta WHERE app = ?1", [app], |r| r.get::<_, String>(0)).unwrap()
        };
        assert_eq!(about(&c, "g1"), long, "une description courte du catalogue ne doit pas écraser la fiche enrichie");
        assert_eq!(about(&c, "g2"), long, "une meilleure description doit remplacer la courte");
        let genre: Option<String> = c.query_row("SELECT genre FROM epic_meta WHERE app = 'g1'", [], |r| r.get(0)).unwrap();
        assert_eq!(genre.as_deref(), Some("RPG"), "le genre enrichi est conservé");
        c.execute("INSERT INTO epic_meta (app, about) VALUES ('game:7', 'fiche generique')", []).unwrap();
        rows = vec![entry("g3", "G3")];
        set_epic_meta(&mut c, &rows).unwrap();
        assert_eq!(about(&c, "game:7"), "fiche generique", "les fiches génériques ne sont jamais effacées");
    }

    #[test]
    fn purge_epic_meta_epargne_les_autres_sources() {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute(
            "INSERT INTO epic_meta (app, tall, wide) VALUES
                ('AncienJeu', 'x', 'y'), ('game:5', 'x', 'y'), ('itch:42', 'x', 'y'),
                ('gog:1207658930', 'x', 'y'), ('amazon:amzn1.adg.product.abc-123', 'x', 'y'), ('xbox:A.B_c!App', 'x', 'y'),
                ('ms:9ABC', 'x', 'y'), ('wiki:Some Page', 'x', 'y'), ('igdb:1234', 'x', 'y')",
            [],
        )
        .unwrap();
        let entry = |app: &str| crate::scan::EpicEntry {
            app: app.into(),
            namespace: "ns".into(),
            catalog: app.into(),
            title: app.into(),
            tall: Some("t".into()),
            wide: Some("w".into()),
            desc: None,
        };
        set_epic_meta(&mut c, &[entry("NouveauJeu")]).unwrap();
        let apps: Vec<String> = c
            .prepare("SELECT app FROM epic_meta ORDER BY app")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert!(apps.contains(&"NouveauJeu".to_string()), "le catalogue est bien écrit");
        assert!(!apps.contains(&"AncienJeu".to_string()), "une fiche de catalogue disparue est purgée");
        for kept in [
            "game:5",
            "itch:42",
            "gog:1207658930",
            "amazon:amzn1.adg.product.abc-123",
            "xbox:A.B_c!App",
            "ms:9ABC",
            "wiki:Some Page",
            "igdb:1234",
        ] {
            assert!(apps.contains(&kept.to_string()), "la fiche {kept} doit survivre à la purge");
        }
        for prefix in ART_PREFIX_KEPT {
            let like = format!("{prefix}:%");
            let n: i64 = c.query_row("SELECT count(*) FROM epic_meta WHERE app LIKE ?1", [&like], |r| r.get(0)).unwrap();
            assert!(n > 0, "préfixe protégé sans test : {prefix}");
        }
    }

    #[test]
    fn essais_et_demos_filtres_dans_la_charge_compacte() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(SCHEMA).unwrap();
        c.execute(
            "INSERT INTO games (id, name, norm) VALUES
                (1, 'Hades', 'hades'), (2, 'Hades Demo', 'hadesdemo'),
                (3, 'The Crew: Motorfest', 'thecrewmotorfest'), (4, 'The Crew Motorfest Trial', 'thecrewmotorfesttrial'),
                (5, 'Jeu Seul Demo', 'jeuseuldemo'),
                (6, 'Portal', 'portal'), (7, 'Portal Demo', 'portaldemo')",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1, 'Steam', '1', 0, 0, 0), (2, 'Steam', '2', 0, 0, 0),
                (3, 'Steam', '3', 0, 0, 0), (4, 'Steam', '4', 0, 0, 0),
                (5, 'Steam', '5', 0, 0, 0),
                (6, 'Steam', '6', 0, 0, 0), (7, 'Steam', '7', 1, 0, 0)",
            [],
        )
        .unwrap();
        let (keys, rows) = all_games_compact(&c).unwrap();
        let name_at = keys.iter().position(|k| *k == "name").unwrap();
        let mut names: Vec<String> = rows.iter().map(|r| r[name_at].as_str().unwrap_or_default().to_string()).collect();
        names.sort();
        assert_eq!(names, ["Hades", "Jeu Seul Demo", "Portal", "Portal Demo", "The Crew: Motorfest"]);
        for hidden in ["Hades Demo", "The Crew Motorfest Trial"] {
            assert!(!names.iter().any(|n| n == hidden), "{hidden} (essai non installé) doit être masqué");
        }
        assert!(names.iter().any(|n| n == "Portal Demo"), "un essai installé reste visible");
        assert!(names.iter().any(|n| n == "Jeu Seul Demo"), "un essai sans jeu de base reste visible");
    }

    #[test]
    fn trials_point_to_their_game() {
        assert_eq!(trial_of(&normalize("The Crew Motorfest Trial")), Some(normalize("The Crew: Motorfest").as_str()));
        assert_eq!(trial_of(&normalize("Hades Demo")), Some("hades"));
        assert_eq!(trial_of(&normalize("Hades")), None);
        assert_eq!(trial_of("demo"), None);
    }

    #[test]
    fn normalize_rules() {
        assert_eq!(normalize("Tell Me Why"), "tellmewhy");
        assert_eq!(normalize("Pokémon : Édition Spéciale!"), "pokemoneditionspeciale");
        assert_eq!(normalize("\u{feff}\u{200b}Triple Fantasy"), "triplefantasy");
        assert_eq!(normalize("《蜀山：初章》"), "蜀山初章");
        assert_eq!(normalize("Ведьмак 3"), "ведьмак3");
        assert_ne!(normalize("Ведьмак 3"), normalize("Доктор 3"));
        assert_eq!(normalize("®!"), "");
        assert_eq!(normalize("Middle-earth™: Shadow of War™"), normalize("Middle-earth: Shadow of War"));
        assert_eq!(normalize("Pokémon"), "pokemon");
        assert_ne!(normalize("が"), normalize("か"));
        assert_ne!(normalize("Бой"), normalize("Бои"));
    }
}
