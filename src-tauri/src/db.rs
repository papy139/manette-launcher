//! Base SQLite : schéma, normalisation des noms et import initial depuis `seed/`.
//!
//! Choix : `rusqlite` (et pas le plugin SQL de Tauri) pour que la base reste
//! entièrement côté Rust. Le front n'a aucun accès SQL : il appelle des
//! commandes Tauri précises (voir `lib.rs`).

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use unicode_normalization::UnicodeNormalization;

/// Schéma. Les contraintes CHECK valident les annotations à l'entrée :
/// une valeur invalide dans `data.js` fait échouer l'import au lieu de
/// polluer la base en silence.
pub(crate) const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS games (
    id       INTEGER PRIMARY KEY,
    name     TEXT NOT NULL,
    norm     TEXT NOT NULL,              -- nom normalisé, peut être vide (noms non latins)
    tags     TEXT NOT NULL DEFAULT '',   -- étiquettes Playnite, séparées par ', '
    finished INTEGER NOT NULL DEFAULT 0,
    -- annotations manuelles (data.js), NULL si le jeu n'est pas annoté
    pad      INTEGER CHECK (pad BETWEEN 0 AND 3),
    genre    TEXT,
    modes    TEXT CHECK (modes NOT GLOB '*[^SLOPV]*'),
    duration TEXT CHECK (duration IN ('C','M','L','I')),
    pitch    TEXT,
    -- jeu sans source Steam (Epic…) : appid Steam du même jeu, pour sa jaquette, ses infos et
    -- sa bande-annonce. NULL = pas encore cherché, '' = cherché, absent de Steam.
    art_appid TEXT
);
CREATE INDEX IF NOT EXISTS games_norm ON games(norm);

-- Un jeu peut venir de plusieurs magasins (Steam + Epic) : une ligne par magasin.
CREATE TABLE IF NOT EXISTS game_sources (
    game_id   INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
    store     TEXT NOT NULL,      -- 'Steam', 'Epic', ...
    store_id  TEXT NOT NULL,      -- appid Steam, appName Epic, ...
    installed INTEGER NOT NULL,
    playtime  INTEGER NOT NULL,   -- secondes
    sessions  INTEGER NOT NULL,
    last_played INTEGER,          -- secondes depuis 1970, NULL si inconnue
    PRIMARY KEY (store, store_id)
);

-- Réglages gardés côté Rust (ex. la clé API Steam, que le front ne relit jamais).
CREATE TABLE IF NOT EXISTS settings (
    k TEXT PRIMARY KEY,
    v TEXT NOT NULL
);

-- Cache des infos Steam (JSON de SteamMeta), valable 7 jours.
CREATE TABLE IF NOT EXISTS steam_meta (
    appid      TEXT PRIMARY KEY,
    json       TEXT NOT NULL,
    fetched_at INTEGER NOT NULL
);
";

/// Nom normalisé : minuscules, sans accents, uniquement `[a-z0-9]`.
/// Même règle que les clés de `data.js`. NFKD décompose « é » en « e » + accent,
/// puis on ne garde que l'ASCII alphanumérique (ce qui retire aussi le BOM
/// et les espaces de largeur nulle).
pub fn normalize(name: &str) -> String {
    name.nfkd()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

pub fn open(path: &std::path::Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open(path)?;
    conn.execute_batch("PRAGMA foreign_keys = ON;")?;
    conn.execute_batch(SCHEMA)?;
    // colonnes ajoutées après la v0.1.0 : on complète les anciennes bases
    for (table, col, decl) in [("game_sources", "last_played", "INTEGER"), ("games", "art_appid", "TEXT")] {
        let has: bool = conn.query_row(&format!("SELECT count(*) FROM pragma_table_info('{table}') WHERE name = ?1"), [col], |r| r.get(0))?;
        if !has {
            conn.execute_batch(&format!("ALTER TABLE {table} ADD COLUMN {col} {decl}"))?;
        }
    }
    Ok(conn)
}

pub fn is_empty(conn: &Connection) -> rusqlite::Result<bool> {
    conn.query_row("SELECT NOT EXISTS (SELECT 1 FROM games)", [], |r| r.get(0))
}

/// Une ligne de l'export Playnite. Les noms de colonnes sont ceux du CSV.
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

/// Une annotation de `data.js`.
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

/// Import initial. `csv` = contenu de game.csv, `data_js` = contenu de data.js.
///
/// Règle de fusion : deux lignes ne forment un seul jeu que si elles ont le
/// même nom normalisé non vide ET viennent de magasins différents. Deux appids
/// Steam distincts ne sont jamais fusionnés (ex. « !Dream » et « DREAM »).
pub fn import(conn: &mut Connection, csv: &str, data_js: &str) -> Result<ImportStats, String> {
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    // norm -> [(game_id, magasins déjà rattachés)]
    let mut by_norm: HashMap<String, Vec<(i64, Vec<String>)>> = HashMap::new();
    let mut rows = 0;
    let mut games = 0;

    // Le BOM UTF-8 en tête de fichier casserait le nom de la 1re colonne.
    let csv = csv.strip_prefix('\u{feff}').unwrap_or(csv);
    for rec in csv::Reader::from_reader(csv.as_bytes()).deserialize::<CsvRow>() {
        let row = rec.map_err(|e| format!("CSV ligne {}: {e}", rows + 2))?;
        rows += 1;
        let name = clean_name(&row.name);
        let norm = normalize(&name);
        let store = if row.store.is_empty() { "Inconnu".to_string() } else { row.store };

        // Cherche un jeu existant du même nom qui n'a pas encore ce magasin.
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

/// Retire espaces de bord et caractères invisibles (espace de largeur nulle,
/// BOM) que l'export Playnite laisse dans certains noms.
fn clean_name(name: &str) -> String {
    name.chars()
        .filter(|c| !matches!(c, '\u{200b}' | '\u{200c}' | '\u{200d}' | '\u{feff}'))
        .collect::<String>()
        .trim()
        .to_string()
}

/// `data.js` est du JavaScript (`window.CONTROLLER_DB = {...};`). On ne
/// l'exécute jamais : on extrait le littéral `{...}` et on le lit comme du JSON.
/// Si plusieurs jeux partagent le même nom normalisé, l'annotation va au plus joué.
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

/// Ce que le front reçoit pour chaque jeu.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameRow {
    id: i64,
    name: String,
    norm: String,
    tags: String,
    finished: bool,
    pad: Option<u8>,
    genre: Option<String>,
    modes: Option<String>,
    duration: Option<String>,
    pitch: Option<String>,
    stores: String, // ex. "Epic,Steam"
    installed: bool,
    playtime: i64, // cumul de tous les magasins, en secondes
    steam_app_id: Option<String>,
    epic_app_name: Option<String>,
    last_played: Option<i64>, // la plus récente de tous les magasins
}

/// Sources d'un jeu : (magasin, id, installé).
pub fn game_sources(conn: &Connection, game_id: i64) -> rusqlite::Result<Vec<(String, String, bool)>> {
    let mut stmt = conn.prepare("SELECT store, store_id, installed FROM game_sources WHERE game_id = ?1")?;
    let rows = stmt.query_map([game_id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?;
    rows.collect()
}

pub fn set_finished(conn: &Connection, game_id: i64, finished: bool) -> rusqlite::Result<()> {
    conn.execute("UPDATE games SET finished = ?1 WHERE id = ?2", params![finished, game_id])?;
    Ok(())
}

/// Toute la bibliothèque (~19 700 jeux, quelques Mo de JSON) : le front filtre
/// et cherche en mémoire.
// ponytail: tout envoyé d'un coup ; paginer côté SQL si le chargement devient lent.
pub fn all_games(conn: &Connection) -> rusqlite::Result<Vec<GameRow>> {
    let mut stmt = conn.prepare(
        "SELECT g.id, g.name, g.norm, g.tags, g.finished, g.pad, g.genre, g.modes, g.duration, g.pitch,
                group_concat(s.store), max(s.installed), sum(s.playtime),
                coalesce(max(CASE WHEN s.store = 'Steam' THEN s.store_id END), NULLIF(g.art_appid, '')),
                max(CASE WHEN s.store = 'Epic' THEN s.store_id END), max(s.last_played)
         FROM games g JOIN game_sources s ON s.game_id = g.id
         GROUP BY g.id",
    )?;
    let rows = stmt.query_map([], |r| {
        Ok(GameRow {
            id: r.get(0)?,
            name: r.get(1)?,
            norm: r.get(2)?,
            tags: r.get(3)?,
            finished: r.get(4)?,
            pad: r.get(5)?,
            genre: r.get(6)?,
            modes: r.get(7)?,
            duration: r.get(8)?,
            pitch: r.get(9)?,
            stores: r.get(10)?,
            installed: r.get(11)?,
            playtime: r.get(12)?,
            steam_app_id: r.get(13)?,
            epic_app_name: r.get(14)?,
            last_played: r.get(15)?,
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
        assert_eq!(normalize("《蜀山：初章》"), ""); // non latin -> vide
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
        // 6 lignes -> Brotato fusionné, !Dream/DREAM séparés, noms vides séparés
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

    /// Import d'un vrai export local (seed/, hors dépôt Git) : valeurs vérifiées à part.
    /// Ignoré quand les fichiers ne sont pas là (clone public, CI).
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
