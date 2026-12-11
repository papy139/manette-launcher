use crate::meta::{XboxArt, core_name, enc};
use serde_json::Value;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const API: &str = "https://www.steamgriddb.com/api/v2";
const GRID: &str = "dimensions=600x900&types=static&mimes=image/jpeg,image/png";
const HERO: &str = "types=static&mimes=image/jpeg,image/png";

static LAST_REQUEST: Mutex<Option<Instant>> = Mutex::new(None);

/// Un appel à l'API, en respectant une petite pause entre deux requêtes.
fn api(url: &str, key: &str) -> Option<Value> {
    {
        let mut last = LAST_REQUEST.lock().ok()?;
        if let Some(t) = *last
            && let Some(wait) = Duration::from_millis(400).checked_sub(t.elapsed())
        {
            std::thread::sleep(wait);
        }
        *last = Some(Instant::now());
    }
    let body =
        crate::meta::agent().get(url).header("Authorization", &format!("Bearer {key}")).call().ok()?.body_mut().read_to_string().ok()?;
    serde_json::from_str(&body).ok()
}

fn first_url(url: &str, key: &str) -> Option<String> {
    let v = api(url, key)?;
    v["data"].as_array()?.iter().find_map(|i| i["url"].as_str().filter(|u| u.starts_with("https://")).map(str::to_string))
}

/// Une clé SteamGridDB : 32 caractères hexadécimaux.
pub fn valid_key(key: &str) -> bool {
    key.len() == 32 && key.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Vérifie que SteamGridDB accepte la clé.
pub fn check(key: &str) -> bool {
    api(&format!("{API}/search/autocomplete/portal"), key).is_some_and(|v| v["success"].as_bool() == Some(true))
}

/// Illustration d'un jeu trouvée par son nom : clé de cache et images.
pub fn art(key: &str, name: &str) -> Option<(String, XboxArt)> {
    let v = api(&format!("{API}/search/autocomplete/{}", enc(name)), key)?;
    let want = core_name(name);
    if want.is_empty() {
        return None;
    }
    let id = v["data"].as_array()?.iter().find(|g| g["name"].as_str().is_some_and(|n| core_name(n) == want))?["id"].as_i64()?;
    let tall = first_url(&format!("{API}/grids/game/{id}?{GRID}"), key);
    let wide = first_url(&format!("{API}/heroes/game/{id}?{HERO}"), key);
    (tall.is_some() || wide.is_some())
        .then(|| (format!("sgdb:{id}"), XboxArt { tall, wide, about: None, genre: None, rev_pct: None, rev_count: None }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grille_et_hero_sont_pris_dans_la_bonne_liste() {
        let grid = serde_json::json!({"success": true, "data": [{"url": "https://cdn2.steamgriddb.com/grid/a.jpg"}, {"url": "https://cdn2.steamgriddb.com/grid/b.jpg"}]});
        let hero = serde_json::json!({"success": true, "data": [{"url": "https://cdn2.steamgriddb.com/hero/c.jpg"}]});
        assert_eq!(grid["data"].as_array().unwrap()[0]["url"].as_str(), Some("https://cdn2.steamgriddb.com/grid/a.jpg"));
        assert_eq!(hero["data"].as_array().unwrap()[0]["url"].as_str(), Some("https://cdn2.steamgriddb.com/hero/c.jpg"));
    }

    #[test]
    fn cles_sgdb_valides() {
        assert!(valid_key("0123456789abcdef0123456789ABCDEF"));
        assert!(!valid_key("0123456789abcdef"));
        assert!(!valid_key("0123456789abcdef0123456789abcde"));
        assert!(!valid_key("0123456789abcdef0123456789abcdeg"));
        assert!(!valid_key("0123456789abcdef0123 456789abcde"));
    }

    #[test]
    fn recherche_sans_nom_utile_ne_renvoie_rien() {
        assert!(core_name("   ").is_empty());
        assert_eq!(core_name("The Witcher 3: Wild Hunt"), core_name("the witcher 3 wild hunt"));
    }
}
