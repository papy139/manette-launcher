//! Infos Steam (description, captures, bande-annonce) : API publique `appdetails`,
//! avec un cache SQLite de 7 jours et une requête toutes les 1,5 s au plus.

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const CACHE_SECS: i64 = 7 * 86400;

/// Ce que le front reçoit pour la fiche d'un jeu.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamMeta {
    pub desc: String,
    pub dev: String,
    pub date: String,
    pub metacritic: Option<u32>,
    pub shots: Vec<String>,
    pub trailer: Option<String>,
    pub controller: Option<String>, // "full" | "partial"
}

/// Retire les balises HTML et décode les entités (&amp;, &#39;...), en un seul passage.
fn clean_html(s: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    let mut rest = s;
    while let Some(c) = rest.chars().next() {
        if in_tag {
            in_tag = c != '>';
        } else if c == '<' {
            in_tag = true;
        } else if c == '&' {
            // entité : on cherche le « ; » dans les 10 caractères qui suivent
            let end = rest.char_indices().take(10).find(|(_, ch)| *ch == ';').map(|(i, _)| i);
            let decoded = end.and_then(|e| match &rest[1..e] {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                "nbsp" => Some(' '),
                n => n.strip_prefix('#').and_then(|n| n.parse::<u32>().ok()).and_then(char::from_u32),
            });
            if let (Some(ch), Some(e)) = (decoded, end) {
                out.push(ch);
                rest = &rest[e + 1..];
                continue;
            }
            out.push('&');
        } else {
            out.push(c);
        }
        rest = &rest[c.len_utf8()..];
    }
    out.trim().to_string()
}

/// Extrait ce qui nous intéresse de la réponse `appdetails`. `None` si Steam
/// répond `success: false` ou si le JSON est invalide.
pub fn parse_appdetails(appid: &str, body: &str) -> Option<SteamMeta> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let entry = v.get(appid)?;
    if entry.get("success")?.as_bool() != Some(true) {
        return None;
    }
    let d = entry.get("data")?;
    let text = |k: &str| d.get(k).and_then(|x| x.as_str()).map(clean_html).unwrap_or_default();
    let shots = d["screenshots"].as_array().map_or(vec![], |a| {
        a.iter().filter_map(|s| s["path_full"].as_str()).take(6).map(String::from).collect()
    });
    // Bande-annonce : le premier film dont le nom contient « railer », sinon le premier.
    let movies = d["movies"].as_array().map(|m| m.as_slice()).unwrap_or(&[]);
    let hls = |m: &serde_json::Value| m["hls_h264"].as_str().map(String::from);
    let trailer = movies
        .iter()
        .find(|m| m["name"].as_str().is_some_and(|n| n.contains("railer")))
        .and_then(hls)
        .or_else(|| movies.first().and_then(hls));
    // Catégories Steam : 28 = manette complète, 18 = manette partielle.
    let has = |id: i64| d["categories"].as_array().is_some_and(|c| c.iter().any(|x| x["id"].as_i64() == Some(id)));
    let controller = if has(28) {
        Some("full".to_string())
    } else if has(18) {
        Some("partial".to_string())
    } else {
        None
    };
    Some(SteamMeta {
        desc: text("short_description"),
        dev: d["developers"].as_array().map_or(String::new(), |a| {
            a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", ")
        }),
        date: d["release_date"]["date"].as_str().unwrap_or_default().to_string(),
        metacritic: d["metacritic"]["score"].as_u64().map(|s| s as u32),
        shots,
        trailer,
        controller,
    })
}

/// Entrée de cache valide (moins de 7 jours), sinon `None`.
pub fn cache_get(conn: &Connection, appid: &str, now: i64) -> Option<SteamMeta> {
    let (json, at): (String, i64) = conn
        .query_row("SELECT json, fetched_at FROM steam_meta WHERE appid = ?1", [appid], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()
        .ok()??;
    if now - at > CACHE_SECS {
        return None;
    }
    serde_json::from_str(&json).ok()
}

pub fn cache_put(conn: &Connection, appid: &str, meta: &SteamMeta, now: i64) {
    let Ok(json) = serde_json::to_string(meta) else { return };
    // Le cache n'est qu'un confort : une erreur d'écriture est ignorée.
    let _ = conn.execute(
        "INSERT OR REPLACE INTO steam_meta (appid, json, fetched_at) VALUES (?1, ?2, ?3)",
        params![appid, json, now],
    );
}

/// Instant de la dernière requête, pour espacer les appels de 1,5 s.
static LAST_REQUEST: Mutex<Option<Instant>> = Mutex::new(None);

/// GET sur le magasin Steam, au plus une requête toutes les 1,5 s (toutes fonctions confondues).
fn get(url: &str) -> Option<String> {
    {
        let mut last = LAST_REQUEST.lock().ok()?;
        if let Some(t) = *last {
            if let Some(wait) = Duration::from_millis(1500).checked_sub(t.elapsed()) {
                std::thread::sleep(wait);
            }
        }
        *last = Some(Instant::now());
    }
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .into();
    agent.get(url).call().ok()?.body_mut().read_to_string().ok()
}

/// Appel réseau bloquant. Toute erreur (hors ligne, 429, JSON) donne `None`.
pub fn fetch(appid: &str) -> Option<SteamMeta> {
    let body = get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&l=french"))?;
    parse_appdetails(appid, &body)
}

/// Images d'un jeu dont l'adresse n'est pas la classique (jeux récents : dossier au nom de hachage,
/// vieux jeux : `portrait.png`…). Renvoie, par appid, les URL complètes de `library_capsule`,
/// `header` et `library_hero` (celles que Steam connaît).
pub fn parse_assets(json: &str) -> HashMap<String, HashMap<String, String>> {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    let mut out = HashMap::new();
    for it in v["response"]["store_items"].as_array().into_iter().flatten() {
        let (Some(appid), Some(fmt)) = (it["appid"].as_u64(), it["assets"]["asset_url_format"].as_str()) else { continue };
        let urls: HashMap<String, String> = ["library_capsule", "header", "library_hero"]
            .iter()
            .filter_map(|k| {
                let file = it["assets"][*k].as_str()?;
                Some((k.to_string(), format!("https://shared.akamai.steamstatic.com/store_item_assets/{}", fmt.replace("${FILENAME}", file))))
            })
            .collect();
        out.insert(appid.to_string(), urls);
    }
    out
}

/// Demande les adresses des images de plusieurs jeux à la fois (API publique, sans clé).
pub fn fetch_assets(appids: &[String]) -> HashMap<String, HashMap<String, String>> {
    let ids: Vec<String> = appids.iter().map(|a| format!(r#"{{"appid":{a}}}"#)).collect();
    let input = format!(
        r#"{{"ids":[{}],"context":{{"language":"french","country_code":"FR"}},"data_request":{{"include_assets":true}}}}"#,
        ids.join(",")
    );
    let enc: String = input.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(10))).build().into();
    let url = format!("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json={enc}");
    agent.get(&url).call().ok().and_then(|mut r| r.body_mut().read_to_string().ok()).map(|b| parse_assets(&b)).unwrap_or_default()
}

#[derive(Deserialize)]
struct Search {
    items: Vec<SearchItem>,
}
#[derive(Deserialize)]
struct SearchItem {
    id: u32,
    name: String,
}

/// Dans une réponse de `storesearch`, l'appid dont le nom normalisé est exactement `name`.
/// `None` : JSON illisible ; `Some(None)` : aucun jeu de ce nom.
pub fn parse_search(json: &str, name: &str) -> Option<Option<String>> {
    let s: Search = serde_json::from_str(json).ok()?;
    let want = crate::db::normalize(name);
    Some(s.items.into_iter().find(|i| !want.is_empty() && crate::db::normalize(&i.name) == want).map(|i| i.id.to_string()))
}

/// Cherche sur le magasin Steam le jeu du même nom (pour la jaquette d'un jeu Epic, etc.).
/// `None` = échec réseau (à retenter plus tard), `Some(None)` = absent de Steam.
pub fn search_appid(name: &str) -> Option<Option<String>> {
    let term: String = name.chars().filter(|c| c.is_alphanumeric() || *c == ' ').collect();
    let mut url = String::from("https://store.steampowered.com/api/storesearch/?l=french&cc=FR&term=");
    // encodage minimal : on n'a gardé que lettres, chiffres et espaces
    for c in term.trim().chars() {
        if c == ' ' { url.push_str("%20") } else if c.is_ascii() { url.push(c) } else { url.push_str(&c.to_string().bytes().map(|b| format!("%{b:02X}")).collect::<String>()) }
    }
    parse_search(&get(&url)?, name)
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    /// Réponse `appdetails` réduite aux champs utilisés.
    fn sample(categories: &str) -> String {
        format!(
            r#"{{"620":{{"success":true,"data":{{
            "short_description":"Un <b>jeu</b> de puzzle &amp; d&#39;humour.<br>Fin.",
            "developers":["Valve","Autre"],
            "release_date":{{"coming_soon":false,"date":"10 avr. 2011"}},
            "metacritic":{{"score":95}},
            "screenshots":[{s}],
            "movies":[
              {{"name":"Gameplay","hls_h264":"https://v/gameplay.m3u8"}},
              {{"name":"Launch Trailer","hls_h264":"https://v/trailer.m3u8"}}],
            "categories":[{categories}]
            }}}}}}"#,
            s = (1..=8).map(|i| format!(r#"{{"path_full":"https://s/{i}.jpg"}}"#)).collect::<Vec<_>>().join(",")
        )
    }

    #[test]
    fn parse_basic() {
        let m = parse_appdetails("620", &sample(r#"{"id":2},{"id":28}"#)).unwrap();
        assert_eq!(m.desc, "Un jeu de puzzle & d'humour.Fin.");
        assert_eq!(m.dev, "Valve, Autre");
        assert_eq!(m.date, "10 avr. 2011");
        assert_eq!(m.metacritic, Some(95));
        assert_eq!(m.shots.len(), 6);
        assert_eq!(m.shots[0], "https://s/1.jpg");
        assert_eq!(m.trailer.as_deref(), Some("https://v/trailer.m3u8"));
        assert_eq!(m.controller.as_deref(), Some("full"));
    }

    #[test]
    fn controller_partial_and_none() {
        let m = parse_appdetails("620", &sample(r#"{"id":18}"#)).unwrap();
        assert_eq!(m.controller.as_deref(), Some("partial"));
        let m = parse_appdetails("620", &sample(r#"{"id":2}"#)).unwrap();
        assert_eq!(m.controller, None);
    }

    #[test]
    fn trailer_falls_back_to_first_movie() {
        let body = r#"{"1":{"success":true,"data":{"movies":[{"name":"Gameplay","hls_h264":"https://v/a.m3u8"}]}}}"#;
        let m = parse_appdetails("1", body).unwrap();
        assert_eq!(m.trailer.as_deref(), Some("https://v/a.m3u8"));
    }

    #[test]
    fn failure_is_none() {
        assert!(parse_appdetails("620", r#"{"620":{"success":false}}"#).is_none());
        assert!(parse_appdetails("620", "pas du json").is_none());
    }

    #[test]
    fn assets_give_full_urls() {
        let json = r#"{"response":{"store_items":[
            {"appid":2694490,"assets":{"asset_url_format":"steam/apps/2694490/${FILENAME}?t=1","library_capsule":"c7c5/library_capsule.jpg","header":"4de5/header.jpg"}},
            {"id":480,"success":15}]}}"#;
        let a = parse_assets(json);
        assert_eq!(a.len(), 1);
        assert_eq!(a["2694490"]["library_capsule"], "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2694490/c7c5/library_capsule.jpg?t=1");
        assert!(!a["2694490"].contains_key("library_hero"));
        assert!(parse_assets("pas du json").is_empty());
    }

    #[test]
    fn search_keeps_only_the_exact_same_name() {
        let json = r#"{"total":2,"items":[{"type":"app","name":"Alba: A Wildlife Adventure Soundtrack","id":1},
            {"type":"app","name":"Alba: A Wildlife Adventure","id":1337010}]}"#;
        assert_eq!(parse_search(json, "Alba - A Wildlife Adventure"), Some(Some("1337010".into())));
        assert_eq!(parse_search(json, "Alba"), Some(None)); // un nom proche ne suffit pas
        assert_eq!(parse_search(r#"{"total":0,"items":[]}"#, "Fortnite"), Some(None));
        assert_eq!(parse_search("pas du json", "Fortnite"), None);
    }

    #[test]
    fn cache_roundtrip_and_expiry() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(crate::db::SCHEMA).unwrap();
        let m = parse_appdetails("620", &sample("")).unwrap();
        assert!(cache_get(&conn, "620", 1000).is_none());
        cache_put(&conn, "620", &m, 1000);
        let back = cache_get(&conn, "620", 1000 + 6 * 86400).unwrap();
        assert_eq!(back.desc, m.desc);
        assert!(cache_get(&conn, "620", 1000 + 8 * 86400).is_none());
    }
}
