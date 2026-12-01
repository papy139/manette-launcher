use crate::scan::Found;
use std::path::Path;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

pub const DETECTED: [&str; 9] = ["Steam", "Epic", "Ubisoft Connect", "GOG", "EA app", "Battle.net", "Rockstar", "Amazon Games", "Riot"];

#[derive(Default)]
pub struct Entry {
    pub key: String,
    pub name: String,
    pub publisher: String,
    pub icon: String,
    pub uninstall: String,
    pub location: String,
}

const LAUNCHERS: [&str; 9] = ["ea app", "origin", "ea desktop", "battle.net", "rockstar games launcher", "rockstar games sdk", "rockstar games social club", "riot client", "ubisoft connect"];

pub fn exe_of(icon: &str) -> Option<String> {
    let s = icon.trim();
    let s = match s.rsplit_once(',') {
        Some((p, n)) if n.trim().trim_start_matches('-').bytes().all(|b| b.is_ascii_digit()) => p,
        _ => s,
    };
    let s = s.trim().trim_matches('"');
    s.to_ascii_lowercase().ends_with(".exe").then(|| s.to_string())
}

fn riot(uninstall: &str) -> Option<String> {
    let exe_end = uninstall.to_ascii_lowercase().find(".exe")? + 4;
    let exe = uninstall[..exe_end].trim().trim_matches('"').to_string();
    let arg = |k: &str| uninstall.split_whitespace().find_map(|w| w.trim_matches('"').strip_prefix(k).map(String::from));
    let (product, patch) = (arg("--uninstall-product=")?, arg("--uninstall-patchline=").unwrap_or_else(|| "live".into()));
    let ok = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    (ok(&product) && ok(&patch)).then(|| format!("{exe}|{product}|{patch}"))
}

pub fn classify(e: &Entry) -> Option<Found> {
    let name = e.name.trim();
    if name.is_empty() || e.key.starts_with("Steam App ") || LAUNCHERS.contains(&name.to_lowercase().as_str()) {
        return None;
    }
    let found = |store: &'static str, id: String| {
        let dir = Some(e.location.trim().trim_matches('"').to_string())
            .filter(|d| !d.is_empty())
            .or_else(|| Path::new(id.split('|').next().unwrap_or("")).parent().map(|p| p.display().to_string()).filter(|_| store != "Riot" && id.contains('\\')));
        Some(Found { store, id, name: name.to_string(), dir, ..Default::default() })
    };
    if let Some(id) = e.key.strip_prefix("Uplay Install ") {
        return if id.bytes().all(|b| b.is_ascii_digit()) && !id.is_empty() { found("Ubisoft Connect", id.to_string()) } else { None };
    }
    if e.key.starts_with("Riot Game ") {
        return found("Riot", riot(&e.uninstall)?);
    }
    let store = match e.publisher.trim() {
        "Electronic Arts" => "EA app",
        "Blizzard Entertainment" => "Battle.net",
        "Rockstar Games" => "Rockstar",
        _ => return None,
    };
    found(store, exe_of(&e.icon)?)
}

fn uninstall_entries() -> Vec<Entry> {
    let roots = [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ];
    let mut out = vec![];
    for (hive, path) in roots {
        let Ok(root) = RegKey::predef(hive).open_subkey(path) else { continue };
        for key in root.enum_keys().filter_map(Result::ok) {
            let Ok(k) = root.open_subkey(&key) else { continue };
            let get = |v: &str| k.get_value::<String, _>(v).unwrap_or_default();
            out.push(Entry { name: get("DisplayName"), publisher: get("Publisher"), icon: get("DisplayIcon"), uninstall: get("UninstallString"), location: get("InstallLocation"), key });
        }
    }
    out
}

fn gog() -> Vec<Found> {
    let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\GOG.com\Games") else { return vec![] };
    root.enum_keys()
        .filter_map(Result::ok)
        .filter_map(|id| {
            let k = root.open_subkey(&id).ok()?;
            let get = |v: &str| k.get_value::<String, _>(v).unwrap_or_default();
            if !get("dependsOn").trim().is_empty() {
                return None;
            }
            let path = get("path");
            Some(Found { store: "GOG", id: exe_of(&get("exe"))?, name: get("gameName"), dir: (!path.is_empty()).then_some(path), ..Default::default() })
        })
        .filter(|f| !f.name.trim().is_empty())
        .collect()
}

fn amazon() -> Vec<Found> {
    let Some(base) = std::env::var_os("LOCALAPPDATA") else { return vec![] };
    let db = Path::new(&base).join(r"Amazon Games\Data\Games\Sql\GameInstallInfo.sqlite");
    let Ok(conn) = rusqlite::Connection::open_with_flags(&db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY) else { return vec![] };
    let Ok(mut stmt) = conn.prepare("SELECT Id, ProductTitle, InstallDirectory FROM DbSet WHERE Installed = 1") else { return vec![] };
    let rows = stmt.query_map([], |r| Ok(Found { store: "Amazon Games", id: r.get(0)?, name: r.get(1)?, dir: r.get(2).ok(), ..Default::default() }));
    rows.into_iter().flatten().filter_map(Result::ok).collect()
}

pub fn installed() -> Vec<Found> {
    let mut found: Vec<Found> = uninstall_entries().iter().filter_map(classify).collect();
    found.extend(gog());
    found.extend(amazon());
    found.sort_by(|a, b| (a.store, &a.id).cmp(&(b.store, &b.id)));
    found.dedup_by(|a, b| a.store == b.store && a.id == b.id);
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn e(key: &str, name: &str, publisher: &str, icon: &str, uninstall: &str) -> Entry {
        Entry { key: key.into(), name: name.into(), publisher: publisher.into(), icon: icon.into(), uninstall: uninstall.into(), location: String::new() }
    }

    #[test]
    fn exe_paths() {
        assert_eq!(exe_of(r#""C:\Jeux\Game\game.exe",0"#).as_deref(), Some(r"C:\Jeux\Game\game.exe"));
        assert_eq!(exe_of(r"C:\Jeux\Game\Game.EXE").as_deref(), Some(r"C:\Jeux\Game\Game.EXE"));
        assert_eq!(exe_of(r"C:\Jeux\Game\icon.ico"), None);
        assert_eq!(exe_of(""), None);
    }

    #[test]
    fn stores_from_uninstall_entries() {
        let ubi = classify(&e("Uplay Install 635", "Assassin's Creed Unity", "Ubisoft", "", "")).unwrap();
        assert_eq!((ubi.store, ubi.id.as_str()), ("Ubisoft Connect", "635"));
        let riot = classify(&e("Riot Game valorant.live", "VALORANT", "Riot Games, Inc", "",
            r#""C:\Riot Games\Riot Client\RiotClientServices.exe" --uninstall-product=valorant --uninstall-patchline=live"#)).unwrap();
        assert_eq!(riot.id, r"C:\Riot Games\Riot Client\RiotClientServices.exe|valorant|live");
        let ea = classify(&e("{X}", "Battlefield 2042", "Electronic Arts", r#""D:\EA\BF2042\BF2042.exe",0"#, "")).unwrap();
        assert_eq!((ea.store, ea.id.as_str()), ("EA app", r"D:\EA\BF2042\BF2042.exe"));
        assert_eq!(classify(&e("Overwatch", "Overwatch", "Blizzard Entertainment", r"C:\Overwatch\Overwatch Launcher.exe", "")).unwrap().store, "Battle.net");
    }

    #[test]
    fn ignored_entries() {
        assert!(classify(&e("Steam App 1174180", "Red Dead Redemption 2", "Rockstar Games", r"D:\RDR2\RDR2.exe", "")).is_none());
        assert!(classify(&e("{C2}", "EA app", "Electronic Arts", r"C:\EA\EADesktop.exe", "")).is_none());
        assert!(classify(&e("Rockstar Games Launcher", "Rockstar Games Launcher", "Rockstar Games", r"D:\R\Launcher.exe", "")).is_none());
        assert!(classify(&e("{P}", "Patriot Viper", "Patriot Memory", r"C:\P\viper.exe", "")).is_none());
        assert!(classify(&e("Uplay Install 1;x", "Bad", "Ubisoft", "", "")).is_none());
        assert!(classify(&e("Riot Game x.live", "X", "Riot", "", r#""C:\R\RiotClientServices.exe" --uninstall-product=a&b"#)).is_none());
    }
}
