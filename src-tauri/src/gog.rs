//! Bibliothèque possédée de GOG Galaxy 2.x, lue dans sa base SQLite locale
//! (`%PROGRAMDATA%\GOG.com\Galaxy\storage\galaxy-2.0.db`). Aucun compte n'est nécessaire.

use rusqlite::{Connection, OpenFlags};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Duration;

#[derive(Debug, PartialEq, Clone)]
pub struct Owned {
    /// Identifiant produit GOG (suffixe de `gog_<id>`), le même que dans les caches Heroic.
    pub id: String,
    pub name: String,
}

pub fn db_path() -> PathBuf {
    crate::paths::programdata().join(r"GOG.com\Galaxy\storage\galaxy-2.0.db")
}

/// Bibliothèque possédée de GOG Galaxy sur cette machine.
pub fn owned() -> Vec<Owned> {
    let db = db_path();
    if db.is_file() { read_owned(&db) } else { vec![] }
}

/// Lecture directe, en lecture seule, d'une base (ou d'un instantané). `None` = base illisible.
fn read_conn(conn: &Connection) -> Option<Vec<Owned>> {
    let tables = tables(conn)?;
    if !tables.contains("LibraryReleases") {
        return Some(vec![]);
    }
    let titles = if tables.contains("GamePieces") && tables.contains("GamePieceTypes") { titles(conn)? } else { HashMap::new() };
    let has_props = tables.contains("ReleaseProperties");
    let has_user = tables.contains("UserReleaseProperties");
    let sql = format!(
        "SELECT lr.releaseKey FROM LibraryReleases lr {} WHERE lr.releaseKey LIKE 'gog\\_%' ESCAPE '\\' {}{}",
        if has_props { "LEFT JOIN ReleaseProperties rp ON rp.releaseKey = lr.releaseKey" } else { "" },
        if has_props { " AND COALESCE(rp.isDlc, 0) = 0 AND COALESCE(rp.isVisibleInLibrary, 1) <> 0" } else { "" },
        if has_user {
            " AND NOT EXISTS (SELECT 1 FROM UserReleaseProperties urp WHERE urp.releaseKey = lr.releaseKey AND urp.isHidden = 1)"
        } else {
            ""
        },
    );
    let mut st = conn.prepare(&sql).ok()?;
    let keys: Vec<String> = st.query_map([], |r| r.get::<_, String>(0)).ok()?.collect::<rusqlite::Result<_>>().ok()?;
    let mut seen = HashSet::new();
    let mut out = vec![];
    for key in keys {
        let Some(id) = key.strip_prefix("gog_").filter(|s| !s.is_empty()) else { continue };
        if !seen.insert(id.to_string()) {
            continue;
        }
        let Some(name) = titles.get(&key) else { continue };
        out.push(Owned { id: id.to_string(), name: name.clone() });
    }
    Some(out)
}

fn tables(conn: &Connection) -> Option<HashSet<String>> {
    conn.prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .ok()?
        .query_map([], |r| r.get::<_, String>(0))
        .ok()?
        .collect::<rusqlite::Result<_>>()
        .ok()
}

/// Titres par `releaseKey` : `title` d'abord, `originalTitle` en secours.
fn titles(conn: &Connection) -> Option<HashMap<String, String>> {
    let mut out = HashMap::new();
    let mut st = conn
        .prepare(
            "SELECT gpt.type, gp.releaseKey, gp.value FROM GamePieces gp JOIN GamePieceTypes gpt ON gpt.id = gp.gamePieceTypeId
             WHERE gpt.type IN ('title', 'originalTitle')
             ORDER BY CASE gpt.type WHEN 'title' THEN 0 ELSE 1 END",
        )
        .ok()?;
    let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?))).ok()?;
    for (_, key, value) in rows.flatten() {
        if out.contains_key(&key) {
            continue;
        }
        let title = serde_json::from_str::<serde_json::Value>(&value)
            .ok()
            .and_then(|v| v["title"].as_str().map(|s| s.trim().to_string()))
            .filter(|s| !s.is_empty());
        if let Some(t) = title {
            out.insert(key, t);
        }
    }
    Some(out)
}

/// Jeux GOG possédés : `gog_*` de la bibliothèque Galaxy, sans DLC, masqués ni invisibles.
/// Lecture directe (rapide, cohérente même en WAL) ; si Galaxy verrouille la base,
/// on bascule sur un instantané (API de sauvegarde SQLite) puis sur une copie.
fn read_owned(db: &Path) -> Vec<Owned> {
    let open = || {
        let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
        let _ = conn.busy_timeout(Duration::from_secs(2));
        Some(conn)
    };
    if let Some(conn) = open()
        && let Some(games) = read_conn(&conn)
    {
        return games;
    }
    if let Some(conn) = open()
        && let Ok(mut dst) = Connection::open_in_memory()
        && rusqlite::backup::Backup::new(&conn, &mut dst).and_then(|b| b.run_to_completion(5, Duration::from_millis(50), None)).is_ok()
        && let Some(games) = read_conn(&dst)
    {
        return games;
    }
    // Dernier repli : copie de la base et de ses annexes WAL, puis lecture de la copie.
    let tmp = std::env::temp_dir().join(format!("manette-gog-{}.db", std::process::id()));
    for suffix in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(format!("{}{suffix}", tmp.display()));
    }
    let out = (|| {
        std::fs::copy(db, &tmp).ok()?;
        for suffix in ["-wal", "-shm"] {
            let src = PathBuf::from(format!("{}{suffix}", db.display()));
            if src.is_file() {
                let _ = std::fs::copy(&src, PathBuf::from(format!("{}{suffix}", tmp.display())));
            }
        }
        let conn = Connection::open_with_flags(&tmp, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
        read_conn(&conn)
    })();
    for suffix in ["", "-wal", "-shm"] {
        let _ = std::fs::remove_file(format!("{}{suffix}", tmp.display()));
    }
    out.unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("manette-gog-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d.join("galaxy-2.0.db")
    }

    /// Base au schéma réel (bibliothèque Galaxy) avec jeux, DLC, masqué et invisible.
    fn fixture(db: &Path) {
        let c = Connection::open(db).unwrap();
        c.execute_batch(
            "CREATE TABLE LibraryReleases (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, userId INTEGER NOT NULL, releaseKey TEXT NOT NULL);
             CREATE TABLE ReleaseProperties (releaseKey TEXT NOT NULL, isDlc INTEGER NULL, isVisibleInLibrary INTEGER NULL, gameId TEXT NULL);
             CREATE TABLE UserReleaseProperties (releaseKey TEXT NOT NULL, userId INTEGER NULL, isHidden INTEGER NULL);
             CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL, type TEXT NOT NULL);
             CREATE TABLE GamePieces (releaseKey TEXT NOT NULL, gamePieceTypeId INTEGER NOT NULL, userId INTEGER NULL, value TEXT NOT NULL);
             INSERT INTO GamePieceTypes (id, type) VALUES (103, 'title'), (35, 'originalTitle');
             INSERT INTO LibraryReleases (userId, releaseKey) VALUES
               (1, 'gog_1207658930'), (1, 'gog_1207658924'), (1, 'gog_999'),
               (1, 'gog_1001'), (1, 'gog_1002'), (1, 'gog_1003'), (1, 'steam_760'), (1, 'gog_1004');
             INSERT INTO ReleaseProperties (releaseKey, isDlc, isVisibleInLibrary, gameId) VALUES
               ('gog_1207658930', 0, 1, '111'), ('gog_1207658924', 0, 1, '222'), ('gog_999', 1, 1, '333'),
               ('gog_1001', 0, 0, '444'), ('gog_1002', 0, 1, '555'), ('gog_1003', 0, 1, '666'), ('gog_1004', 0, 1, '777');
             INSERT INTO UserReleaseProperties (releaseKey, userId, isHidden) VALUES ('gog_1003', 1, 1), ('gog_1002', 1, 0);
             INSERT INTO GamePieces (releaseKey, gamePieceTypeId, value) VALUES
               ('gog_1207658930', 103, '{\"title\":\"The Witcher 3: Wild Hunt\"}'),
               ('gog_1207658924', 35, '{\"title\":\"The Witcher: Enhanced Edition\"}'),
               ('gog_999', 103, '{\"title\":\"DLC\"}'),
               ('gog_1001', 103, '{\"title\":\"Invisible\"}'),
               ('gog_1002', 103, '{\"title\":\"Prison Architect\"}'),
               ('gog_1003', 103, '{\"title\":\"Masqué\"}'),
               ('steam_760', 103, '{\"title\":\"Steam Game\"}'),
               ('gog_1004', 103, '{\"title\":null}');
            ",
        )
        .unwrap();
    }

    #[test]
    fn bibliotheque_galaxy_lue() {
        let db = tmp("lire");
        fixture(&db);
        let mut g = read_owned(&db);
        g.sort_by(|a, b| a.id.cmp(&b.id));
        let got: Vec<(&str, &str)> = g.iter().map(|o| (o.id.as_str(), o.name.as_str())).collect();
        assert_eq!(
            got,
            [("1002", "Prison Architect"), ("1207658924", "The Witcher: Enhanced Edition"), ("1207658930", "The Witcher 3: Wild Hunt"),]
        );
    }

    #[test]
    fn galaxy_en_cours_d_ecriture_lisible() {
        // Galaxy tourne : base en WAL et écrivain ouvert pendant la lecture.
        let db = tmp("wal");
        fixture(&db);
        let writer = Connection::open(&db).unwrap();
        writer
            .execute_batch("PRAGMA journal_mode = WAL; INSERT INTO LibraryReleases (userId, releaseKey) VALUES (1, 'gog_1005');")
            .unwrap();
        writer
            .execute(
                "INSERT INTO GamePieces (releaseKey, gamePieceTypeId, value) VALUES ('gog_1005', 103, '{\"title\":\"Ajouté à chaud\"}')",
                [],
            )
            .unwrap();
        let g = read_owned(&db);
        assert!(g.iter().any(|o| o.id == "1005" && o.name == "Ajouté à chaud"), "instantané cohérent attendu");
        drop(writer);
    }

    #[test]
    fn base_absente_ou_differente_sans_degat() {
        let d = tmp("absent");
        assert!(read_owned(&d).is_empty());
        // Base sans la table de bibliothèque.
        let vide = tmp("sans-table");
        Connection::open(&vide).unwrap().execute_batch("CREATE TABLE Autre (x TEXT)").unwrap();
        assert!(read_owned(&vide).is_empty());
        // Fichier qui n'est pas une base.
        let bad = tmp("abime");
        std::fs::write(&bad, b"pas une base sqlite").unwrap();
        assert!(read_owned(&bad).is_empty());
        // Base sans UserReleaseProperties : le reste fonctionne.
        let old = tmp("ancienne");
        let c = Connection::open(&old).unwrap();
        c.execute_batch(
            "CREATE TABLE LibraryReleases (id INTEGER PRIMARY KEY, userId INTEGER, releaseKey TEXT);
             CREATE TABLE GamePieceTypes (id INTEGER PRIMARY KEY, type TEXT);
             CREATE TABLE GamePieces (releaseKey TEXT, gamePieceTypeId INTEGER, value TEXT);
             INSERT INTO LibraryReleases (userId, releaseKey) VALUES (1, 'gog_42');
             INSERT INTO GamePieceTypes (id, type) VALUES (1, 'title');
             INSERT INTO GamePieces (releaseKey, gamePieceTypeId, value) VALUES ('gog_42', 1, '{\"title\":\"Ancien\"}');",
        )
        .unwrap();
        assert_eq!(read_owned(&old), vec![Owned { id: "42".into(), name: "Ancien".into() }]);
    }
}
