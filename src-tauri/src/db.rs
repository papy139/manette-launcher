
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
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
";

pub fn normalize(name: &str) -> String {
    name.nfkd()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

pub fn open(path: &std::path::Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000;")?;
    conn.execute_batch(SCHEMA)?;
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
        let has: bool = conn.query_row(&format!("SELECT count(*) FROM pragma_table_info('{table}') WHERE name = ?1"), [col], |r| r.get(0))?;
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
    Ok(conn)
}

pub fn is_empty(conn: &Connection) -> rusqlite::Result<bool> {
    conn.query_row("SELECT NOT EXISTS (SELECT 1 FROM games)", [], |r| r.get(0))
}

#[derive(Deserialize)]
struct CsvRow {
    #[serde(rename = "Nom")]
    name: String,
    #[serde(rename = "Id jeu")]
    store_id: String,
    #[serde(rename = "Jeu installé")]
    installed: String,
    #[serde(rename = "Nombre de sessions")]
    sessions: i64,
    #[serde(rename = "Temps de jeu")]
    playtime: i64,
    #[serde(rename = "Sources")]
    store: String,
    #[serde(rename = "Étiquette(s)")]
    tags: String,
}

#[derive(Deserialize)]
struct Annotation {
    m: Option<u8>,
    g: Option<String>,
    mo: Option<String>,
    d: Option<String>,
    p: Option<String>,
}

#[derive(Debug, PartialEq)]
pub struct ImportStats {
    pub rows: usize,
    pub games: usize,
    pub annotated: usize,
}

pub fn import(conn: &mut Connection, csv: &str, data_js: &str) -> Result<ImportStats, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut by_norm: HashMap<String, Vec<(i64, Vec<String>)>> = HashMap::new();
    let mut rows = 0;
    let mut games = 0;

    let csv = csv.strip_prefix('\u{feff}').unwrap_or(csv);
    for rec in csv::Reader::from_reader(csv.as_bytes()).deserialize::<CsvRow>() {
        let row = rec.map_err(|e| format!("CSV ligne {}: {e}", rows + 2))?;
        rows += 1;
        let name = clean_name(&row.name);
        let norm = normalize(&name);
        let store = if row.store.is_empty() { "Inconnu".to_string() } else { row.store };

        let existing = if norm.is_empty() {
            None
        } else {
            by_norm
                .get_mut(&norm)
                .and_then(|v| v.iter_mut().find(|(_, stores)| !stores.contains(&store)))
        };
        let game_id = match existing {
            Some((id, stores)) => {
                stores.push(store.clone());
                *id
            }
            None => {
                tx.execute(
                    "INSERT INTO games (name, norm, tags) VALUES (?1, ?2, ?3)",
                    params![name, norm, row.tags],
                )
                .map_err(|e| e.to_string())?;
                let id = tx.last_insert_rowid();
                games += 1;
                if !norm.is_empty() {
                    by_norm.entry(norm).or_default().push((id, vec![store.clone()]));
                }
                id
            }
        };
        tx.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![game_id, store, row.store_id, row.installed == "True", row.playtime, row.sessions],
        )
        .map_err(|e| format!("{e} (jeu « {name} »)"))?;
    }

    let annotated = apply_annotations(&tx, data_js)?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(ImportStats { rows, games, annotated })
}

fn clean_name(name: &str) -> String {
    name.chars()
        .filter(|c| !matches!(c, '\u{200b}' | '\u{200c}' | '\u{200d}' | '\u{feff}'))
        .collect::<String>()
        .trim()
        .to_string()
}

fn apply_annotations(tx: &rusqlite::Transaction, data_js: &str) -> Result<usize, String> {
    let (start, end) = match (data_js.find('{'), data_js.rfind('}')) {
        (Some(s), Some(e)) if s < e => (s, e),
        _ => return Err("data.js : objet JSON introuvable".into()),
    };
    let db: HashMap<String, Annotation> =
        serde_json::from_str(&data_js[start..=end]).map_err(|e| format!("data.js : {e}"))?;

    let mut annotated = 0;
    for (key, a) in db {
        let target: Option<i64> = tx
            .query_row(
                "SELECT g.id FROM games g JOIN game_sources s ON s.game_id = g.id
                 WHERE g.norm = ?1 GROUP BY g.id ORDER BY SUM(s.playtime) DESC LIMIT 1",
                [&key],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?;
        let Some(id) = target else { continue };
        tx.execute(
            "UPDATE games SET pad = ?1, genre = ?2, modes = ?3, duration = ?4, pitch = ?5 WHERE id = ?6",
            params![a.m, a.g, a.mo, a.d, a.p, id],
        )
        .map_err(|e| format!("annotation « {key} » invalide : {e}"))?;
        annotated += 1;
    }
    Ok(annotated)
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

pub fn set_epic_meta(conn: &mut Connection, rows: &[(String, Option<String>, Option<String>, Option<String>)]) -> rusqlite::Result<()> {
    if rows.is_empty() {
        return Ok(());
    }
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM epic_meta WHERE app NOT LIKE 'xbox:%' AND app NOT LIKE 'ms:%' AND app NOT LIKE 'wiki:%' AND app NOT LIKE 'igdb:%'", [])?;
    for (app, tall, wide, desc) in rows {
        tx.execute("INSERT OR REPLACE INTO epic_meta (app, tall, wide, about) VALUES (?1, ?2, ?3, ?4)", params![app, tall, wide, desc])?;
    }
    tx.commit()
}

pub fn game_sources(conn: &Connection, game_id: i64) -> rusqlite::Result<Vec<(String, String, bool)>> {
    let mut stmt = conn.prepare("SELECT store, store_id, installed FROM game_sources WHERE game_id = ?1")?;
    let rows = stmt.query_map([game_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    rows.collect()
}

pub fn set_favorite(conn: &Connection, game_id: i64, favorite: bool) -> rusqlite::Result<()> {
    conn.execute("UPDATE games SET favorite = ?1 WHERE id = ?2", params![favorite, game_id])?;
    Ok(())
}

pub fn all_games(conn: &Connection) -> rusqlite::Result<Vec<GameRow>> {
    let mut stmt = conn.prepare(
        "SELECT x.*, em.tall, em.wide, em.about, coalesce(si.tags, ''), si.controller, coalesce(si.rev_pct, em.rev_pct), coalesce(si.rev_count, em.rev_count), si.rev_score, coalesce(si.descriptors, ''), x.upd, coalesce(si.modes, ''), em.genre,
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
         ) x LEFT JOIN epic_meta em ON em.app = coalesce(x.epic, (SELECT 'xbox:' || t.store_id FROM game_sources t WHERE t.game_id = x.id AND t.store = 'Xbox' LIMIT 1), (SELECT pick FROM games WHERE id = x.id))
         LEFT JOIN steam_info si ON si.appid = x.steam",
    )?;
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
            rev_score: r.get::<_, Option<i64>>(28)?.or_else(|| crate::meta::review_score(r.get::<_, Option<i64>>(26).ok()??, r.get::<_, Option<i64>>(27).ok()??)),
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
    rows.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_rules() {
        assert_eq!(normalize("Tell Me Why"), "tellmewhy");
        assert_eq!(normalize("Pokémon : Édition Spéciale!"), "pokemoneditionspeciale");
        assert_eq!(normalize("\u{feff}\u{200b}Triple Fantasy"), "triplefantasy");
        assert_eq!(normalize("《蜀山：初章》"), "");
    }

    #[test]
    fn merge_rules_small() {
        let csv = "\u{feff}Nom,Développeurs,Éditeurs,Id jeu,Jeu installé,Plateformes,Nombre de sessions,Temps de jeu,PluginId,Sources,Étiquette(s),Id
Brotato,,,1,False,,1,100,,Steam,,
Brotato,,,abc,True,,1,50,,Epic,,
!Dream,,,2,False,,0,0,,Steam,,
DREAM,,,3,False,,0,0,,Steam,,
《蜀山》,,,4,False,,0,0,,Steam,,
《蜀山》,,,def,False,,0,0,,Epic,,
";
        let data = r#"window.CONTROLLER_DB = {"brotato":{"m":3,"g":"Rogue-lite","mo":"S","d":"I","p":"x"}};"#;
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        let s = import(&mut conn, csv, data).unwrap();
        assert_eq!(s, ImportStats { rows: 6, games: 5, annotated: 1 });
        let all = all_games(&conn).unwrap();
        let b = all.iter().find(|g| g.norm == "brotato").unwrap();
        assert_eq!((b.playtime, b.installed, b.pad), (150, true, Some(3)));
        assert_eq!(b.steam_app_id.as_deref(), Some("1"));
        assert_eq!(b.epic_app_name.as_deref(), Some("abc"));
    }

    #[test]
    fn invalid_annotation_is_rejected() {
        let csv = "Nom,Développeurs,Éditeurs,Id jeu,Jeu installé,Plateformes,Nombre de sessions,Temps de jeu,PluginId,Sources,Étiquette(s),Id\nA,,,1,False,,0,0,,Steam,,\n";
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        assert!(import(&mut conn, csv, r#"{"a":{"m":7}}"#).is_err());
    }

    #[test]
    fn import_real_seed() {
        let (Ok(csv), Ok(data)) = (
            std::fs::read_to_string("../seed/game.csv"),
            std::fs::read_to_string("../seed/data.js"),
        ) else {
            eprintln!("seed/ absent : test ignoré");
            return;
        };
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(SCHEMA).unwrap();
        let s = import(&mut conn, &csv, &data).unwrap();
        assert_eq!(s, ImportStats { rows: 19747, games: 19722, annotated: 271 });
        let merged: i64 = conn
            .query_row(
                "SELECT count(*) FROM (SELECT game_id FROM game_sources GROUP BY game_id HAVING count(*) > 1)",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(merged, 24);
    }
}
