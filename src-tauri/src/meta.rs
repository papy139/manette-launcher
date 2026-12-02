
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

const CACHE_SECS: i64 = 7 * 86400;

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
    let shots = d["screenshots"].as_array().map_or(vec![], |a| {
        a.iter().filter_map(|s| s["path_full"].as_str()).take(6).map(String::from).collect()
    });
    let movies = d["movies"].as_array().map(|m| m.as_slice()).unwrap_or(&[]);
    let hls = |m: &serde_json::Value| m["hls_h264"].as_str().map(String::from);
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
        dev: d["developers"].as_array().map_or(String::new(), |a| {
            a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join(", ")
        }),
        date: d["release_date"]["date"].as_str().unwrap_or_default().to_string(),
        metacritic: d["metacritic"]["score"].as_u64().map(|s| s as u32),
        shots,
        trailer,
        controller,
        genres: d["genres"].as_array().map_or(vec![], |a| {
            a.iter().filter_map(|x| x["description"].as_str()).map(String::from).collect()
        }),
    })
}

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
    let _ = conn.execute(
        "INSERT OR REPLACE INTO steam_meta (appid, json, fetched_at) VALUES (?1, ?2, ?3)",
        params![appid, json, now],
    );
}

static LAST_REQUEST: Mutex<Option<Instant>> = Mutex::new(None);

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

pub fn fetch(appid: &str, lang: &str) -> Result<Option<SteamMeta>, String> {
    let body = get(&format!("https://store.steampowered.com/api/appdetails?appids={appid}&l={lang}")).ok_or("Steam injoignable")?;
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
                Some((k.to_string(), format!("https://shared.akamai.steamstatic.com/store_item_assets/{}", fmt.replace("${FILENAME}", file))))
            })
            .collect();
        out.insert(appid.to_string(), urls);
    }
    out
}

fn fetch_plain(url: &str) -> Option<String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(10))).build().into();
    agent.get(url).call().ok()?.body_mut().read_to_string().ok()
}

fn get_items(appids: &[String], request: &str) -> Option<String> {
    let ids: Vec<String> = appids.iter().map(|a| format!(r#"{{"appid":{a}}}"#)).collect();
    let input = format!(
        r#"{{"ids":[{}],"context":{{"language":"french","country_code":"FR"}},"data_request":{request}}}"#,
        ids.join(",")
    );
    let enc: String = input.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
    fetch_plain(&format!("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json={enc}"))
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

static TAG_NAMES: Mutex<Option<HashMap<u64, String>>> = Mutex::new(None);

fn tag_names() -> Option<HashMap<u64, String>> {
    if let Some(m) = TAG_NAMES.lock().ok()?.as_ref() {
        return Some(m.clone());
    }
    let v: serde_json::Value = serde_json::from_str(&fetch_plain("https://api.steampowered.com/IStoreService/GetTagList/v1/?language=french")?).ok()?;
    let m: HashMap<u64, String> = v["response"]["tags"]
        .as_array()?
        .iter()
        .filter_map(|t| Some((t["tagid"].as_u64()?, t["name"].as_str()?.to_string())))
        .collect();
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
        let tags: Vec<&str> = it["tagids"].as_array().into_iter().flatten().filter_map(|t| names.get(&t.as_u64()?).map(|n| n.as_str())).collect();
        let pads: Vec<u64> = it["categories"]["controller_categoryids"].as_array().into_iter().flatten().filter_map(|c| c.as_u64()).collect();
        let controller = if pads.contains(&28) { 3 } else if pads.contains(&18) { 1 } else { 0 };
        let players: Vec<u64> = it["categories"]["supported_player_categoryids"].as_array().into_iter().flatten().filter_map(|c| c.as_u64()).collect();
        let has = |ids: &[u64]| ids.iter().any(|i| players.contains(i));
        let modes: String = [("S", has(&[2])), ("L", has(&[39]) || has(&[24]) && has(&[9])), ("O", has(&[38]) || has(&[9]) && !has(&[24, 39])), ("P", has(&[37]) || has(&[24]) && has(&[49])), ("V", has(&[36]) || has(&[49]) && !has(&[24, 37]))]
            .iter()
            .filter(|(_, on)| *on)
            .map(|(m, _)| *m)
            .collect();
        let rev = &it["reviews"]["summary_filtered"];
        out.insert(appid.to_string(), SteamInfo {
            tags: tags.join(","),
            modes,
            controller,
            descriptors: it["content_descriptorids"].as_array().into_iter().flatten().filter_map(|d| d.as_u64()).map(|d| d.to_string()).collect::<Vec<_>>().join(","),
            rev_pct: rev["percent_positive"].as_i64(),
            rev_count: rev["review_count"].as_i64(),
            rev_score: rev["review_score"].as_i64(),
        });
    }
    Some(out)
}

pub fn fetch_info(appids: &[String]) -> Option<HashMap<String, SteamInfo>> {
    let names = tag_names()?;
    let body = get_items(appids, r#"{"include_tag_count":12,"include_basic_info":true,"include_reviews":true}"#)?;
    parse_info(&body, &names)
}

#[derive(Serialize, Debug)]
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
            .unwrap_or("")
            .trim_end_matches("/home")
            .to_string();
        let img = |t: &str| e["keyImages"].as_array().and_then(|a| a.iter().find(|i| i["type"] == t)).and_then(|i| i["url"].as_str()).map(String::from);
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
        });
    }
    Some(out)
}

pub fn parse_steam_free(json: &str) -> Option<Vec<FreeGame>> {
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
                })
            })
            .collect(),
    )
}

pub fn steam_free() -> Option<Vec<FreeGame>> {
    parse_steam_free(&fetch_plain("https://store.steampowered.com/search/results/?maxprice=free&specials=1&json=1&cc=FR&l=french")?)
}

#[derive(Default, Debug, PartialEq)]
pub struct XboxArt {
    pub tall: Option<String>,
    pub wide: Option<String>,
    pub about: Option<String>,
    pub genre: Option<&'static str>,
    pub rev_pct: Option<i64>,
    pub rev_count: Option<i64>,
}

const XBOX_GENRES: [(&str, &str); 17] = [
    ("Action & adventure", "Action et aventure"), ("Shooter", "Tir"), ("Role playing", "RPG"), ("Strategy", "Stratégie"),
    ("Simulation", "Simulation"), ("Sports", "Sport"), ("Racing & flying", "Course"), ("Puzzle & trivia", "Casse-tête"),
    ("Platformer", "Plateforme"), ("Fighting", "Combat"), ("Family & kids", "Famille"), ("Card & board", "Jeu de cartes"),
    ("Music", "Rythme"), ("Multi-Player Online Battle Arena", "MOBA"), ("Classics", "Arcade"), ("Educational", "Éducatif"),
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
        l["Images"].as_array().and_then(|a| a.iter().find(|i| i["ImagePurpose"] == purpose)).and_then(|i| i["Uri"].as_str()).map(|u| {
            if u.starts_with("//") { format!("https:{u}") } else { u.to_string() }
        })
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
    let (market, lang) = if english { ("US", "en-us") } else { ("FR", "fr-fr") };
    let body = fetch_plain(&format!(
        "https://displaycatalog.mp.microsoft.com/v7.0/products/lookUp?alternateId=PackageFamilyName&value={family}&market={market}&languages={lang}&fieldsTemplate=details"
    ))?;
    Some(parse_xbox_catalog(&body))
}

pub fn epic_free() -> Option<Vec<FreeGame>> {
    parse_epic_free(&fetch_plain("https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=fr&country=FR&allowCountries=FR")?)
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
    "gameoftheyearedition", "gameoftheyear", "gotyedition", "goty", "definitiveedition", "completeedition",
    "digitaldeluxeedition", "deluxeedition", "ultimateedition", "standardedition", "enhancededition", "specialedition",
    "goldedition", "premiumedition", "anniversaryedition", "directorscut", "enhanced", "complete", "legacy", "edition",
    "pcedition", "windowsedition",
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
    let mut words: Vec<String> = name.split_whitespace().map(|w| w.chars().filter(|c| c.is_alphanumeric()).collect::<String>()).filter(|w| !w.is_empty()).collect();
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

pub fn search_appid(name: &str) -> Option<Option<String>> {
    let term = search_term(name);
    let mut url = String::from("https://store.steampowered.com/api/storesearch/?l=english&cc=FR&term=");
    for c in term.trim().chars() {
        if c == ' ' { url.push_str("%20") } else if c.is_ascii() { url.push(c) } else { url.push_str(&c.to_string().bytes().map(|b| format!("%{b:02X}")).collect::<String>()) }
    }
    parse_search(&get(&url)?, name)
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
        assert_eq!(m["620"].controller, 3);
        assert_eq!((m["730"].modes.as_str(), m["620"].modes.as_str(), m["1"].modes.as_str()), ("SOV", "SLO", ""));
        assert_eq!(m["570"].modes, "O");
        assert_eq!((m["1"].tags.as_str(), m["1"].controller), ("", 0));
        assert!(!m.contains_key("2"));
    }

    #[test]
    fn xbox_catalog_art() {
        let json = r#"{"Products":[{"LocalizedProperties":[{"ProductTitle":"Roblox","ShortDescription":" Jeux ","Images":[
            {"ImagePurpose":"Logo","Uri":"//a/logo"},{"ImagePurpose":"BoxArt","Uri":"//a/box"},{"ImagePurpose":"SuperHeroArt","Uri":"//a/hero"}]}],
            "Properties":{"Category":"Action & adventure"},
            "MarketProperties":[{"UsageData":[{"AggregateTimeSpan":"7Days","AverageRating":2.0,"RatingCount":5},{"AggregateTimeSpan":"AllTime","AverageRating":4.0,"RatingCount":616179}]}]}]}"#;
        let a = parse_xbox_catalog(json).unwrap();
        assert_eq!((a.tall.as_deref(), a.wide.as_deref(), a.about.as_deref()), (Some("https://a/box"), Some("https://a/hero"), Some("Jeux")));
        assert_eq!((a.genre, a.rev_pct, a.rev_count), (Some("Action et aventure"), Some(75), Some(616179)));
        assert_eq!((review_score(75, 616179), review_score(96, 600), review_score(90, 5), review_score(10, 800)), (Some(6), Some(9), None, Some(1)));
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
          {"title":"Sans promo","promotions":null}
        ]}}}}"#;
        let f = parse_epic_free(json).unwrap();
        let got: Vec<_> = f.iter().map(|g| (g.title.as_str(), g.slug.as_str(), g.now)).collect();
        assert_eq!(got, vec![("Libre", "libre-1", true), ("Bientot", "bientot", false)]);
        assert_eq!(f[0].wide.as_deref(), Some("https://cdn1.epicgames.com/w.jpg"));
        let s = parse_steam_free(r#"{"desc":"","items":[{"name":"Jeu","logo":"https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/701160/b7/capsule.jpg"},{"name":"Sans","logo":"x"}]}"#).unwrap();
        assert_eq!(s.iter().map(|g| (g.store, g.slug.as_str())).collect::<Vec<_>>(), vec![("Steam", "701160")]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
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
