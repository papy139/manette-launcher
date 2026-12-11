use crate::scan::Played;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;

const KEY: &str = "steam_api_key";

pub fn valid_key(k: &str) -> bool {
    k.len() == 32 && k.bytes().all(|b| b.is_ascii_hexdigit())
}

#[repr(C)]
struct Blob {
    len: u32,
    data: *mut u8,
}

#[link(name = "crypt32")]
unsafe extern "system" {
    fn CryptProtectData(
        input: *const Blob,
        desc: *const u16,
        entropy: *const Blob,
        reserved: *const u8,
        prompt: *const u8,
        flags: u32,
        out: *mut Blob,
    ) -> i32;
    fn CryptUnprotectData(
        input: *const Blob,
        desc: *mut *mut u16,
        entropy: *const Blob,
        reserved: *const u8,
        prompt: *const u8,
        flags: u32,
        out: *mut Blob,
    ) -> i32;
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn LocalFree(mem: *mut u8) -> *mut u8;
}

fn dpapi(data: &[u8], protect: bool) -> Option<Vec<u8>> {
    let input = Blob { len: data.len() as u32, data: data.as_ptr() as *mut u8 };
    let mut out = Blob { len: 0, data: std::ptr::null_mut() };
    let ok = unsafe {
        if protect {
            CryptProtectData(&input, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 1, &mut out)
        } else {
            CryptUnprotectData(&input, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 1, &mut out)
        }
    };
    if ok == 0 || out.data.is_null() {
        return None;
    }
    let v = unsafe { std::slice::from_raw_parts(out.data, out.len as usize).to_vec() };
    unsafe { LocalFree(out.data) };
    Some(v)
}

pub fn protect(s: &str) -> Option<String> {
    dpapi(s.as_bytes(), true).map(|v| format!("dpapi:{}", v.iter().map(|b| format!("{b:02x}")).collect::<String>()))
}

pub fn reveal(s: String) -> Option<String> {
    let Some(hex) = s.strip_prefix("dpapi:") else { return Some(s) };
    let bytes: Vec<u8> = (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(hex.get(i..i + 2)?, 16).ok()).collect::<Option<_>>()?;
    String::from_utf8(dpapi(&bytes, false)?).ok()
}

pub fn get_secret(conn: &Connection, k: &str) -> Option<String> {
    let raw: String = conn.query_row("SELECT v FROM settings WHERE k = ?1", [k], |r| r.get(0)).optional().ok()??;
    let plain = raw.starts_with("dpapi:").then_some(()).is_none();
    let v = reveal(raw)?;
    if plain {
        let _ = set_secret(conn, k, &v);
    }
    Some(v)
}

pub fn set_secret(conn: &Connection, k: &str, v: &str) -> rusqlite::Result<()> {
    let Some(sealed) = protect(v) else { return Err(rusqlite::Error::InvalidParameterName("chiffrement impossible".into())) };
    conn.execute("INSERT OR REPLACE INTO settings (k, v) VALUES (?1, ?2)", params![k, sealed]).map(|_| ())
}

pub fn get_key(conn: &Connection) -> Option<String> {
    get_secret(conn, KEY)
}
pub fn set_key(conn: &Connection, key: &str) -> rusqlite::Result<()> {
    set_secret(conn, KEY, key)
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
    toks[at + 1..]
        .windows(2)
        .take_while(|w| !(w[0].len() == 17 && w[0].starts_with("7656")))
        .find(|w| w[0].eq_ignore_ascii_case("PersonaName"))
        .map(|w| w[1].to_string())
}

fn loginusers() -> Option<String> {
    let steam = steamlocate::SteamDir::locate().ok()?;
    std::fs::read_to_string(steam.path().join(r"config\loginusers.vdf")).ok()
}

pub fn persona() -> Option<String> {
    persona_from(&loginusers()?)
}

pub fn steam_id() -> Option<String> {
    steam_id_from(&loginusers()?)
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

pub fn parse_owned(json: &str) -> Option<crate::scan::Owned> {
    let r: Resp = serde_json::from_str(json).ok()?;
    let names = r.response.games.iter().filter(|g| !g.name.is_empty()).map(|g| (g.appid, (g.name.clone(), "game".to_string()))).collect();
    let played =
        r.response.games.into_iter().map(|g| Played { appid: g.appid, minutes: g.playtime_forever, last: g.rtime_last_played }).collect();
    Some((played, names))
}

pub fn fetch_owned(key: &str, steamid: &str) -> Result<crate::scan::Owned, String> {
    let agent = crate::meta::agent();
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
        return Err(
            "Steam renvoie une liste vide : mettez « Détails des jeux » en public dans la confidentialité de votre profil Steam".into()
        );
    }
    Ok((played, names))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn secrets_are_protected() {
        let p = protect("abc123").unwrap();
        assert!(p.starts_with("dpapi:"));
        assert!(!p.contains("abc123"));
        assert_eq!(reveal(p).as_deref(), Some("abc123"));
        assert_eq!(reveal("abc123".into()).as_deref(), Some("abc123"));
        assert_eq!(reveal("dpapi:zz".into()), None);
    }

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(crate::db::SCHEMA).unwrap();
        c
    }

    #[test]
    fn secrets_relus_et_effaces() {
        let c = mem();
        assert_eq!(get_secret(&c, "inconnu"), None);
        set_secret(&c, "cle", "valeur secrète").unwrap();
        let raw: String = c.query_row("SELECT v FROM settings WHERE k = 'cle'", [], |r| r.get(0)).unwrap();
        assert!(raw.starts_with("dpapi:"));
        assert!(!raw.contains("valeur"));
        assert_eq!(get_secret(&c, "cle").as_deref(), Some("valeur secrète"));
        set_secret(&c, "cle", "autre valeur").unwrap();
        assert_eq!(get_secret(&c, "cle").as_deref(), Some("autre valeur"));
        c.execute("DELETE FROM settings WHERE k = 'cle'", []).unwrap();
        assert_eq!(get_secret(&c, "cle"), None);
    }

    #[test]
    fn migration_d_un_secret_en_clair() {
        let c = mem();
        let plain = "0123456789ABCDEF0123456789abcdef";
        c.execute("INSERT INTO settings (k, v) VALUES ('steam_api_key', ?1)", [plain]).unwrap();
        assert_eq!(get_key(&c).as_deref(), Some(plain));
        let raw: String = c.query_row("SELECT v FROM settings WHERE k = 'steam_api_key'", [], |r| r.get(0)).unwrap();
        assert!(raw.starts_with("dpapi:"));
        assert_ne!(raw, plain);
        assert_eq!(get_key(&c).as_deref(), Some(plain));
        set_key(&c, plain).unwrap();
        assert!(get_key(&c).is_some());
        clear_key(&c).unwrap();
        assert!(get_key(&c).is_none());
        let left: i64 = c.query_row("SELECT count(*) FROM settings WHERE k = 'steam_api_key'", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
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
        assert_eq!(
            persona_from(r#""users" { "76561190000000001" { "MostRecent" "1" } "76561190000000002" { "PersonaName" "Bob" } }"#),
            None
        );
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
