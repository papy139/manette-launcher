use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const CACHE_SECS: i64 = 7 * 86400;

/// Échec d'un fournisseur. Un échec transitoire ne doit pas être mémorisé comme une
/// absence de donnée, sinon la fiche n'est retentée qu'après un mois, voire jamais.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FetchError {
    /// Réseau, DNS, timeout : le fournisseur n'a pas répondu.
    Transport,
    /// Statut HTTP non exploitable (429, 5xx, 401…).
    Status(u16),
    /// Réponse reçue mais illisible (JSON invalide, champ attendu absent).
    Parse,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamMeta {
    pub desc: String,
    pub dev: String,
    pub date: String,
    pub metacritic: Option<u32>,
    pub shots: Vec<String>,
    pub trailer: Option<String>,
    pub controller: Option<String>,
    #[serde(default)]
    pub genres: Vec<String>,
    #[serde(default)]
    pub storage: Option<u64>,
}

pub fn storage_of(req: &str) -> Option<u64> {
    let text = clean_html(req).to_lowercase();
    let at = ["storage", "stockage", "hard drive", "hard disk", "espace disque", "disque dur", "espace libre"]
        .iter()
        .filter_map(|k| text.find(k).map(|i| i + k.len()))
        .min()?;
    let rest: String = text[at..].chars().take(60).collect();
    let start = rest.find(|c: char| c.is_ascii_digit())?;
    let num: String = rest[start..].chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',').collect();
    let value: f64 = num.replace(',', ".").trim_end_matches('.').parse().ok()?;
    let unit = rest[start + num.len()..].trim_start();
    let mult = if unit.starts_with("tb") || unit.starts_with("to") {
        1u64 << 40
    } else if unit.starts_with("gb") || unit.starts_with("go") || unit.starts_with("gib") {
        1u64 << 30
    } else if unit.starts_with("mb") || unit.starts_with("mo") || unit.starts_with("mib") {
        1u64 << 20
    } else {
        return None;
    };
    Some((value * mult as f64) as u64).filter(|&b| b >= 1 << 20)
}

fn clean_html(s: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    let mut rest = s;
    while let Some(c) = rest.chars().next() {
        if in_tag {
            in_tag = c != '>';
        } else if c == '<' {
            in_tag = true;
            let tag = |t: &str| rest.get(..t.len()).is_some_and(|r| r.eq_ignore_ascii_case(t));
            if (tag("<br") || tag("</p>")) && !out.ends_with(char::is_whitespace) {
                out.push(' ');
            }
        } else if c == '&' {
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

pub fn parse_appdetails(appid: &str, body: &str) -> Option<SteamMeta> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let entry = v.get(appid)?;
    if entry.get("success")?.as_bool() != Some(true) {
        return None;
    }
    let d = entry.get("data")?;
    let text = |k: &str| d.get(k).and_then(|x| x.as_str()).map(clean_html).unwrap_or_default();
    let steam_cdn = |u: &&str| {
        u.strip_prefix("https://").and_then(|r| r.split(['/', '?', '#']).next()).is_some_and(|h| h.ends_with(".steamstatic.com"))
            && !u.contains(['"', '\\', '(', ')'])
    };
    let shots = d["screenshots"]
        .as_array()
        .map_or(vec![], |a| a.iter().filter_map(|s| s["path_full"].as_str()).filter(steam_cdn).take(6).map(String::from).collect());
    let movies = d["movies"].as_array().map(|m| m.as_slice()).unwrap_or(&[]);
    let hls = |m: &serde_json::Value| m["hls_h264"].as_str().filter(steam_cdn).map(String::from);
    let trailer = movies
        .iter()
        .find(|m| m["name"].as_str().is_some_and(|n| n.contains("railer")))
        .and_then(hls)
        .or_else(|| movies.first().and_then(hls));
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
        dev: d["developers"].as_array().map_or(String::new(), |a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", ")),
        date: d["release_date"]["date"].as_str().unwrap_or_default().to_string(),
        metacritic: d["metacritic"]["score"].as_u64().map(|s| s as u32),
        shots,
        trailer,
        controller,
        genres: d["genres"].as_array().map_or(vec![], |a| a.iter().filter_map(|x| x["description"].as_str()).map(String::from).collect()),
        storage: d["pc_requirements"]["minimum"].as_str().and_then(storage_of),
    })
}

pub fn cache_get(conn: &Connection, appid: &str, now: i64) -> Option<SteamMeta> {
    let (json, at): (String, i64) = conn
        .query_row("SELECT json, fetched_at FROM steam_meta WHERE appid = ?1", [appid], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional()
        .ok()??;
    if now - at > CACHE_SECS {
        return None;
    }
    serde_json::from_str(&json).ok()
}

pub fn cache_put(conn: &Connection, appid: &str, meta: &SteamMeta, now: i64) {
    let Ok(json) = serde_json::to_string(meta) else { return };
    let _ = conn.execute("INSERT OR REPLACE INTO steam_meta (appid, json, fetched_at) VALUES (?1, ?2, ?3)", params![appid, json, now]);
}

static LAST_REQUEST: Mutex<Option<Instant>> = Mutex::new(None);

fn get_checked(url: &str) -> Result<String, FetchError> {
    {
        let mut last = LAST_REQUEST.lock().map_err(|_| FetchError::Transport)?;
        if let Some(t) = *last
            && let Some(wait) = Duration::from_millis(1500).checked_sub(t.elapsed())
        {
            std::thread::sleep(wait);
        }
        *last = Some(Instant::now());
    }
    fetch_plain_checked(url)
}

fn get(url: &str) -> Option<String> {
    get_checked(url).ok()
}

pub fn fetch(appid: &str, lang: &str) -> Result<Option<SteamMeta>, String> {
    let body = get(&format!(
        "https://store.steampowered.com/api/appdetails?appids={appid}&l={lang}&cc={}",
        if lang == "french" { "fr" } else { "us" }
    ))
    .ok_or("Steam injoignable")?;
    Ok(parse_appdetails(appid, &body))
}

pub fn parse_assets(json: &str) -> HashMap<String, HashMap<String, String>> {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    let mut out = HashMap::new();
    for it in v["response"]["store_items"].as_array().into_iter().flatten() {
        let (Some(appid), Some(fmt)) = (it["appid"].as_u64(), it["assets"]["asset_url_format"].as_str()) else { continue };
        let urls: HashMap<String, String> = ["library_capsule", "header", "library_hero"]
            .iter()
            .filter_map(|k| {
                let file = it["assets"][*k].as_str()?;
                Some((
                    k.to_string(),
                    format!("https://shared.akamai.steamstatic.com/store_item_assets/{}", fmt.replace("${FILENAME}", file)),
                ))
            })
            .collect();
        out.insert(appid.to_string(), urls);
    }
    out
}

fn fetch_plain_checked(url: &str) -> Result<String, FetchError> {
    let mut r = agent().get(url).call().map_err(fetch_error)?;
    r.body_mut().read_to_string().map_err(fetch_error)
}

fn fetch_plain(url: &str) -> Option<String> {
    fetch_plain_checked(url).ok()
}

/// Un timeout, une erreur DNS/connexion ou une lecture interrompue sont des échecs
/// transitoires ; seul un statut HTTP porte une information exploitable.
fn fetch_error(e: ureq::Error) -> FetchError {
    match e {
        ureq::Error::StatusCode(code) => FetchError::Status(code),
        _ => FetchError::Transport,
    }
}

pub fn parse_translation(body: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let out: String = v[0].as_array()?.iter().filter_map(|p| p[0].as_str()).collect();
    Some(out.trim().to_string()).filter(|s| !s.is_empty())
}

pub fn translate(text: &str, to: &str) -> Option<String> {
    parse_translation(&fetch_plain(&format!(
        "https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl={to}&dt=t&q={}",
        enc(text)
    ))?)
}

fn get_items(appids: &[String], request: &str) -> Option<String> {
    let ids: Vec<String> = appids.iter().filter_map(|a| a.parse::<u32>().ok()).map(|a| format!(r#"{{"appid":{a}}}"#)).collect();
    if ids.is_empty() {
        return None;
    }
    let input = format!(r#"{{"ids":[{}],"context":{{"language":"french","country_code":"FR"}},"data_request":{request}}}"#, ids.join(","));
    fetch_plain(&format!("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json={}", enc(&input)))
}

pub fn fetch_assets(appids: &[String]) -> HashMap<String, HashMap<String, String>> {
    get_items(appids, r#"{"include_assets":true}"#).map(|b| parse_assets(&b)).unwrap_or_default()
}

pub struct SteamInfo {
    pub tags: String,
    pub modes: String,
    pub controller: u8,
    pub descriptors: String,
    pub rev_pct: Option<i64>,
    pub rev_count: Option<i64>,
    pub rev_score: Option<i64>,
}

static TAG_NAMES: Mutex<Option<std::sync::Arc<HashMap<u64, String>>>> = Mutex::new(None);

fn tag_names() -> Option<std::sync::Arc<HashMap<u64, String>>> {
    if let Some(m) = TAG_NAMES.lock().ok()?.as_ref() {
        return Some(m.clone());
    }
    let v: serde_json::Value =
        serde_json::from_str(&fetch_plain("https://api.steampowered.com/IStoreService/GetTagList/v1/?language=french")?).ok()?;
    let m: std::sync::Arc<HashMap<u64, String>> = v["response"]["tags"]
        .as_array()?
        .iter()
        .filter_map(|t| Some((t["tagid"].as_u64()?, t["name"].as_str()?.to_string())))
        .collect::<HashMap<_, _>>()
        .into();
    *TAG_NAMES.lock().ok()? = Some(m.clone());
    Some(m)
}

pub fn parse_info(json: &str, names: &HashMap<u64, String>) -> Option<HashMap<String, SteamInfo>> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let mut out = HashMap::new();
    for it in v["response"]["store_items"].as_array()? {
        let Some(appid) = it["appid"].as_u64() else { continue };
        if it["success"].as_u64() != Some(1) {
            continue;
        }
        let ids: Vec<u64> = it["tagids"].as_array().into_iter().flatten().filter_map(|t| t.as_u64()).collect();
        let tags: Vec<&str> = ids.iter().filter_map(|t| names.get(t).map(|n| n.as_str())).collect();
        let pads: Vec<u64> =
            it["categories"]["controller_categoryids"].as_array().into_iter().flatten().filter_map(|c| c.as_u64()).collect();
        let tagged = |list: &[u64]| list.iter().any(|t| ids.contains(t));
        let controller = if !pads.contains(&28) && !pads.contains(&18) || tagged(&[11123, 1674]) {
            0
        } else if tagged(&[1676, 1723, 1670, 4364, 4328, 220585, 379975, 615955, 1754]) {
            1
        } else if tagged(&[699, 1644, 1100687, 4102, 1743, 1625, 5379, 5395, 3877, 4158, 1646, 29482, 4758]) {
            3
        } else {
            1
        };
        let players: Vec<u64> =
            it["categories"]["supported_player_categoryids"].as_array().into_iter().flatten().filter_map(|c| c.as_u64()).collect();
        let has = |ids: &[u64]| ids.iter().any(|i| players.contains(i));
        let modes: String = [
            ("S", has(&[2])),
            ("L", has(&[39]) || has(&[24]) && has(&[9])),
            ("O", has(&[38]) || has(&[9]) && !has(&[24, 39])),
            ("P", has(&[37]) || has(&[24]) && has(&[49])),
            ("V", has(&[36]) || has(&[49]) && !has(&[24, 37])),
        ]
        .iter()
        .filter(|(_, on)| *on)
        .map(|(m, _)| *m)
        .collect();
        let rev = &it["reviews"]["summary_filtered"];
        out.insert(
            appid.to_string(),
            SteamInfo {
                tags: tags.join(","),
                modes,
                controller,
                descriptors: it["content_descriptorids"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .filter_map(|d| d.as_u64())
                    .map(|d| d.to_string())
                    .collect::<Vec<_>>()
                    .join(","),
                rev_pct: rev["percent_positive"].as_i64(),
                rev_count: rev["review_count"].as_i64(),
                rev_score: rev["review_score"].as_i64(),
            },
        );
    }
    Some(out)
}

pub fn fetch_info(appids: &[String]) -> Option<HashMap<String, SteamInfo>> {
    let names = tag_names()?;
    let body = get_items(appids, r#"{"include_tag_count":12,"include_basic_info":true,"include_reviews":true}"#)?;
    parse_info(&body, &names)
}

#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct FreeGame {
    pub store: &'static str,
    pub title: String,
    pub slug: String,
    pub wide: Option<String>,
    pub tall: Option<String>,
    pub from: String,
    pub until: String,
    pub now: bool,
    pub dlc: bool,
    pub owned: bool,
    pub base: Option<String>,
    pub base_id: Option<String>,
    pub base_owned: bool,
    pub desc: String,
    pub appid: Option<String>,
    #[serde(skip)]
    pub ns: String,
    #[serde(skip)]
    pub items: Vec<String>,
}

pub fn parse_epic_free(json: &str) -> Option<Vec<FreeGame>> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let mut out = vec![];
    for e in v["data"]["Catalog"]["searchStore"]["elements"].as_array()? {
        let offer = |key: &str| {
            e["promotions"][key]
                .as_array()
                .into_iter()
                .flatten()
                .flat_map(|g| g["promotionalOffers"].as_array().into_iter().flatten())
                .find(|o| o["discountSetting"]["discountPercentage"].as_i64() == Some(0))
                .cloned()
        };
        let (o, now) = match (offer("promotionalOffers"), offer("upcomingPromotionalOffers")) {
            (Some(o), _) => (o, true),
            (None, Some(o)) => (o, false),
            _ => continue,
        };
        let slug = e["catalogNs"]["mappings"]
            .as_array()
            .and_then(|m| m.first())
            .and_then(|m| m["pageSlug"].as_str())
            .or_else(|| e["productSlug"].as_str())
            .map(|s| s.trim_end_matches("/home"))
            .filter(|s| s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))
            .unwrap_or("")
            .to_string();
        let img = |t: &str| {
            e["keyImages"].as_array().and_then(|a| a.iter().find(|i| i["type"] == t)).and_then(|i| i["url"].as_str()).map(String::from)
        };
        let Some(title) = e["title"].as_str() else { continue };
        out.push(FreeGame {
            store: "Epic",
            title: title.to_string(),
            slug,
            wide: img("OfferImageWide"),
            tall: img("OfferImageTall"),
            from: o["startDate"].as_str().unwrap_or_default().to_string(),
            until: o["endDate"].as_str().unwrap_or_default().to_string(),
            now,
            dlc: matches!(e["offerType"].as_str(), Some("ADD_ON" | "DLC")),
            desc: e["description"].as_str().unwrap_or_default().trim().to_string(),
            ns: e["namespace"].as_str().unwrap_or_default().to_string(),
            items: e["items"].as_array().into_iter().flatten().filter_map(|i| i["id"].as_str().map(String::from)).collect(),
            ..Default::default()
        });
    }
    Some(out)
}

pub fn parse_steam_free(json: &str, dlc: bool) -> Option<Vec<FreeGame>> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    Some(
        v["items"]
            .as_array()?
            .iter()
            .filter_map(|it| {
                let logo = it["logo"].as_str()?;
                let rest = &logo[logo.find("/apps/")? + 6..];
                let appid: String = rest.chars().take_while(char::is_ascii_digit).collect();
                (!appid.is_empty()).then(|| FreeGame {
                    store: "Steam",
                    title: it["name"].as_str().unwrap_or_default().to_string(),
                    slug: appid,
                    wide: None,
                    tall: None,
                    from: String::new(),
                    until: String::new(),
                    now: true,
                    dlc,
                    ..Default::default()
                })
            })
            .collect(),
    )
}

pub fn steam_base(appid: &str) -> Option<(String, String)> {
    let v: serde_json::Value =
        serde_json::from_str(&get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&filters=basic"))?).ok()?;
    let g = &v[appid]["data"]["fullgame"];
    Some((g["appid"].as_str()?.to_string(), g["name"].as_str()?.to_string()))
}

pub fn steam_free() -> Option<Vec<FreeGame>> {
    let url =
        |cat: u32| format!("https://store.steampowered.com/search/results/?maxprice=free&specials=1&category1={cat}&json=1&cc=FR&l=french");
    let mut all = parse_steam_free(&fetch_plain(&url(998))?, false)?;
    all.extend(fetch_plain(&url(21)).and_then(|j| parse_steam_free(&j, true)).unwrap_or_default());
    Some(all)
}

#[derive(Default, Debug, PartialEq, Clone)]
pub struct XboxArt {
    pub tall: Option<String>,
    pub wide: Option<String>,
    pub about: Option<String>,
    pub genre: Option<&'static str>,
    pub rev_pct: Option<i64>,
    pub rev_count: Option<i64>,
}

const XBOX_GENRES: [(&str, &str); 17] = [
    ("Action & adventure", "Action et aventure"),
    ("Shooter", "Tir"),
    ("Role playing", "RPG"),
    ("Strategy", "Stratégie"),
    ("Simulation", "Simulation"),
    ("Sports", "Sport"),
    ("Racing & flying", "Course"),
    ("Puzzle & trivia", "Casse-tête"),
    ("Platformer", "Plateforme"),
    ("Fighting", "Combat"),
    ("Family & kids", "Famille"),
    ("Card & board", "Jeu de cartes"),
    ("Music", "Rythme"),
    ("Multi-Player Online Battle Arena", "MOBA"),
    ("Classics", "Arcade"),
    ("Educational", "Éducatif"),
    ("Word", "Jeu de société"),
];

pub fn review_score(pct: i64, count: i64) -> Option<i64> {
    Some(match (pct, count) {
        (_, c) if c < 10 => return None,
        (p, c) if p >= 95 && c >= 500 => 9,
        (p, c) if p >= 80 && c >= 50 => 8,
        (p, _) if p >= 80 => 7,
        (p, _) if p >= 70 => 6,
        (p, _) if p >= 40 => 5,
        (p, _) if p >= 20 => 4,
        (_, c) if c >= 500 => 1,
        (_, c) if c >= 50 => 2,
        _ => 3,
    })
}

pub fn parse_xbox_catalog(json: &str) -> Option<XboxArt> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let p = &v["Products"][0];
    let l = &p["LocalizedProperties"][0];
    if l.is_null() {
        return None;
    }
    let img = |purpose: &str| {
        l["Images"]
            .as_array()
            .and_then(|a| a.iter().find(|i| i["ImagePurpose"] == purpose))
            .and_then(|i| i["Uri"].as_str())
            .map(|u| if u.starts_with("//") { format!("https:{u}") } else { u.to_string() })
    };
    let text = |k: &str| l[k].as_str().map(str::trim).filter(|s| !s.is_empty());
    let about = text("ShortDescription").or_else(|| text("ProductDescription")).map(|s| s.chars().take(700).collect());
    let category = p["Properties"]["Category"].as_str().unwrap_or_default();
    let usage = p["MarketProperties"][0]["UsageData"].as_array().and_then(|a| a.iter().find(|u| u["AggregateTimeSpan"] == "AllTime"));
    let stars = usage.and_then(|u| u["AverageRating"].as_f64());
    Some(XboxArt {
        tall: img("Poster").or_else(|| img("BoxArt")),
        wide: img("SuperHeroArt").or_else(|| img("Screenshot")),
        about,
        genre: XBOX_GENRES.iter().find(|(k, _)| k.eq_ignore_ascii_case(category)).map(|(_, v)| *v),
        rev_pct: stars.map(|s| ((s - 1.0) / 4.0 * 100.0).round().clamp(0.0, 100.0) as i64),
        rev_count: usage.and_then(|u| u["RatingCount"].as_i64()),
    })
}

pub fn xbox_catalog(family: &str, english: bool) -> Option<Option<XboxArt>> {
    let (market, lang) = market(english);
    let body = fetch_plain(&format!(
        "https://displaycatalog.mp.microsoft.com/v7.0/products/lookUp?alternateId=PackageFamilyName&value={family}&market={market}&languages={lang}&fieldsTemplate=details"
    ))?;
    Some(parse_xbox_catalog(&body))
}

pub fn epic_free() -> Option<Vec<FreeGame>> {
    parse_epic_free(&fetch_plain(
        "https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=fr&country=FR&allowCountries=FR",
    )?)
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

const EDITIONS: [&str; 22] = [
    "gameoftheyearedition",
    "gameoftheyear",
    "gotyedition",
    "goty",
    "definitiveedition",
    "completeedition",
    "digitaldeluxeedition",
    "deluxeedition",
    "ultimateedition",
    "standardedition",
    "enhancededition",
    "specialedition",
    "goldedition",
    "premiumedition",
    "anniversaryedition",
    "directorscut",
    "enhanced",
    "complete",
    "legacy",
    "edition",
    "pcedition",
    "windowsedition",
];

pub fn core_name(name: &str) -> String {
    let mut s = crate::db::normalize(name);
    while let Some(x) = EDITIONS.iter().find(|x| s.len() > x.len() && s.ends_with(*x)) {
        s.truncate(s.len() - x.len());
    }
    s
}

fn search_term(name: &str) -> String {
    let core = core_name(name);
    let mut words: Vec<String> =
        name.split_whitespace().map(|w| w.chars().filter(|c| c.is_alphanumeric()).collect::<String>()).filter(|w| !w.is_empty()).collect();
    let all = words.join(" ");
    while !words.is_empty() && crate::db::normalize(&words.concat()) != core {
        words.pop();
    }
    if words.is_empty() { all } else { words.join(" ") }
}

pub fn parse_search(json: &str, name: &str) -> Option<Option<String>> {
    let s: Search = serde_json::from_str(json).ok()?;
    let want = core_name(name);
    Some(s.items.into_iter().find(|i| !want.is_empty() && core_name(&i.name) == want).map(|i| i.id.to_string()))
}

pub(crate) fn enc(s: &str) -> String {
    s.trim()
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect()
}

fn search_json_checked(term: &str) -> Result<String, FetchError> {
    get_checked(&format!("https://store.steampowered.com/api/storesearch/?l=english&cc=FR&term={}", enc(term)))
}

fn search_json(term: &str) -> Option<String> {
    search_json_checked(term).ok()
}

fn market(english: bool) -> (&'static str, &'static str) {
    if english { ("US", "en-US") } else { ("FR", "fr-FR") }
}

pub fn parse_ms_search(json: &str) -> Vec<(String, String)> {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    v["Results"]
        .as_array()
        .into_iter()
        .flatten()
        .flat_map(|r| r["Products"].as_array().into_iter().flatten())
        .filter(|p| p["Type"] == "Game")
        .filter_map(|p| Some((format!("ms:{}", p["ProductId"].as_str()?), p["Title"].as_str()?.to_string())))
        .take(3)
        .collect()
}

pub fn ms_search(name: &str, english: bool) -> Vec<(String, String)> {
    let (m, l) = market(english);
    fetch_plain(&format!("https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market={m}&languages={l}&query={}&productFamilyNames=Games", enc(name)))
        .map_or_else(Vec::new, |b| parse_ms_search(&b))
}

pub struct WikiPage {
    pub title: String,
    pub extract: Option<String>,
    pub image: Option<(String, u64, u64)>,
}

pub fn parse_wiki(json: &str, english: bool) -> Vec<WikiPage> {
    let v: serde_json::Value = serde_json::from_str(json).unwrap_or_default();
    let (game, series) = if english { ("video game", "series") } else { ("jeu vidéo", "série") };
    let mut pages: Vec<&serde_json::Value> = v["query"]["pages"].as_object().into_iter().flat_map(|o| o.values()).collect();
    pages.sort_by_key(|p| p["index"].as_i64().unwrap_or(0));
    pages
        .into_iter()
        .filter(|p| {
            p["description"].as_str().is_some_and(|d| {
                let d = d.to_lowercase();
                d.contains(game) && !d.contains(series)
            })
        })
        .filter_map(|p| {
            Some(WikiPage {
                title: p["title"].as_str()?.to_string(),
                extract: p["extract"].as_str().map(|s| s.trim().chars().take(700).collect::<String>()).filter(|s| !s.is_empty()),
                image: p["original"]["source"]
                    .as_str()
                    .map(|s| (s.to_string(), p["original"]["width"].as_u64().unwrap_or(0), p["original"]["height"].as_u64().unwrap_or(0))),
            })
        })
        .collect()
}

fn wiki(query: &str, english: bool) -> Vec<WikiPage> {
    let url = format!(
        "https://{}.wikipedia.org/w/api.php?action=query&format=json&prop=description%7Cextracts%7Cpageimages&exintro=1&explaintext=1&exlimit=max&piprop=original&{query}",
        if english { "en" } else { "fr" }
    );
    agent()
        .get(&url)
        .header("User-Agent", concat!("ManetteLauncher/", env!("CARGO_PKG_VERSION")))
        .call()
        .ok()
        .and_then(|mut r| r.body_mut().read_to_string().ok())
        .map_or_else(Vec::new, |b| parse_wiki(&b, english))
}

pub fn wiki_search(name: &str, english: bool) -> Vec<(String, String)> {
    let term = format!("{name} {}", if english { "video game" } else { "jeu vidéo" });
    let want = name.trim().to_lowercase();
    let mut pages = wiki(&format!("generator=search&gsrlimit=6&gsrsearch={}", enc(&term)), english);
    pages.sort_by_key(|p| !p.title.to_lowercase().contains(&want));
    pages.into_iter().take(3).map(|p| (format!("wiki:{}", p.title), p.title)).collect()
}

static IGDB_TOKEN: Mutex<Option<String>> = Mutex::new(None);

const IGDB_GENRES: [(&str, &str); 17] = [
    ("Shooter", "Tir"),
    ("Platform", "Plateforme"),
    ("Role-playing (RPG)", "RPG"),
    ("Strategy", "Stratégie"),
    ("Real Time Strategy (RTS)", "Stratégie"),
    ("Turn-based strategy (TBS)", "Stratégie"),
    ("Tactical", "Stratégie"),
    ("Simulator", "Simulation"),
    ("Sport", "Sport"),
    ("Racing", "Course"),
    ("Puzzle", "Casse-tête"),
    ("Fighting", "Combat"),
    ("Hack and slash/Beat 'em up", "Combat"),
    ("Music", "Rythme"),
    ("MOBA", "MOBA"),
    ("Card & Board Game", "Jeu de cartes"),
    ("Adventure", "Action et aventure"),
];

static AGENT: std::sync::LazyLock<ureq::Agent> = std::sync::LazyLock::new(|| {
    ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).https_only(true).max_redirects(3).build().into()
});

pub(crate) fn agent() -> ureq::Agent {
    AGENT.clone()
}

fn igdb_token(id: &str, secret: &str) -> Result<String, FetchError> {
    let form = [("client_id", id), ("client_secret", secret), ("grant_type", "client_credentials")];
    let mut r = agent().post("https://id.twitch.tv/oauth2/token").send_form(form).map_err(fetch_error)?;
    let body = r.body_mut().read_to_string().map_err(fetch_error)?;
    let v: serde_json::Value = serde_json::from_str(&body).map_err(|_| FetchError::Parse)?;
    v["access_token"].as_str().map(String::from).ok_or(FetchError::Parse)
}

pub fn igdb_check(id: &str, secret: &str) -> bool {
    let token = igdb_token(id, secret).ok();
    let ok = token.is_some();
    if let Ok(mut t) = IGDB_TOKEN.lock() {
        *t = token;
    }
    ok
}

/// Oublie le jeton IGDB en cache (après effacement des clés).
pub fn igdb_forget_token() {
    if let Ok(mut t) = IGDB_TOKEN.lock() {
        *t = None;
    }
}

/// Renvoie la réponse JSON d'IGDB. Une panne (réseau, 429/5xx, timeout) remonte en
/// `Err` : l'appelant ne doit pas la confondre avec « aucun jeu trouvé ».
fn igdb(id: &str, secret: &str, query: &str) -> Result<serde_json::Value, FetchError> {
    for _ in 0..2 {
        let token = {
            let mut t = IGDB_TOKEN.lock().map_err(|_| FetchError::Transport)?;
            if t.is_none() {
                *t = Some(igdb_token(id, secret)?);
            }
            t.clone().ok_or(FetchError::Parse)?
        };
        match agent()
            .post("https://api.igdb.com/v4/games")
            .header("Client-ID", id)
            .header("Authorization", &format!("Bearer {token}"))
            .send(query)
        {
            Ok(mut r) => {
                let body = r.body_mut().read_to_string().map_err(fetch_error)?;
                return serde_json::from_str(&body).map_err(|_| FetchError::Parse);
            }
            Err(ureq::Error::StatusCode(401)) => *IGDB_TOKEN.lock().map_err(|_| FetchError::Transport)? = None,
            Err(e) => return Err(fetch_error(e)),
        }
    }
    Err(FetchError::Status(401))
}

fn igdb_search_checked(id: &str, secret: &str, name: &str) -> Result<Vec<(String, String)>, FetchError> {
    let q = format!("search \"{}\"; fields name; where version_parent = null; limit 3;", name.replace(['"', '\\'], ""));
    let v = igdb(id, secret, &q)?;
    let games = v.as_array().ok_or(FetchError::Parse)?;
    Ok(games.iter().filter_map(|g| Some((format!("igdb:{}", g["id"].as_u64()?), g["name"].as_str()?.to_string()))).collect())
}

pub fn igdb_search(id: &str, secret: &str, name: &str) -> Vec<(String, String)> {
    igdb_search_checked(id, secret, name).unwrap_or_default()
}

pub fn parse_igdb_game(v: &serde_json::Value) -> Option<XboxArt> {
    let g = &v[0];
    if g.is_null() {
        return None;
    }
    let img = |size: &str, id: Option<&str>| id.map(|i| format!("https://images.igdb.com/igdb/image/upload/t_{size}/{i}.jpg"));
    let first = |k: &str| g[k][0]["image_id"].as_str();
    Some(XboxArt {
        tall: img("cover_big_2x", g["cover"]["image_id"].as_str()),
        wide: img("1080p", first("artworks").or(first("screenshots"))),
        about: g["summary"].as_str().map(|s| s.trim().chars().take(700).collect()),
        genre: g["genres"]
            .as_array()
            .into_iter()
            .flatten()
            .find_map(|x| IGDB_GENRES.iter().find(|(k, _)| x["name"] == *k).map(|(_, v)| *v)),
        rev_pct: g["total_rating"].as_f64().map(|r| r.round() as i64),
        rev_count: g["total_rating_count"].as_i64(),
    })
}

pub fn igdb_steam(v: &serde_json::Value) -> Option<String> {
    ["websites", "external_games"]
        .iter()
        .flat_map(|k| v[0][*k].as_array().into_iter().flatten())
        .filter_map(|w| w["url"].as_str()?.split("store.steampowered.com/app/").nth(1))
        .map(|r| r.chars().take_while(char::is_ascii_digit).collect::<String>())
        .find(|a| !a.is_empty())
}

fn igdb_meta_checked(id: &str, secret: &str, game: &str) -> Result<Option<(XboxArt, Option<String>)>, FetchError> {
    let game: u64 = game.parse().map_err(|_| FetchError::Parse)?;
    let v = igdb(
        id,
        secret,
        &format!(
            "fields summary,cover.image_id,artworks.image_id,screenshots.image_id,genres.name,total_rating,total_rating_count,websites.url,external_games.url; where id = {game};"
        ),
    )?;
    Ok(parse_igdb_game(&v).map(|art| (art, igdb_steam(&v))))
}

pub fn igdb_meta(id: &str, secret: &str, game: &str) -> Option<(XboxArt, Option<String>)> {
    igdb_meta_checked(id, secret, game).ok().flatten()
}

/// `Err` signale une panne à retenter ; `Ok(None)` une absence confirmée (aucun jeu
/// IGDB ne correspond exactement au nom).
pub fn igdb_exact(id: &str, secret: &str, name: &str) -> Result<Option<(String, XboxArt, Option<String>)>, FetchError> {
    let want = core_name(name);
    let Some((key, _)) = igdb_search_checked(id, secret, name)?.into_iter().find(|(_, n)| !want.is_empty() && core_name(n) == want) else {
        return Ok(None);
    };
    let Some(game) = key.strip_prefix("igdb:") else { return Ok(None) };
    let Some((art, steam)) = igdb_meta_checked(id, secret, game)? else { return Ok(None) };
    Ok(Some((key, art, steam)))
}

pub fn store_meta(id: &str, english: bool) -> Option<XboxArt> {
    if let Some(ms) = id.strip_prefix("ms:") {
        let (m, l) = market(english);
        return parse_xbox_catalog(&fetch_plain(&format!(
            "https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds={}&market={m}&languages={l}&fieldsTemplate=details",
            enc(ms)
        ))?);
    }
    let p = wiki(&format!("titles={}", enc(id.strip_prefix("wiki:")?)), english).into_iter().next()?;
    let (tall, wide) = match p.image {
        Some((u, w, h)) if h > w => (Some(u), None),
        Some((u, _, _)) => (None, Some(u)),
        None => (None, None),
    };
    Some(XboxArt { tall, wide, about: p.extract, genre: None, rev_pct: None, rev_count: None })
}

/// Comme `search_appid`, mais distingue une panne (`Err`) d'une absence de
/// correspondance exacte (`Ok(None)`) : une panne ne doit pas invalider un lot.
pub(crate) fn search_appid_checked(name: &str) -> Result<Option<String>, FetchError> {
    parse_search(&search_json_checked(&search_term(name))?, name).ok_or(FetchError::Parse)
}

pub fn search_appid(name: &str) -> Option<Option<String>> {
    search_appid_checked(name).ok()
}

pub fn search_list(name: &str) -> Vec<(String, String)> {
    let Some(s) = search_json(name).and_then(|j| serde_json::from_str::<Search>(&j).ok()) else { return Vec::new() };
    s.items.into_iter().take(4).map(|i| (i.id.to_string(), i.name)).collect()
}

#[cfg(test)]
mod info_tests {
    use super::*;

    #[test]
    fn info_tags_and_controller() {
        let names = HashMap::from([(1663, "FPS".to_string()), (19, "Action".to_string())]);
        let body = r#"{"response":{"store_items":[
            {"appid":730,"success":1,"tagids":[1663,19,999],"categories":{"controller_categoryids":[18],"supported_player_categoryids":[2,1,49,36,9,38]}},
            {"appid":620,"success":1,"tagids":[],"categories":{"controller_categoryids":[28,18],"supported_player_categoryids":[2,1,9,38,39,24]}},
            {"appid":570,"success":1,"categories":{"supported_player_categoryids":[1,9]}},
            {"appid":1,"success":1},
            {"appid":2,"success":2}
        ]}}"#;
        let m = parse_info(body, &names).unwrap();
        assert!(parse_info("<html>", &names).is_none());
        assert!(parse_info("{}", &names).is_none());
        assert_eq!((m["730"].tags.as_str(), m["730"].controller), ("FPS,Action", 1));
        assert_eq!(m["620"].controller, 1);
        assert_eq!((m["730"].modes.as_str(), m["620"].modes.as_str(), m["1"].modes.as_str()), ("SOV", "SLO", ""));
        assert_eq!(m["570"].modes, "O");
        assert_eq!((m["1"].tags.as_str(), m["1"].controller), ("", 0));
        assert!(!m.contains_key("2"));
    }

    #[test]
    fn controller_level_follows_support_and_genre() {
        let pad = |tags: &str, cats: &str| {
            let body = format!(
                r#"{{"response":{{"store_items":[{{"appid":1,"success":1,"tagids":[{tags}],"categories":{{"controller_categoryids":[{cats}]}}}}]}}}}"#
            );
            parse_info(&body, &HashMap::new()).unwrap()["1"].controller
        };
        assert_eq!(pad("599,1644,3968,699", "55,57,18"), 3);
        assert_eq!(pad("1743,19", "28"), 3);
        assert_eq!(pad("1663,19", "28,57,59"), 1);
        assert_eq!(pad("15564,113,599,701", "28,55"), 1);
        assert_eq!(pad("15564,113", "28"), 1);
        assert_eq!(pad("9,1676,699", "28"), 1);
        assert_eq!(pad("220585", "18"), 1);
        assert_eq!(pad("699", ""), 0);
        assert_eq!(pad("11123,699", "28"), 0);
        assert_eq!(pad("7481", "18"), 1);
        assert_eq!(pad("", ""), 0);
    }

    #[test]
    fn igdb_game() {
        let v: serde_json::Value = serde_json::from_str(
            r#"[{"id":1,"summary":" Un jeu ","cover":{"image_id":"co1"},"screenshots":[{"image_id":"sc1"}],
            "genres":[{"name":"Indie"},{"name":"Platform"}],"total_rating":84.6,"total_rating_count":120}]"#,
        )
        .unwrap();
        let a = parse_igdb_game(&v).unwrap();
        assert_eq!(a.tall.as_deref(), Some("https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co1.jpg"));
        assert_eq!(a.wide.as_deref(), Some("https://images.igdb.com/igdb/image/upload/t_1080p/sc1.jpg"));
        assert_eq!((a.about.as_deref(), a.genre, a.rev_pct, a.rev_count), (Some("Un jeu"), Some("Plateforme"), Some(85), Some(120)));
        assert!(parse_igdb_game(&serde_json::json!([])).is_none());
        assert_eq!(igdb_steam(&serde_json::json!([{"websites":[{"url":"https://x.com"},{"url":"https://store.steampowered.com/app/367520/Hollow_Knight/"}]}])).as_deref(), Some("367520"));
        assert_eq!(igdb_steam(&v), None);
    }

    #[test]
    fn other_store_search() {
        let ms = r#"{"Results":[{"Products":[{"ProductId":"A1","Type":"Game","Title":"Rayman"}]},{"Products":[{"ProductId":"B2","Type":"Durable","Title":"DLC"}]}]}"#;
        assert_eq!(parse_ms_search(ms), vec![("ms:A1".to_string(), "Rayman".to_string())]);
        assert!(parse_ms_search("<html>").is_empty());
        let wk = r#"{"query":{"pages":{"9":{"index":2,"title":"Rayman 2","description":"jeu vidéo de 1999","extract":" Un jeu. ","original":{"source":"u","width":280,"height":357}},
            "5":{"index":1,"title":"Rayman (série de jeux vidéo)","description":"série de jeux vidéo"},"7":{"index":3,"title":"Rayman (personnage)","description":"personnage"}}}}"#;
        let p = parse_wiki(wk, false);
        assert_eq!(p.len(), 1);
        assert_eq!(
            (p[0].title.as_str(), p[0].extract.as_deref(), p[0].image.as_ref().map(|i| i.2)),
            ("Rayman 2", Some("Un jeu."), Some(357))
        );
    }

    #[test]
    fn xbox_catalog_art() {
        let json = r#"{"Products":[{"LocalizedProperties":[{"ProductTitle":"Roblox","ShortDescription":" Jeux ","Images":[
            {"ImagePurpose":"Logo","Uri":"//a/logo"},{"ImagePurpose":"BoxArt","Uri":"//a/box"},{"ImagePurpose":"SuperHeroArt","Uri":"//a/hero"}]}],
            "Properties":{"Category":"Action & adventure"},
            "MarketProperties":[{"UsageData":[{"AggregateTimeSpan":"7Days","AverageRating":2.0,"RatingCount":5},{"AggregateTimeSpan":"AllTime","AverageRating":4.0,"RatingCount":616179}]}]}]}"#;
        let a = parse_xbox_catalog(json).unwrap();
        assert_eq!(
            (a.tall.as_deref(), a.wide.as_deref(), a.about.as_deref()),
            (Some("https://a/box"), Some("https://a/hero"), Some("Jeux"))
        );
        assert_eq!((a.genre, a.rev_pct, a.rev_count), (Some("Action et aventure"), Some(75), Some(616179)));
        assert_eq!(
            (review_score(75, 616179), review_score(96, 600), review_score(90, 5), review_score(10, 800)),
            (Some(6), Some(9), None, Some(1))
        );
        assert_eq!(parse_xbox_catalog(r#"{"Products":[]}"#), None);
    }

    #[test]
    fn epic_free_games() {
        let json = r#"{"data":{"Catalog":{"searchStore":{"elements":[
          {"title":"Libre","catalogNs":{"mappings":[{"pageSlug":"libre-1"}]},"keyImages":[{"type":"OfferImageWide","url":"https://cdn1.epicgames.com/w.jpg"}],
           "promotions":{"promotionalOffers":[{"promotionalOffers":[{"startDate":"A","endDate":"B","discountSetting":{"discountPercentage":0}}]}],"upcomingPromotionalOffers":[]}},
          {"title":"Promo","catalogNs":{"mappings":[]},"productSlug":"promo/home","keyImages":[],
           "promotions":{"promotionalOffers":[{"promotionalOffers":[{"startDate":"A","endDate":"B","discountSetting":{"discountPercentage":70}}]}],"upcomingPromotionalOffers":[]}},
          {"title":"Bientot","catalogNs":{"mappings":null},"productSlug":"bientot/home","keyImages":[],
           "promotions":{"promotionalOffers":[],"upcomingPromotionalOffers":[{"promotionalOffers":[{"startDate":"C","endDate":"D","discountSetting":{"discountPercentage":0}}]}]}},
          {"title":"Mystere","catalogNs":{"mappings":[]},"productSlug":"[]","keyImages":[],
           "promotions":{"promotionalOffers":[],"upcomingPromotionalOffers":[{"promotionalOffers":[{"startDate":"C","endDate":"D","discountSetting":{"discountPercentage":0}}]}]}},
          {"title":"Sans promo","promotions":null}
        ]}}}}"#;
        let f = parse_epic_free(json).unwrap();
        let got: Vec<_> = f.iter().map(|g| (g.title.as_str(), g.slug.as_str(), g.now)).collect();
        assert_eq!(got, vec![("Libre", "libre-1", true), ("Bientot", "bientot", false), ("Mystere", "", false)]);
        assert_eq!(f[0].wide.as_deref(), Some("https://cdn1.epicgames.com/w.jpg"));
        let s = parse_steam_free(r#"{"desc":"","items":[{"name":"Jeu","logo":"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/701160/b7/capsule.jpg"},{"name":"Sans","logo":"x"}]}"#, false).unwrap();
        assert_eq!(s.iter().map(|g| (g.store, g.slug.as_str())).collect::<Vec<_>>(), vec![("Steam", "701160")]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn transient_failures_keep_their_cause() {
        assert_eq!(fetch_error(ureq::Error::StatusCode(429)), FetchError::Status(429));
        assert_eq!(fetch_error(ureq::Error::StatusCode(503)), FetchError::Status(503));
        assert_eq!(fetch_error(ureq::Error::HostNotFound), FetchError::Transport);
        assert_eq!(fetch_error(ureq::Error::ConnectionFailed), FetchError::Transport);
    }

    #[test]
    fn translation_is_joined() {
        let body = r#"[[["Un jeu de cartes. ","A card game. ",null],["Joue seul.","Play alone.",null]],null,"en"]"#;
        assert_eq!(parse_translation(body).as_deref(), Some("Un jeu de cartes. Joue seul."));
        assert!(parse_translation("[[],null]").is_none());
        assert!(parse_translation("pas du json").is_none());
    }

    #[test]
    fn storage_from_requirements() {
        assert_eq!(storage_of("<strong>Storage:</strong> 50 GB available space"), Some(50 << 30));
        assert_eq!(
            storage_of("<strong>Espace disque :</strong> 1,5 GB d'espace disque disponible"),
            Some((1.5 * (1u64 << 30) as f64) as u64)
        );
        assert_eq!(storage_of("Stockage : 500 MB d'espace disque disponible"), Some(500 << 20));
        assert_eq!(storage_of("Memory: 8 GB RAM"), None);
    }
    use rusqlite::Connection;

    fn sample(categories: &str) -> String {
        format!(
            r#"{{"620":{{"success":true,"data":{{
            "short_description":"Un <b>jeu</b> de puzzle &amp; d&#39;humour.<br>Fin.",
            "developers":["Valve","Autre"],
            "release_date":{{"coming_soon":false,"date":"10 avr. 2011"}},
            "metacritic":{{"score":95}},
            "screenshots":[{s}],
            "movies":[
              {{"name":"Gameplay","hls_h264":"https://video.akamai.steamstatic.com/gameplay.m3u8"}},
              {{"name":"Launch Trailer","hls_h264":"https://video.akamai.steamstatic.com/trailer.m3u8"}}],
            "categories":[{categories}]
            }}}}}}"#,
            s = (1..=8)
                .map(|i| format!(r#"{{"path_full":"https://shared.akamai.steamstatic.com/{i}.jpg"}}"#))
                .collect::<Vec<_>>()
                .join(",")
        )
    }

    #[test]
    fn parse_basic() {
        let m = parse_appdetails("620", &sample(r#"{"id":2},{"id":28}"#)).unwrap();
        assert_eq!(m.desc, "Un jeu de puzzle & d'humour. Fin.");
        assert_eq!(m.dev, "Valve, Autre");
        assert_eq!(m.date, "10 avr. 2011");
        assert_eq!(m.metacritic, Some(95));
        assert_eq!(m.shots.len(), 6);
        assert_eq!(m.shots[0], "https://shared.akamai.steamstatic.com/1.jpg");
        assert_eq!(m.trailer.as_deref(), Some("https://video.akamai.steamstatic.com/trailer.m3u8"));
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
        let body =
            r#"{"1":{"success":true,"data":{"movies":[{"name":"Gameplay","hls_h264":"https://video.akamai.steamstatic.com/a.m3u8"}]}}}"#;
        let m = parse_appdetails("1", body).unwrap();
        assert_eq!(m.trailer.as_deref(), Some("https://video.akamai.steamstatic.com/a.m3u8"));
        let evil = r#"{"1":{"success":true,"data":{"movies":[{"name":"Trailer","hls_h264":"https://evil.com/a.m3u8"}],"screenshots":[{"path_full":"http://shared.akamai.steamstatic.com/1.jpg"},{"path_full":"https://x.steamstatic.com.evil.com/2.jpg"},{"path_full":"https://evil.com#.steamstatic.com/4.jpg"},{"path_full":"https://evil.com?.steamstatic.com/5.jpg"},{"path_full":"https://shared.akamai.steamstatic.com/3.jpg\") url(\"x"}]}}}"#;
        let m = parse_appdetails("1", evil).unwrap();
        assert_eq!(m.trailer, None);
        assert!(m.shots.is_empty());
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
        assert_eq!(
            a["2694490"]["library_capsule"],
            "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/2694490/c7c5/library_capsule.jpg?t=1"
        );
        assert!(!a["2694490"].contains_key("library_hero"));
        assert!(parse_assets("pas du json").is_empty());
    }

    #[test]
    fn search_keeps_only_the_exact_same_name() {
        let json = r#"{"total":2,"items":[{"type":"app","name":"Alba: A Wildlife Adventure Soundtrack","id":1},
            {"type":"app","name":"Alba: A Wildlife Adventure","id":1337010}]}"#;
        assert_eq!(parse_search(json, "Alba - A Wildlife Adventure"), Some(Some("1337010".into())));
        assert_eq!(parse_search(json, "Alba"), Some(None));
        assert_eq!(parse_search(r#"{"total":0,"items":[]}"#, "Fortnite"), Some(None));
        assert_eq!(parse_search("pas du json", "Fortnite"), None);
        let json = r#"{"items":[{"name":"CONTROL Resonant","id":1},{"name":"CONTROL Ultimate Edition","id":870780},
            {"name":"Dishonored","id":205100},{"name":"Dishonored GOTY","id":31292},{"name":"DEATH STRANDING DIRECTOR'S CUT","id":1850570}]}"#;
        assert_eq!(parse_search(json, "Control"), Some(Some("870780".into())));
        assert_eq!(parse_search(json, "Dishonored - Definitive Edition"), Some(Some("205100".into())));
        assert_eq!(parse_search(json, "Death Stranding"), Some(Some("1850570".into())));
        assert_eq!(search_term("Dragon Age: Inquisition \u{2013} Game of the Year Edition"), "Dragon Age Inquisition");
        assert_eq!(search_term("Grand Theft Auto V Enhanced"), "Grand Theft Auto V");
        assert_eq!(search_term("Snakebird Complete"), "Snakebird");
        assert_eq!(search_term("Fall Guys"), "Fall Guys");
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
