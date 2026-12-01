use crate::scan::Played;
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use std::collections::HashMap;
use std::time::Duration;

const KEY: &str = "steam_api_key";

pub fn valid_key(k: &str) -> bool {
    k.len() == 32 && k.bytes().all(|b| b.is_ascii_hexdigit())
}

pub fn get_key(conn: &Connection) -> Option<String> {
    conn.query_row("SELECT v FROM settings WHERE k = ?1", [KEY], |r| r.get(0)).optional().ok().flatten()
}
pub fn set_key(conn: &Connection, key: &str) -> rusqlite::Result<()> {
    conn.execute("INSERT OR REPLACE INTO settings (k, v) VALUES (?1, ?2)", params![KEY, key]).map(|_| ())
}
pub fn clear_key(conn: &Connection) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM settings WHERE k = ?1", [KEY]).map(|_| ())
}

pub fn steam_id_from(loginusers: &str) -> Option<String> {
    let toks: Vec<&str> = loginusers.split('"').skip(1).step_by(2).collect();
    let is_id = |t: &&str| t.len() == 17 && t.starts_with("7656") && t.bytes().all(|b| b.is_ascii_digit());
    let mut current = None;
    for (i, t) in toks.iter().enumerate() {
        if is_id(t) {
            current = Some(*t);
        } else if t.eq_ignore_ascii_case("MostRecent") && toks.get(i + 1) == Some(&"1") && current.is_some() {
            return current.map(String::from);
        }
    }
    toks.iter().find(|t| is_id(t)).map(|t| t.to_string())
}

pub fn persona_from(loginusers: &str) -> Option<String> {
    let id = steam_id_from(loginusers)?;
    let toks: Vec<&str> = loginusers.split('"').skip(1).step_by(2).collect();
    let at = toks.iter().position(|t| *t == id)?;
    toks[at..].windows(2).find(|w| w[0].eq_ignore_ascii_case("PersonaName")).map(|w| w[1].to_string())
}

pub fn persona() -> Option<String> {
    let steam = steamlocate::SteamDir::locate().ok()?;
    persona_from(&std::fs::read_to_string(steam.path().join(r"config\loginusers.vdf")).ok()?)
}

pub fn steam_id() -> Option<String> {
    let steam = steamlocate::SteamDir::locate().ok()?;
    steam_id_from(&std::fs::read_to_string(steam.path().join(r"config\loginusers.vdf")).ok()?)
}

#[derive(Deserialize)]
struct Resp {
    response: Owned,
}
#[derive(Deserialize)]
struct Owned {
    #[serde(default)]
    games: Vec<OwnedGame>,
}
#[derive(Deserialize)]
struct OwnedGame {
    appid: u32,
    #[serde(default)]
    name: String,
    #[serde(default)]
    playtime_forever: i64,
    #[serde(default)]
    rtime_last_played: i64,
}

pub fn parse_owned(json: &str) -> Option<(Vec<Played>, HashMap<u32, (String, String)>)> {
    let r: Resp = serde_json::from_str(json).ok()?;
    let names = r.response.games.iter().filter(|g| !g.name.is_empty()).map(|g| (g.appid, (g.name.clone(), "game".to_string()))).collect();
    let played = r.response.games.into_iter().map(|g| Played { appid: g.appid, minutes: g.playtime_forever, last: g.rtime_last_played }).collect();
    Some((played, names))
}

pub fn fetch_owned(key: &str, steamid: &str) -> Result<(Vec<Played>, HashMap<u32, (String, String)>), String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(20))).build().into();
    let url = format!(
        "https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key={key}&steamid={steamid}&include_appinfo=1&include_played_free_games=1&format=json"
    );
    let body = match agent.get(&url).call() {
        Ok(mut r) => r.body_mut().read_to_string().map_err(|_| "Réponse de Steam illisible".to_string())?,
        Err(ureq::Error::StatusCode(401 | 403)) => return Err("Clé refusée par Steam".into()),
        Err(_) => return Err("Steam ne répond pas (connexion Internet ?)".into()),
    };
    let (played, names) = parse_owned(&body).ok_or("Réponse de Steam illisible")?;
    if played.is_empty() {
        return Err("Steam renvoie une liste vide : mettez « Détails des jeux » en public dans la confidentialité de votre profil Steam".into());
    }
    Ok((played, names))
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Ach {
    pub name: String,
    pub desc: String,
    pub icon: String,
    pub unlocked: i64,
}

#[derive(serde::Serialize, Debug, PartialEq)]
pub struct Achievements {
    pub total: usize,
    pub done: usize,
    pub recent: Vec<Ach>,
}

pub fn parse_achievements(player: &str, schema: &str) -> Option<Achievements> {
    let p: serde_json::Value = serde_json::from_str(player).ok()?;
    let s: serde_json::Value = serde_json::from_str(schema).unwrap_or_default();
    let list = p["playerstats"]["achievements"].as_array()?;
    let info: HashMap<&str, &serde_json::Value> = s["game"]["availableGameStats"]["achievements"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some((a["name"].as_str()?, a)))
        .collect();
    let mut done: Vec<Ach> = list
        .iter()
        .filter(|a| a["achieved"].as_i64() == Some(1))
        .filter_map(|a| {
            let api = a["apiname"].as_str()?;
            let i = info.get(api);
            Some(Ach {
                name: i.and_then(|i| i["displayName"].as_str()).or(a["name"].as_str()).unwrap_or(api).to_string(),
                desc: i.and_then(|i| i["description"].as_str()).or(a["description"].as_str()).unwrap_or("").to_string(),
                icon: i.and_then(|i| i["icon"].as_str()).filter(|u| u.starts_with("https://")).unwrap_or("").to_string(),
                unlocked: a["unlocktime"].as_i64().unwrap_or(0),
            })
        })
        .collect();
    let count = done.len();
    done.sort_by_key(|a| std::cmp::Reverse(a.unlocked));
    done.truncate(6);
    Some(Achievements { total: list.len(), done: count, recent: done })
}

pub fn fetch_achievements(key: &str, steamid: &str, appid: &str) -> Result<Achievements, String> {
    let agent: ureq::Agent = ureq::Agent::config_builder().timeout_global(Some(Duration::from_secs(15))).build().into();
    let get = |url: String| agent.get(&url).call().ok().and_then(|mut r| r.body_mut().read_to_string().ok());
    let player = get(format!("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?key={key}&steamid={steamid}&appid={appid}&l=french"))
        .ok_or("Succès indisponibles pour ce jeu")?;
    let schema = get(format!("https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key={key}&appid={appid}&l=french")).unwrap_or_default();
    parse_achievements(&player, &schema).ok_or_else(|| "Ce jeu n'a pas de succès".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn achievements_are_counted_with_recent_first() {
        let player = r#"{"playerstats":{"success":true,"achievements":[
            {"apiname":"A","achieved":1,"unlocktime":100},{"apiname":"B","achieved":0,"unlocktime":0},{"apiname":"C","achieved":1,"unlocktime":300}]}}"#;
        let schema = r#"{"game":{"availableGameStats":{"achievements":[
            {"name":"A","displayName":"Premier pas","description":"d","icon":"https://cdn.akamai.steamstatic.com/a.jpg"},
            {"name":"C","displayName":"Champion","icon":"javascript:alert(1)"}]}}}"#;
        let a = parse_achievements(player, schema).unwrap();
        assert_eq!((a.total, a.done), (3, 2));
        assert_eq!(a.recent[0].name, "Champion");
        assert_eq!(a.recent[0].icon, "");
        assert_eq!(a.recent[1].icon, "https://cdn.akamai.steamstatic.com/a.jpg");
        assert!(parse_achievements(r#"{"playerstats":{"success":true}}"#, "").is_none());
    }

    #[test]
    fn key_format() {
        assert!(valid_key("0123456789ABCDEF0123456789abcdef"));
        assert!(!valid_key("0123456789ABCDEF0123456789abcde"));
        assert!(!valid_key("0123456789ABCDEF0123456789abcdeg"));
        assert!(!valid_key("0123456789ABCDEF0123456789abc&x="));
    }

    #[test]
    fn steam_id_prefers_most_recent() {
        let one = r#""users" { "76561190000000001" { "AccountName" "a" "MostRecent" "0" } "76561190000000002" { "MostRecent" "1" } }"#;
        assert_eq!(steam_id_from(one).as_deref(), Some("76561190000000002"));
        let none = r#""users" { "76561190000000001" { "AccountName" "a" } }"#;
        assert_eq!(steam_id_from(none).as_deref(), Some("76561190000000001"));
        assert_eq!(steam_id_from("rien"), None);
    }

    #[test]
    fn persona_of_the_chosen_account() {
        let two = r#""users" { "76561190000000001" { "PersonaName" "Alice" "MostRecent" "0" } "76561190000000002" { "PersonaName" "Bob" "MostRecent" "1" } }"#;
        assert_eq!(persona_from(two).as_deref(), Some("Bob"));
        assert_eq!(persona_from(r#""users" { "76561190000000001" { "PersonaName" "Alice" } }"#).as_deref(), Some("Alice"));
    }

    #[test]
    fn owned_games_are_parsed() {
        let json = r#"{"response":{"game_count":2,"games":[
            {"appid":440,"name":"Team Fortress 2","playtime_forever":60,"rtime_last_played":1800000000},
            {"appid":620,"name":"Portal 2","playtime_forever":0,"rtime_last_played":0}]}}"#;
        let (played, names) = parse_owned(json).unwrap();
        assert_eq!(played.len(), 2);
        assert_eq!(played[0], Played { appid: 440, minutes: 60, last: 1800000000 });
        assert_eq!(names[&620].0, "Portal 2");
        assert_eq!(parse_owned(r#"{"response":{}}"#).unwrap().0.len(), 0);
    }
}
