//! Détection automatique des jeux INSTALLÉS sur le PC (Steam et Epic), à chaque démarrage.
//! Première étape vers la détection complète (docs/sources-de-jeux.md) : sans export Playnite,
//! l'app trouve déjà les jeux installés.

use crate::db::normalize;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use std::path::Path;

/// Un jeu installé trouvé sur le disque.
#[derive(Debug, PartialEq)]
pub struct Found {
    pub store: &'static str,
    pub id: String,
    pub name: String,
}

/// Jeux Steam installés : bibliothèques Steam (libraryfolders.vdf) et leurs appmanifest_*.acf,
/// lus par la crate `steamlocate`. Steam absent ou illisible : liste vide.
pub fn steam_installed() -> Vec<Found> {
    let Ok(steam) = steamlocate::SteamDir::locate() else { return vec![] };
    let Ok(libraries) = steam.libraries() else { return vec![] };
    libraries
        .filter_map(Result::ok)
        .flat_map(|lib| lib.apps().filter_map(Result::ok).collect::<Vec<_>>())
        // 228980 = « Steamworks Common Redistributables », un outil et pas un jeu.
        .filter(|app| app.app_id != 228980)
        .filter_map(|app| Some(Found { store: "Steam", id: app.app_id.to_string(), name: app.name? }))
        .collect()
}

/// Un manifest Epic (`*.item`, JSON). Champs utiles seulement.
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct EpicItem {
    display_name: String,
    app_name: String,
    #[serde(rename = "bIsIncompleteInstall", default)]
    incomplete: bool,
    #[serde(default)]
    main_game_app_name: String,
}

/// Lit un manifest Epic. On ignore les installations incomplètes et les DLC
/// (un DLC pointe vers un autre jeu principal).
pub fn parse_epic_item(json: &str) -> Option<Found> {
    let it: EpicItem = serde_json::from_str(json).ok()?;
    let is_dlc = !it.main_game_app_name.is_empty() && it.main_game_app_name != it.app_name;
    if it.incomplete || is_dlc || it.app_name.is_empty() {
        return None;
    }
    Some(Found { store: "Epic", id: it.app_name, name: it.display_name })
}

/// Jeux Epic installés : `C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests\*.item`.
pub fn epic_installed(manifests: &Path) -> Vec<Found> {
    let Ok(entries) = std::fs::read_dir(manifests) else { return vec![] };
    entries
        .filter_map(Result::ok)
        .filter(|e| e.path().extension().is_some_and(|x| x == "item"))
        .filter_map(|e| std::fs::read_to_string(e.path()).ok())
        .filter_map(|json| parse_epic_item(&json))
        .collect()
}

/// Met la base à jour avec les jeux installés trouvés. Renvoie le nombre de jeux ajoutés.
/// - Tous les jeux Steam/Epic sont d'abord marqués « non installés », puis ceux trouvés « installés ».
/// - Un jeu inconnu est ajouté. Même règle de fusion que l'import : même nom normalisé non vide
///   et magasin différent → c'est le même jeu (ex. Brotato sur Steam et sur Epic).
pub fn sync_installed(conn: &mut Connection, found: &[Found]) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    tx.execute("UPDATE game_sources SET installed = 0 WHERE store IN ('Steam', 'Epic')", [])?;
    let mut added = 0;
    for f in found {
        let known = tx.execute("UPDATE game_sources SET installed = 1 WHERE store = ?1 AND store_id = ?2", params![f.store, f.id])?;
        if known > 0 {
            continue;
        }
        let norm = normalize(&f.name);
        let same: Option<i64> = if norm.is_empty() {
            None
        } else {
            tx.query_row(
                "SELECT g.id FROM games g WHERE g.norm = ?1
                 AND NOT EXISTS (SELECT 1 FROM game_sources s WHERE s.game_id = g.id AND s.store = ?2) LIMIT 1",
                params![norm, f.store],
                |r| r.get(0),
            )
            .optional()?
        };
        let game_id = match same {
            Some(id) => id,
            None => {
                tx.execute("INSERT INTO games (name, norm) VALUES (?1, ?2)", params![f.name.trim(), norm])?;
                added += 1;
                tx.last_insert_rowid()
            }
        };
        tx.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES (?1, ?2, ?3, 1, 0, 0)",
            params![game_id, f.store, f.id],
        )?;
    }
    tx.commit()?;
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(crate::db::SCHEMA).unwrap();
        c
    }
    fn found(store: &'static str, id: &str, name: &str) -> Found {
        Found { store, id: id.into(), name: name.into() }
    }
    fn installed(c: &Connection, store: &str, id: &str) -> Option<bool> {
        c.query_row("SELECT installed FROM game_sources WHERE store=?1 AND store_id=?2", [store, id], |r| r.get(0)).ok()
    }

    #[test]
    fn epic_game_manifest_is_read() {
        let json = r#"{"DisplayName":"Fortnite","AppName":"Fortnite","bIsIncompleteInstall":false,"MainGameAppName":"Fortnite"}"#;
        assert_eq!(parse_epic_item(json), Some(found("Epic", "Fortnite", "Fortnite")));
    }

    #[test]
    fn epic_dlc_and_incomplete_installs_are_ignored() {
        let dlc = r#"{"DisplayName":"Pack","AppName":"dlc1","bIsIncompleteInstall":false,"MainGameAppName":"Game"}"#;
        let partial = r#"{"DisplayName":"Game","AppName":"Game","bIsIncompleteInstall":true,"MainGameAppName":"Game"}"#;
        assert_eq!(parse_epic_item(dlc), None);
        assert_eq!(parse_epic_item(partial), None);
        assert_eq!(parse_epic_item("pas du json"), None);
    }

    #[test]
    fn sync_marks_installed_adds_new_and_unmarks_removed() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Portal 2', 'portal2'), (2, 'Team Fortress 2', 'teamfortress2')", []).unwrap();
        c.execute("INSERT INTO game_sources VALUES (1, 'Steam', '620', 0, 0, 0), (2, 'Steam', '440', 1, 0, 0)", []).unwrap();
        let new = sync_installed(&mut c, &[found("Steam", "620", "Portal 2"), found("Steam", "400", "Portal")]).unwrap();
        assert_eq!(new, 1); // Portal ajouté
        assert_eq!(installed(&c, "Steam", "620"), Some(true)); // Portal 2 installé
        assert_eq!(installed(&c, "Steam", "440"), Some(false)); // TF2 n'est plus installé
        assert_eq!(installed(&c, "Steam", "400"), Some(true));
    }

    #[test]
    fn sync_merges_an_epic_game_with_the_same_steam_game() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Brotato', 'brotato')", []).unwrap();
        c.execute("INSERT INTO game_sources VALUES (1, 'Steam', '1942280', 0, 0, 0)", []).unwrap();
        let new = sync_installed(&mut c, &[found("Epic", "abc", "Brotato")]).unwrap();
        assert_eq!(new, 0);
        let game: i64 = c.query_row("SELECT game_id FROM game_sources WHERE store='Epic'", [], |r| r.get(0)).unwrap();
        assert_eq!(game, 1);
    }
}
