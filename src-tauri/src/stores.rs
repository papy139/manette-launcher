use crate::scan::{clean_name, Found};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::RegKey;

pub const DETECTED: [&str; 15] = ["Steam", "Epic", "Ubisoft Connect", "GOG", "EA app", "Battle.net", "Rockstar", "Amazon Games", "Riot", "Xbox", "itch.io", "Heroic", "Humble", "Legacy Games", "Dossier"];

#[derive(Default)]
pub struct Entry {
    pub key: String,
    pub name: String,
    pub publisher: String,
    pub icon: String,
    pub uninstall: String,
    pub location: String,
}

const LAUNCHERS: [&str; 10] = ["ea app", "origin", "ea desktop", "battle.net", "rockstar games launcher", "rockstar games sdk", "rockstar games social club", "riot client", "ubisoft connect", "legacy games launcher"];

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
    let uninstall = e.uninstall.to_ascii_lowercase();
    let store = match e.publisher.trim() {
        _ if uninstall.contains("eainstaller") => "EA app",
        _ if uninstall.contains("blizzard uninstaller") || uninstall.contains("battle.net") => "Battle.net",
        "Electronic Arts" => "EA app",
        "Blizzard Entertainment" => "Battle.net",
        "Rockstar Games" => "Rockstar",
        "Legacy Games" => "Legacy Games",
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

pub fn gog_product(exe: &str) -> Option<String> {
    let root = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\GOG.com\Games").ok()?;
    root.enum_keys().filter_map(Result::ok).find(|id| {
        root.open_subkey(id).ok().and_then(|k| k.get_value::<String, _>("exe").ok()).and_then(|e| exe_of(&e)).is_some_and(|e| e.eq_ignore_ascii_case(exe))
    })
}

pub fn scheme_ok(uri: &str) -> bool {
    let scheme = uri.split(':').next().unwrap_or_default();
    scheme.starts_with("http") || RegKey::predef(winreg::enums::HKEY_CLASSES_ROOT).open_subkey(scheme).is_ok_and(|k| k.get_raw_value("URL Protocol").is_ok())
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

fn between<'a>(s: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let from = s.find(start)? + start.len();
    Some(&s[from..from + s[from..].find(end)?])
}

pub fn parse_xbox(package: &str, manifest: &str, fallback_name: Option<&str>) -> Option<(String, String, String)> {
    let parts: Vec<&str> = package.split('_').collect();
    let (name, publisher) = (*parts.first()?, *parts.last()?);
    let ok = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    if parts.len() < 3 || !ok(name) || !ok(publisher) {
        return None;
    }
    let app = &manifest[manifest.find("<Application ")?..];
    let app_id = between(&app[..app.find('>')?], " Id=\"", "\"")?;
    if !ok(app_id) {
        return None;
    }
    let shown = between(manifest, "<DisplayName>", "</DisplayName>")
        .filter(|d| !d.starts_with("ms-resource"))
        .or(fallback_name.filter(|d| !d.starts_with("ms-resource")))
        .unwrap_or(name)
        .trim()
        .to_string();
    Some((format!("{name}_{publisher}!{app_id}"), shown, name.to_lowercase()))
}

fn xbox_content_dirs() -> HashMap<String, String> {
    let mut out = HashMap::new();
    for letter in b'C'..=b'Z' {
        let Ok(games) = std::fs::read_dir(format!("{}:\\XboxGames", letter as char)) else { continue };
        for g in games.filter_map(Result::ok) {
            let content = g.path().join("Content");
            let Ok(config) = std::fs::read_to_string(content.join("MicrosoftGame.config")) else { continue };
            if let Some(name) = between(&config, "<Identity Name=\"", "\"") {
                out.insert(name.to_lowercase(), content.display().to_string());
            }
        }
    }
    out
}

fn xbox() -> Vec<Found> {
    let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\Microsoft\GamingServices\PackageRepository\Root") else { return vec![] };
    let content = xbox_content_dirs();
    let mut out = vec![];
    for group in root.enum_keys().filter_map(Result::ok) {
        let Ok(gk) = root.open_subkey(&group) else { continue };
        for p in gk.enum_keys().filter_map(Result::ok) {
            let Ok(pk) = gk.open_subkey(&p) else { continue };
            let (Ok(package), Ok(dir)) = (pk.get_value::<String, _>("Package"), pk.get_value::<String, _>("Root")) else { continue };
            let dir = dir.trim_start_matches(r"\\?\").trim_end_matches('\\').to_string();
            let Ok(manifest) = std::fs::read_to_string(Path::new(&dir).join("AppxManifest.xml")) else { continue };
            let config = std::fs::read_to_string(Path::new(&dir).join("MicrosoftGame.config")).unwrap_or_default();
            let Some((id, name, key)) = parse_xbox(&package, &manifest, between(&config, "DefaultDisplayName=\"", "\"")) else { continue };
            let dir = content.get(&key).cloned().unwrap_or(dir);
            out.push(Found { store: "Xbox", id, name, dir: Some(dir), ..Default::default() });
        }
    }
    out
}

fn appdata(rel: &str) -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|a| Path::new(&a).join(rel))
}

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).flat_map(char::to_lowercase).collect()
}

static EXE_CACHE: Mutex<Option<HashMap<PathBuf, Option<String>>>> = Mutex::new(None);

pub fn best_exe(dir: &Path) -> Option<String> {
    if let Some(hit) = EXE_CACHE.lock().ok().and_then(|c| c.as_ref()?.get(dir).cloned()) {
        return hit;
    }
    const BAD: [&str; 22] = ["unins", "quicksfv", "md5", "setup", "install", "redist", "dxsetup", "crash", "report", "helper", "updater", "prereq", "dotnet", "directx", "easyanticheat", "beservice", "config", "cleanup", "vc_", "dxweb", "touchup", "notification"];
    let want = norm(&dir.file_name().map(|n| clean_name(&n.to_string_lossy())).unwrap_or_default());
    let mut best: Option<(bool, u64, PathBuf)> = None;
    let mut stack = vec![(dir.to_path_buf(), 0)];
    let mut seen = 0;
    while let Some((d, depth)) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            seen += 1;
            if seen > 4000 {
                break;
            }
            let Ok(ft) = e.file_type() else { continue };
            let p = e.path();
            if ft.is_dir() {
                if depth < 3 {
                    stack.push((p, depth + 1));
                }
                continue;
            }
            if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) {
                continue;
            }
            let stem = p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
            if BAD.iter().any(|b| stem.contains(b)) {
                continue;
            }
            let n = norm(&stem);
            let named = n.len() >= 3 && !want.is_empty() && (want.contains(&n) || n.contains(&want));
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            if best.as_ref().is_none_or(|b| (named, size) > (b.0, b.1)) {
                best = Some((named, size, p));
            }
        }
    }
    let out = best.map(|b| b.2.display().to_string());
    if let Ok(mut c) = EXE_CACHE.lock() {
        c.get_or_insert_with(HashMap::new).insert(dir.to_path_buf(), out.clone());
    }
    out
}

fn found(store: &'static str, id: String, name: &str, dir: &Path) -> Found {
    let name = if name.trim().is_empty() {
        clean_name(&dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default())
    } else {
        name.trim().to_string()
    };
    Found { store, id, name, dir: Some(dir.display().to_string()), ..Default::default() }
}

fn itch() -> Vec<Found> {
    appdata(r"itch\db\butler.db").map(|db| itch_from(&db)).unwrap_or_default()
}

fn itch_from(db: &Path) -> Vec<Found> {
    if !db.is_file() {
        return vec![];
    }
    let Ok(conn) = rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY) else { return vec![] };
    let Ok(mut stmt) = conn.prepare(
        "SELECT coalesce(g.title, ''), l.path, c.install_folder_name, coalesce(c.verdict, '') FROM caves c
         JOIN install_locations l ON l.id = c.install_location_id LEFT JOIN games g ON g.id = c.game_id",
    ) else { return vec![] };
    let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)));
    rows.into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter_map(|(title, root, folder, verdict)| {
            let dir = Path::new(&root).join(&folder);
            let v: Value = serde_json::from_str(&verdict).unwrap_or(Value::Null);
            let picked = v["candidates"].as_array().and_then(|c| c.iter().find(|x| x["flavor"] == "windows").and_then(|x| x["path"].as_str()).map(|p| dir.join(p)));
            let exe = picked.filter(|p| p.is_file()).map(|p| p.display().to_string()).or_else(|| best_exe(&dir))?;
            Some(found("itch.io", exe, &title, &dir))
        })
        .collect()
}

fn read_json(path: &Path) -> Value {
    std::fs::read_to_string(path).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
}

fn heroic() -> Vec<Found> {
    appdata("heroic").map(|base| heroic_from(&base)).unwrap_or_default()
}

fn heroic_from(base: &Path) -> Vec<Found> {
    let mut out = vec![];
    if let Some(map) = read_json(&base.join(r"legendaryConfig\legendary\installed.json")).as_object() {
        for (app, v) in map {
            let dir = v["install_path"].as_str().unwrap_or_default();
            if v["is_dlc"] != true && !dir.is_empty() && Path::new(dir).is_dir() {
                out.push(found("Heroic", format!("legendary|{app}"), v["title"].as_str().unwrap_or_default(), Path::new(dir)));
            }
        }
    }
    for v in read_json(&base.join(r"gog_store\installed.json"))["installed"].as_array().into_iter().flatten() {
        let (app, dir) = (v["appName"].as_str().unwrap_or_default(), Path::new(v["install_path"].as_str().unwrap_or_default()));
        if app.is_empty() || v["platform"] != "windows" || !dir.is_dir() {
            continue;
        }
        let info = read_json(&dir.join(format!("goggame-{app}.info")));
        let task = info["playTasks"].as_array().and_then(|t| t.iter().find(|x| x["isPrimary"] == true)).and_then(|x| x["path"].as_str()).map(|p| dir.join(p));
        let name = info["name"].as_str().unwrap_or_default();
        match task.filter(|p| p.is_file()).or_else(|| best_exe(dir).map(PathBuf::from)) {
            Some(exe) => out.push(found("GOG", exe.display().to_string(), name, dir)),
            None => out.push(found("Heroic", format!("gog|{app}"), name, dir)),
        }
    }
    for v in read_json(&base.join(r"sideload_apps\library.json"))["games"].as_array().into_iter().flatten() {
        let (app, exe) = (v["app_name"].as_str().unwrap_or_default(), Path::new(v["install"]["executable"].as_str().unwrap_or_default()));
        if !app.is_empty() && exe.is_file() {
            out.push(found("Heroic", format!("sideload|{app}"), v["title"].as_str().unwrap_or_default(), exe.parent().unwrap_or(exe)));
        }
    }
    out
}

fn humble() -> Vec<Found> {
    appdata(r"Humble App\config.json").map(|p| humble_from(&read_json(&p))).unwrap_or_default()
}

fn humble_from(v: &Value) -> Vec<Found> {
    let mut out = vec![];
    let mut stack = vec![v];
    while let Some(v) = stack.pop() {
        match v {
            Value::Array(a) => stack.extend(a.iter().rev()),
            Value::Object(o) => match (o.get("gameName").and_then(Value::as_str), o.get("filePath").and_then(Value::as_str)) {
                (Some(name), Some(dir)) => {
                    let ok = o.get("status").and_then(Value::as_str).is_none_or(|s| s == "downloaded" || s == "installed");
                    let dir = Path::new(dir);
                    if !ok || !dir.is_dir() {
                        continue;
                    }
                    let exe = o.get("executablePath").and_then(Value::as_str).map(|e| dir.join(e)).filter(|e| e.is_file()).map(|e| e.display().to_string());
                    if let Some(exe) = exe.or_else(|| best_exe(dir)) {
                        out.push(found("Humble", exe, name, dir));
                    }
                }
                _ => stack.extend(o.values()),
            },
            _ => {}
        }
    }
    out
}

pub fn disk_games(skip: &HashSet<String>) -> Vec<Found> {
    let mut roots: Vec<PathBuf> = (b'C'..=b'Z')
        .map(|l| PathBuf::from(format!("{}:\\", l as char)))
        .filter(|d| d.is_dir())
        .flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()))
        .filter(|p| p.file_name().is_some_and(|n| games_root(&n.to_string_lossy())))
        .collect();
    if let Some(home) = std::env::var_os("USERPROFILE") {
        roots.push(Path::new(&home).join("Games"));
    }
    roots.iter().filter(|r| r.is_dir()).flat_map(|r| games_in(r, skip)).collect()
}

fn games_root(name: &str) -> bool {
    let n = name.to_lowercase();
    ["jeux", "games", "game", "mes jeux"].contains(&n.as_str()) || ["jeux ", "games ", "jeux-", "games-", "jeux_", "games_"].iter().any(|p| n.starts_with(p))
}

fn games_in(root: &Path, skip: &HashSet<String>) -> Vec<Found> {
    const NOT_GAMES: [&str; 26] = ["steam", "steamlibrary", "steamapps", "epic games", "epicgames", "gog galaxy", "ubisoft", "ubisoft game launcher", "ea games", "ea", "origin games", "battle.net", "riot games", "rockstar games", "xboxgames", "heroic", "itch", "humble", "humble app", "legacy games", "amazon games", "emulators", "roms", "mods", "saves", "launchers"];
    let Ok(rd) = std::fs::read_dir(root) else { return vec![] };
    rd.flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .map(|e| e.path())
        .filter(|d| {
            let name = d.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
            !name.starts_with('.') && !NOT_GAMES.contains(&name.as_str()) && !d.join("steamapps").is_dir() && !skip.contains(&d.display().to_string().to_lowercase())
        })
        .filter_map(|d| Some(found("Dossier", best_exe(&d)?, "", &d)))
        .collect()
}

pub fn installed() -> Vec<Found> {
    let mut found: Vec<Found> = uninstall_entries().iter().filter_map(classify).collect();
    found.extend(gog());
    found.extend(amazon());
    found.extend(xbox());
    found.extend(itch());
    found.extend(heroic());
    found.extend(humble());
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
    fn xbox_packages() {
        let manifest = r#"<Package><Properties><DisplayName>Roblox</DisplayName></Properties><Applications><Application Id="Game" Executable="x.exe"></Application></Applications></Package>"#;
        assert_eq!(
            parse_xbox("ROBLOXCorporation.RobloxGDK_2.748.1526.0_x64__55nm5eh3cm0pr", manifest, None),
            Some(("ROBLOXCorporation.RobloxGDK_55nm5eh3cm0pr!Game".into(), "Roblox".into(), "robloxcorporation.robloxgdk".into()))
        );
        let res = r#"<DisplayName>ms-resource:Title</DisplayName><Application Id="App">"#;
        assert_eq!(parse_xbox("A.B_1.0_x64__abc", res, Some("Mon jeu")).map(|r| r.1), Some("Mon jeu".into()));
        assert_eq!(parse_xbox("A.B_1.0_x64__abc", r#"<Application Id="a&b">"#, None), None);
        assert_eq!(parse_xbox("bad", manifest, None), None);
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
        let cod = classify(&e("Call of Duty", "Call of Duty", "Activision", r#""C:\Call of Duty\cod.exe""#,
            r#""C:\ProgramData\Battle.net\Agent\Blizzard Uninstaller.exe" --lang=frFR --uid=fore"#)).unwrap();
        assert_eq!(cod.store, "Battle.net");
        let it2 = classify(&e("{Y}", "It Takes Two", "Hazelight", r"D:\EA\ItTakesTwo.exe",
            r#""C:\Program Files\Common Files\EAInstaller\It Takes Two\Cleanup.exe" uninstall_game"#)).unwrap();
        assert_eq!(it2.store, "EA app");
        assert!(classify(&e("{Z}", "Notepad++", "Don Ho", r"C:\npp\notepad++.exe", r"C:\npp\uninstall.exe")).is_none());
    }

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("ml-test-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn file(p: &Path, size: usize) {
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, vec![0u8; size]).unwrap();
    }

    #[test]
    fn main_exe_of_a_game_folder() {
        let d = tmp("exe").join("Hollow Knight [FitGirl Repack]");
        file(&d.join("hollow_knight.exe"), 600);
        file(&d.join("UnityCrashHandler64.exe"), 2000);
        file(&d.join("unins000.exe"), 5000);
        file(&d.join(r"redist\vc_redist.x64.exe"), 9000);
        file(&d.join(r"tools\big.exe"), 1000);
        assert!(best_exe(&d).unwrap().ends_with("hollow_knight.exe"));
        let o = tmp("exe2").join("Outer");
        file(&o.join(r"bin\a.exe"), 10);
        file(&o.join(r"bin\b.exe"), 20);
        assert!(best_exe(&o).unwrap().ends_with("b.exe"));
        assert_eq!(best_exe(&tmp("exe3")), None);
    }

    #[test]
    fn game_root_names() {
        for ok in ["Jeux", "Games", "Jeux Crack", "Jeux Epic Games", "games-old", "Mes jeux"] {
            assert!(games_root(ok), "{ok}");
        }
        for no in ["My Games", "Program Files", "Jeuxvideo.com", "Gamesave", "Hyper-V"] {
            assert!(!games_root(no), "{no}");
        }
    }

    #[test]
    fn games_found_in_game_folders() {
        let root = tmp("disk");
        file(&root.join(r"Hades v1.38\Hades.exe"), 100);
        file(&root.join(r"SteamLibrary\steamapps\common\x.exe"), 100);
        file(&root.join(r"Epic Games\Fortnite\f.exe"), 100);
        file(&root.join(r"Known\k.exe"), 100);
        std::fs::create_dir_all(root.join("Empty")).unwrap();
        let skip = HashSet::from([root.join("Known").display().to_string().to_lowercase()]);
        let g = games_in(&root, &skip);
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].store, g[0].name.as_str()), ("Dossier", "Hades"));
    }

    #[test]
    fn itch_installs() {
        let d = tmp("itch");
        file(&d.join(r"apps\celeste\Celeste.exe"), 100);
        file(&d.join(r"apps\noverdict\Game.exe"), 100);
        let db = d.join("butler.db");
        let c = rusqlite::Connection::open(&db).unwrap();
        c.execute_batch(&format!(
            "CREATE TABLE games (id INTEGER, title TEXT); CREATE TABLE install_locations (id TEXT, path TEXT);
             CREATE TABLE caves (id TEXT, game_id INTEGER, install_location_id TEXT, install_folder_name TEXT, verdict TEXT);
             INSERT INTO games VALUES (1, 'Celeste'), (2, 'Other');
             INSERT INTO install_locations VALUES ('loc', '{}');
             INSERT INTO caves VALUES ('a', 1, 'loc', 'celeste', '{{\"basePath\":\"x\",\"candidates\":[{{\"path\":\"Celeste.exe\",\"flavor\":\"windows\"}}]}}'),
                                      ('b', 2, 'loc', 'noverdict', NULL), ('c', 2, 'loc', 'gone', NULL);",
            d.join("apps").display().to_string().replace('\'', "''")
        ))
        .unwrap();
        drop(c);
        let mut g = itch_from(&db);
        g.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(g.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["Celeste", "Other"]);
        assert!(g[0].id.ends_with("Celeste.exe") && g[1].id.ends_with("Game.exe"));
        assert!(itch_from(&d.join("missing.db")).is_empty());
    }

    #[test]
    fn heroic_installs() {
        let base = tmp("heroic");
        let epic = base.join(r"games\Fall Guys");
        std::fs::create_dir_all(&epic).unwrap();
        let gog = base.join(r"games\Cuphead");
        file(&gog.join("Cuphead.exe"), 100);
        std::fs::write(gog.join("goggame-1963513391.info"), r#"{"name":"Cuphead","playTasks":[{"isPrimary":true,"path":"Cuphead.exe"}]}"#).unwrap();
        let side = base.join(r"games\Side\side.exe");
        file(&side, 100);
        let j = |p: &str, v: String| {
            file(&base.join(p), 0);
            std::fs::write(base.join(p), v).unwrap();
        };
        let esc = |p: &Path| p.display().to_string().replace('\\', "\\\\");
        j(r"legendaryConfig\legendary\installed.json", format!(r#"{{"Fall":{{"title":"Fall Guys","install_path":"{}","is_dlc":false}},"Dlc":{{"title":"X","install_path":"{}","is_dlc":true}}}}"#, esc(&epic), esc(&epic)));
        j(r"gog_store\installed.json", format!(r#"{{"installed":[{{"appName":"1963513391","install_path":"{}","platform":"windows"}}]}}"#, esc(&gog)));
        j(r"sideload_apps\library.json", format!(r#"{{"games":[{{"app_name":"abc","title":"Side","install":{{"executable":"{}"}}}}]}}"#, esc(&side)));
        let g = heroic_from(&base);
        let ids: Vec<(&str, &str)> = g.iter().map(|f| (f.store, f.name.as_str())).collect();
        assert_eq!(ids, [("Heroic", "Fall Guys"), ("GOG", "Cuphead"), ("Heroic", "Side")]);
        assert_eq!(g[0].id, "legendary|Fall");
        assert!(g[1].id.ends_with("Cuphead.exe"));
        assert_eq!(g[2].id, "sideload|abc");
        assert!(heroic_from(&base.join("nothing")).is_empty());
    }

    #[test]
    fn humble_installs() {
        let d = tmp("humble").join("Into the Breach");
        file(&d.join("Breach.exe"), 100);
        let v: Value = serde_json::json!({ "game-collection-4": [
            { "gameName": "Into the Breach", "status": "downloaded", "filePath": d.display().to_string(), "executablePath": "Breach.exe" },
            { "gameName": "Not here", "status": "available", "filePath": "C:\\nope" }
        ]});
        let g = humble_from(&v);
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].store, g[0].name.as_str()), ("Humble", "Into the Breach"));
        assert!(g[0].id.ends_with("Breach.exe"));
    }

    #[test]
    fn legacy_games_from_uninstall() {
        let f = classify(&e("{L}", "Mystery Case Files", "Legacy Games", r"C:\Legacy\MCF\game.exe", "")).unwrap();
        assert_eq!(f.store, "Legacy Games");
        assert!(classify(&e("{LL}", "Legacy Games Launcher", "Legacy Games", r"C:\Legacy\launcher.exe", "")).is_none());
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
