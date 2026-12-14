//! Bibliothèque possédée d'itch.io, lue via son API serveur
//! (`https://api.itch.io/profile/owned-keys`, clé API personnelle de l'utilisateur).

use rusqlite::{Connection, params};
use serde::Deserialize;

const KEY: &str = "itch_api_key";
const PER_PAGE: u32 = 500;
const MAX_PAGES: u32 = 100;

pub fn valid_key(k: &str) -> bool {
    let t = k.trim();
    (20..=200).contains(&t.len()) && t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

pub fn get_key(conn: &Connection) -> Option<String> {
    crate::steamapi::get_secret(conn, KEY)
}

pub fn set_key(conn: &Connection, key: &str) -> rusqlite::Result<()> {
    crate::steamapi::set_secret(conn, KEY, key)
}

pub fn clear_key(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM settings WHERE k = ?1", [KEY]).map(|_| ())
}

#[derive(Debug, PartialEq, Clone)]
pub struct Owned {
    pub id: String,
    pub name: String,
    pub cover: Option<String>,
}

#[derive(Deserialize)]
struct Page {
    // L'API renvoie `{}` au lieu de `[]` quand une liste est vide.
    #[serde(default, deserialize_with = "list_or_empty")]
    owned_keys: Vec<KeyRow>,
    #[serde(default, deserialize_with = "list_or_empty")]
    errors: Vec<String>,
}

/// Accepte une liste JSON, un objet vide (`{}`) ou `null` comme liste vide.
fn list_or_empty<'de, D, T>(d: D) -> Result<Vec<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned,
{
    let value = serde_json::Value::deserialize(d)?;
    let serde_json::Value::Array(rows) = value else { return Ok(Vec::new()) };
    rows.into_iter().map(|v| serde_json::from_value(v).map_err(serde::de::Error::custom)).collect()
}

#[derive(Deserialize)]
struct KeyRow {
    game: Option<Game>,
}

#[derive(Deserialize)]
struct Game {
    id: i64,
    title: String,
    #[serde(default)]
    cover_url: Option<String>,
    #[serde(default)]
    classification: Option<String>,
}

/// Une page lue : les jeux gardés et le nombre d'entrées brutes de la page
/// (pour ne pas confondre « page pleine d'assets » et « page vide »).
#[derive(Debug, PartialEq)]
pub struct PageRead {
    pub games: Vec<Owned>,
    pub raw: usize,
}

/// Lit une page de l'API itch.io et en extrait les jeux (pas les assets ni les bandes-son).
pub fn parse_page(body: &str) -> Result<PageRead, String> {
    let page: Page = serde_json::from_str(body).map_err(|_| "Réponse itch.io illisible".to_string())?;
    if !page.errors.is_empty() {
        let low = page.errors.join(" ").to_lowercase();
        let refused = ["api key", "credential", "unauthorized", "forbidden", "not authorized", "expired"].iter().any(|w| low.contains(w));
        return Err(if refused { "Clé itch.io refusée".to_string() } else { "itch.io a refusé la demande".to_string() });
    }
    let raw = page.owned_keys.len();
    let mut out: Vec<Owned> = Vec::new();
    for row in page.owned_keys {
        let Some(g) = row.game else { continue };
        if g.classification.as_deref().is_some_and(|c| c != "game") || g.title.trim().is_empty() {
            continue;
        }
        let id = g.id.to_string();
        if out.iter().any(|o| o.id == id) {
            continue;
        }
        out.push(Owned { id, name: g.title.trim().to_string(), cover: g.cover_url });
    }
    Ok(PageRead { games: out, raw })
}

fn get_page(key: &str, page: u32) -> Result<String, String> {
    let url = format!("https://api.itch.io/profile/owned-keys?page={page}&per_page={PER_PAGE}");
    let mut r = crate::meta::agent().get(&url).header("Authorization", &format!("Bearer {key}")).call().map_err(|e| match e {
        ureq::Error::StatusCode(401 | 403) => "Clé itch.io refusée".to_string(),
        _ => "itch.io ne répond pas (connexion Internet ?)".to_string(),
    })?;
    r.body_mut().read_to_string().map_err(|_| "Réponse itch.io illisible".to_string())
}

/// Toute la bibliothèque possédée (toutes les pages), sans doublons.
pub fn fetch_owned(key: &str) -> Result<Vec<Owned>, String> {
    let mut all: Vec<Owned> = Vec::new();
    for page in 1..=MAX_PAGES {
        let read = parse_page(&get_page(key, page)?)?;
        // Une page sans entrée brute est la fin de la liste : une page pleine
        // d'assets (aucun jeu retenu) ne doit pas arrêter la lecture.
        if read.raw == 0 {
            break;
        }
        for o in read.games {
            if !all.iter().any(|x| x.id == o.id) {
                all.push(o);
            }
        }
    }
    Ok(all)
}

/// Enregistre les jeux possédés dans la bibliothèque et leurs jaquettes.
/// Renvoie (nouveaux jeux, total possédé lu).
pub fn store(conn: &mut Connection, owned: &[Owned]) -> Result<usize, String> {
    // Un jeu déjà détecté installé (même nom) ne doit pas créer de doublon.
    let installed: std::collections::HashSet<String> = conn
        .prepare("SELECT g.norm FROM game_sources s JOIN games g ON g.id = s.game_id WHERE s.store = 'itch.io' AND s.installed = 1")
        .and_then(|mut st| st.query_map([], |r| r.get::<_, String>(0))?.collect())
        .map_err(|e| e.to_string())?;
    let pairs: Vec<(String, String)> =
        owned.iter().filter(|o| !installed.contains(&crate::db::normalize(&o.name))).map(|o| (o.id.clone(), o.name.clone())).collect();
    let added = crate::scan::sync_owned(conn, "itch.io", &pairs).map_err(|e| e.to_string())?;
    for o in owned {
        let Some(cover) = &o.cover else { continue };
        let app = format!("itch:{}", o.id);
        let _ = conn.execute("INSERT OR IGNORE INTO epic_meta (app) VALUES (?1)", [&app]);
        let _ =
            conn.execute("UPDATE epic_meta SET tall = coalesce(tall, ?2), wide = coalesce(wide, ?2) WHERE app = ?1", params![app, cover]);
    }
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cles_valides() {
        assert!(valid_key(&"a".repeat(32)));
        assert!(!valid_key("court"));
        assert!(!valid_key(&"a b".repeat(10)));
    }

    #[test]
    fn page_itch_lue() {
        let body = r#"{"page":1,"per_page":50,"owned_keys":[
            {"game":{"id":3,"title":"X-Moon","cover_url":"https://img.itch.zone/x.png","classification":"game"}},
            {"game":{"id":4,"title":"Asset Pack","classification":"assets"}},
            {"game":{"id":3,"title":"X-Moon doublon","classification":"game"}},
            {"game":null}
        ]}"#;
        let read = parse_page(body).unwrap();
        assert_eq!(read.raw, 4);
        let rows = &read.games;
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, "3");
        assert_eq!(rows[0].name, "X-Moon");
        assert_eq!(rows[0].cover.as_deref(), Some("https://img.itch.zone/x.png"));
        assert!(parse_page("pas du json").is_err());
        let empty = parse_page(r#"{"owned_keys":[]}"#).unwrap();
        assert!(empty.games.is_empty());
        assert_eq!(empty.raw, 0);
        // Page pleine d'assets : aucune entrée retenue, mais la page n'est pas vide.
        let assets = parse_page(r#"{"owned_keys":[{"game":{"id":4,"title":"Pack","classification":"assets"}}]}"#).unwrap();
        assert!(assets.games.is_empty());
        assert_eq!(assets.raw, 1);
    }

    #[test]
    fn page_vide_en_objet_et_erreurs() {
        // L'API renvoie un objet vide au lieu d'une liste dès qu'il n'y a plus rien.
        for body in [r#"{"page":2,"per_page":500,"owned_keys":{}}"#, r#"{"owned_keys":[]}"#, r#"{"owned_keys":null}"#, r#"{}"#] {
            let read = parse_page(body).unwrap_or_else(|e| panic!("{body} : {e}"));
            assert!(read.games.is_empty(), "{body}");
            assert_eq!(read.raw, 0, "{body}");
        }
        assert_eq!(parse_page(r#"{"errors":["invalid API key"]}"#).unwrap_err(), "Clé itch.io refusée");
        assert_eq!(parse_page(r#"{"errors":["unauthorized"]}"#).unwrap_err(), "Clé itch.io refusée");
        assert_eq!(parse_page(r#"{"errors":["something else"]}"#).unwrap_err(), "itch.io a refusé la demande");
        let none = parse_page(r#"{"errors":{},"owned_keys":[]}"#).unwrap();
        assert_eq!(none.raw, 0);
    }

    #[test]
    fn cle_itch_stockee_chiffree_puis_effacee() {
        let conn = rusqlite::Connection::open_in_memory().unwrap();
        conn.execute_batch(crate::db::SCHEMA).unwrap();
        assert!(get_key(&conn).is_none());
        set_key(&conn, "abcdefghijklmnopqrstuvwxyz012345").unwrap();
        let raw: String = conn.query_row("SELECT v FROM settings WHERE k = 'itch_api_key'", [], |r| r.get(0)).unwrap();
        assert!(raw.starts_with("dpapi:"));
        assert!(!raw.contains("abcdefghijklmnop"));
        assert_eq!(get_key(&conn).as_deref(), Some("abcdefghijklmnopqrstuvwxyz012345"));
        clear_key(&conn).unwrap();
        assert!(get_key(&conn).is_none());
        let left: i64 = conn.query_row("SELECT count(*) FROM settings WHERE k = 'itch_api_key'", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
    }
}
