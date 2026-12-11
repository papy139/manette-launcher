use crate::db::normalize as norm;
use crate::scan::{Found, clean_name};
use serde_json::Value;
use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use winreg::RegKey;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};

pub const DETECTED: [&str; 15] = [
    "Steam",
    "Epic",
    "Ubisoft Connect",
    "GOG",
    "EA app",
    "Battle.net",
    "Rockstar",
    "Amazon Games",
    "Riot",
    "Xbox",
    "itch.io",
    "Heroic",
    "Humble",
    "Legacy Games",
    "Dossier",
];

#[derive(Default)]
pub struct Entry {
    pub key: String,
    pub name: String,
    pub publisher: String,
    pub icon: String,
    pub uninstall: String,
    pub location: String,
}

const LAUNCHERS: [&str; 10] = [
    "ea app",
    "origin",
    "ea desktop",
    "battle.net",
    "rockstar games launcher",
    "rockstar games sdk",
    "rockstar games social club",
    "riot client",
    "ubisoft connect",
    "legacy games launcher",
];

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
        let dir = Some(e.location.trim().trim_matches('"').to_string()).filter(|d| !d.is_empty()).or_else(|| {
            Path::new(id.split('|').next().unwrap_or(""))
                .parent()
                .map(|p| p.display().to_string())
                .filter(|_| store != "Riot" && id.contains('\\'))
        });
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
    let location = e.location.trim().trim_matches('"');
    let want = norm(&clean_name(name));
    let exe = exe_of(&e.icon)
        .map(|x| expand_env(&x))
        .filter(|x| named(Path::new(x), &want) || !bad_exe(Path::new(x)))
        .or_else(|| Some(location).filter(|l| !l.is_empty()).and_then(|l| best_exe(Path::new(l))))?;
    found(store, exe)
}

fn expand_env(s: &str) -> String {
    match s.strip_prefix('%').and_then(|r| r.split_once('%')) {
        Some((var, rest)) => std::env::var(var).map_or_else(|_| s.to_string(), |v| format!("{v}{rest}")),
        None => s.to_string(),
    }
}

const BAD: &[&str] = &[
    "unins",
    "quicksfv",
    "md5",
    "setup",
    "install",
    "redist",
    "dxsetup",
    "crash",
    "report",
    "helper",
    "updater",
    "prereq",
    "dotnet",
    "directx",
    "easyanticheat",
    "beservice",
    "beclient",
    "config",
    "cleanup",
    "vc_",
    "dxweb",
    "touchup",
    "notification",
    "oalinst",
    "subprocess",
    "bssndrpt",
];

fn bad_exe(p: &Path) -> bool {
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    BAD.iter().any(|b| stem.contains(b))
}

fn named(p: &Path, want: &str) -> bool {
    let n = norm(&p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default());
    n.len() >= 3 && !want.is_empty() && (want.contains(&n) || n.contains(want))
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
            out.push(Entry {
                name: get("DisplayName"),
                publisher: get("Publisher"),
                icon: get("DisplayIcon"),
                uninstall: get("UninstallString"),
                location: get("InstallLocation"),
                key,
            });
        }
    }
    out
}

pub fn gog_product(exe: &str) -> Option<String> {
    let root = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\GOG.com\Games").ok()?;
    root.enum_keys().filter_map(Result::ok).find(|id| {
        root.open_subkey(id)
            .ok()
            .and_then(|k| k.get_value::<String, _>("exe").ok())
            .and_then(|e| exe_of(&e))
            .is_some_and(|e| e.eq_ignore_ascii_case(exe))
    })
}

/// Schémas d'URI que l'app est autorisée à ouvrir.
const SCHEMES: [&str; 10] =
    ["http", "https", "steam", "uplay", "amazon-games", "heroic", "com.epicgames.launcher", "ms-windows-store", "goggalaxy", "origin2"];

pub fn scheme_ok(uri: &str) -> bool {
    let scheme = uri.split(':').next().unwrap_or_default();
    if !SCHEMES.contains(&scheme) {
        return false;
    }
    scheme == "http"
        || scheme == "https"
        || RegKey::predef(winreg::enums::HKEY_CLASSES_ROOT).open_subkey(scheme).is_ok_and(|k| k.get_raw_value("URL Protocol").is_ok())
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
            Some(Found {
                store: "GOG",
                id: exe_of(&get("exe"))?,
                name: get("gameName"),
                dir: (!path.is_empty()).then_some(path),
                ..Default::default()
            })
        })
        .filter(|f| !f.name.trim().is_empty())
        .collect()
}

fn amazon() -> Option<Vec<Found>> {
    let Some(base) = std::env::var_os("LOCALAPPDATA") else { return Some(vec![]) };
    let db = Path::new(&base).join(r"Amazon Games\Data\Games\Sql\GameInstallInfo.sqlite");
    if !db.is_file() {
        return Some(vec![]);
    }
    let conn = rusqlite::Connection::open_with_flags(&db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let mut stmt = conn.prepare("SELECT Id, ProductTitle, InstallDirectory FROM DbSet WHERE Installed = 1").ok()?;
    let rows = stmt
        .query_map([], |r| Ok(Found { store: "Amazon Games", id: r.get(0)?, name: r.get(1)?, dir: r.get(2).ok(), ..Default::default() }))
        .ok()?;
    rows.collect::<rusqlite::Result<_>>().ok()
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
    let at = manifest.match_indices("<Application").map(|(i, _)| i).find(|&i| manifest[i + 12..].starts_with(char::is_whitespace))?;
    let app = manifest[at..].replace(['\n', '\r', '\t'], " ");
    let app = app.as_str();
    let app_id = between(&app[..app.find('>')?], " Id=\"", "\"")?;
    if !ok(app_id) {
        return None;
    }
    let shown = between(manifest, "<DisplayName>", "</DisplayName>")
        .filter(|d| !d.starts_with("ms-resource"))
        .or(fallback_name.filter(|d| !d.starts_with("ms-resource")))
        .unwrap_or(name)
        .trim()
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&amp;", "&");
    Some((format!("{name}_{publisher}!{app_id}"), shown, name.to_lowercase()))
}

pub fn local_drives() -> Vec<char> {
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GetLogicalDrives() -> u32;
        fn GetDriveTypeW(root: *const u16) -> u32;
    }
    let mask = unsafe { GetLogicalDrives() };
    (2..26u8)
        .filter(|i| mask & (1 << i) != 0)
        .map(|i| (b'A' + i) as char)
        .filter(|l| {
            let root: Vec<u16> = format!("{l}:\\").encode_utf16().chain([0]).collect();
            matches!(unsafe { GetDriveTypeW(root.as_ptr()) }, 2 | 3)
        })
        .collect()
}

fn xbox_content_dirs() -> HashMap<String, String> {
    let mut out = HashMap::new();
    for letter in local_drives() {
        let Ok(games) = std::fs::read_dir(format!("{letter}:\\XboxGames")) else { continue };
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
    let Ok(root) = RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\Microsoft\GamingServices\PackageRepository\Root") else {
        return vec![];
    };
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

fn proto(mut b: &[u8]) -> Vec<(u64, &[u8], u64)> {
    fn varint(b: &mut &[u8]) -> Option<u64> {
        let mut v = 0u64;
        for s in (0..64).step_by(7) {
            let (&x, rest) = b.split_first()?;
            *b = rest;
            v |= u64::from(x & 0x7f) << s;
            if x < 0x80 {
                return Some(v);
            }
        }
        None
    }
    let mut out = vec![];
    while let Some(key) = varint(&mut b) {
        match key & 7 {
            0 => match varint(&mut b) {
                Some(v) => out.push((key >> 3, &[][..], v)),
                None => break,
            },
            2 => match varint(&mut b).and_then(|n| usize::try_from(n).ok()).filter(|&n| n <= b.len()) {
                Some(n) => {
                    out.push((key >> 3, &b[..n], 0));
                    b = &b[n..];
                }
                None => break,
            },
            _ => break,
        }
    }
    out
}

pub fn parse_ubisoft(raw: &[u8]) -> Vec<(String, String)> {
    let mut out = vec![];
    for (_, msg, _) in proto(raw).into_iter().filter(|f| f.0 == 1) {
        let fields = proto(msg);
        let Some(id) = fields.iter().find(|f| f.0 == 1 && f.1.is_empty()).map(|f| f.2).filter(|&id| id > 0) else { continue };
        let Some(yaml) = fields.iter().find(|f| f.0 == 3).map(|f| String::from_utf8_lossy(f.1).replace('\r', "")) else { continue };
        let Some(root) = yaml.split("\nroot:\n").nth(1).map(|r| r.split("\nlocalizations:").next().unwrap_or(r)) else { continue };
        let child = |k: &str| {
            root.lines()
                .find_map(|l| l.strip_prefix("  ")?.strip_prefix(k))
                .map(|v| v.trim().trim_matches(|c| c == '"' || c == '\'').to_string())
        };
        if child("start_game:").is_none() || child("third_party_platform:").is_some() {
            continue;
        }
        let Some(mut name) = child("name:").filter(|n| !n.is_empty()) else { continue };
        if let Some(local) = yaml.split("\nlocalizations:\n  default:\n").nth(1) {
            let key = format!("    {name}:");
            if let Some(v) = local.lines().take_while(|l| l.starts_with("    ")).find_map(|l| l.strip_prefix(&key)) {
                name = v.trim().trim_matches(|c| c == '"' || c == '\'').to_string();
            }
        }
        if !name.is_empty() {
            out.push((id.to_string(), name));
        }
    }
    out
}

pub fn ubisoft_owned() -> Vec<(String, String)> {
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\WOW6432Node\Ubisoft\Launcher")
        .and_then(|k| k.get_value::<String, _>("InstallDir"))
        .ok()
        .and_then(|dir| std::fs::read(Path::new(&dir).join(r"cache\configuration\configurations")).ok())
        .map(|raw| parse_ubisoft(&raw))
        .unwrap_or_default()
}

fn appdata(rel: &str) -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|a| Path::new(&a).join(rel))
}

static EXE_CACHE: Mutex<Option<HashMap<PathBuf, String>>> = Mutex::new(None);

pub fn reset_exe_cache() {
    if let Ok(mut c) = EXE_CACHE.lock() {
        *c = None;
    }
}

pub fn best_exe(dir: &Path) -> Option<String> {
    if let Some(hit) = EXE_CACHE.lock().ok().and_then(|c| c.as_ref()?.get(dir).cloned()) {
        return Some(hit);
    }
    let want = norm(&dir.file_name().map(|n| clean_name(&n.to_string_lossy())).unwrap_or_default());
    let mut best: Option<(bool, u64, PathBuf)> = None;
    let mut stack = VecDeque::from([(dir.to_path_buf(), 0)]);
    let mut seen = 0;
    'walk: while let Some((d, depth)) = stack.pop_front() {
        let Ok(rd) = std::fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            seen += 1;
            if seen > 4000 {
                break 'walk;
            }
            let Ok(ft) = e.file_type() else { continue };
            let p = e.path();
            if ft.is_dir() {
                if depth < 3 {
                    stack.push_back((p, depth + 1));
                }
                continue;
            }
            if !p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) {
                continue;
            }
            let named = named(&p, &want);
            if !named && bad_exe(&p) {
                continue;
            }
            let size = e.metadata().map(|m| m.len()).unwrap_or(0);
            if best.as_ref().is_none_or(|b| (named, size) > (b.0, b.1)) && !crate::owner::owned_by_other(&p) {
                best = Some((named, size, p));
            }
        }
    }
    let out = best.map(|b| b.2.display().to_string());
    if let (Some(o), Ok(mut c)) = (&out, EXE_CACHE.lock()) {
        c.get_or_insert_with(HashMap::new).insert(dir.to_path_buf(), o.clone());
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

fn itch() -> Option<Vec<Found>> {
    appdata(r"itch\db\butler.db").map_or(Some(vec![]), |db| itch_from(&db))
}

fn itch_from(db: &Path) -> Option<Vec<Found>> {
    if !db.is_file() {
        return Some(vec![]);
    }
    let conn = rusqlite::Connection::open_with_flags(db, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    let mut stmt = conn
        .prepare(
            "SELECT coalesce(g.title, ''), l.path, c.install_folder_name, coalesce(c.verdict, '') FROM caves c
         JOIN install_locations l ON l.id = c.install_location_id LEFT JOIN games g ON g.id = c.game_id",
        )
        .ok()?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)))
        .ok()?;
    let rows: Vec<_> = rows.collect::<rusqlite::Result<_>>().ok()?;
    Some(
        rows.into_iter()
            .filter_map(|(title, root, folder, verdict)| {
                let dir = Path::new(&root).join(&folder);
                let v: Value = serde_json::from_str(&verdict).unwrap_or(Value::Null);
                let picked = v["candidates"]
                    .as_array()
                    .and_then(|c| c.iter().find(|x| x["flavor"] == "windows").and_then(|x| x["path"].as_str()).map(|p| dir.join(p)));
                let exe = picked.filter(|p| p.is_file()).map(|p| p.display().to_string()).or_else(|| best_exe(&dir))?;
                Some(found("itch.io", exe, &title, &dir))
            })
            .collect(),
    )
}

fn read_json(path: &Path) -> Option<Value> {
    if !path.is_file() {
        return Some(Value::Null);
    }
    if std::fs::metadata(path).ok()?.len() > 64 << 20 {
        return None;
    }
    serde_json::from_str(std::fs::read_to_string(path).ok()?.trim_start_matches('\u{feff}')).ok()
}

fn heroic() -> Option<Vec<Found>> {
    appdata("heroic").map_or(Some(vec![]), |base| heroic_from(&base))
}

fn heroic_from(base: &Path) -> Option<Vec<Found>> {
    let mut out = vec![];
    if let Some(map) = read_json(&base.join(r"legendaryConfig\legendary\installed.json"))?.as_object() {
        for (app, v) in map {
            let dir = v["install_path"].as_str().unwrap_or_default();
            if v["is_dlc"] != true && !dir.is_empty() && Path::new(dir).is_dir() {
                out.push(found("Heroic", format!("legendary|{app}"), v["title"].as_str().unwrap_or_default(), Path::new(dir)));
            }
        }
    }
    for v in read_json(&base.join(r"gog_store\installed.json"))?["installed"].as_array().into_iter().flatten() {
        let (app, dir) = (v["appName"].as_str().unwrap_or_default(), Path::new(v["install_path"].as_str().unwrap_or_default()));
        if app.is_empty() || v["platform"] != "windows" || !dir.is_dir() {
            continue;
        }
        let info = read_json(&dir.join(format!("goggame-{app}.info"))).unwrap_or_default();
        let task = info["playTasks"]
            .as_array()
            .and_then(|t| t.iter().find(|x| x["isPrimary"] == true))
            .and_then(|x| x["path"].as_str())
            .map(|p| dir.join(p));
        let name = info["name"].as_str().unwrap_or_default();
        match task.filter(|p| p.is_file()).or_else(|| best_exe(dir).map(PathBuf::from)) {
            Some(exe) => out.push(found("GOG", exe.display().to_string(), name, dir)),
            None => out.push(found("Heroic", format!("gog|{app}"), name, dir)),
        }
    }
    for v in read_json(&base.join(r"sideload_apps\library.json"))?["games"].as_array().into_iter().flatten() {
        let (app, exe) = (v["app_name"].as_str().unwrap_or_default(), Path::new(v["install"]["executable"].as_str().unwrap_or_default()));
        if !app.is_empty() && exe.is_file() {
            out.push(found("Heroic", format!("sideload|{app}"), v["title"].as_str().unwrap_or_default(), exe.parent().unwrap_or(exe)));
        }
    }
    Some(out)
}

fn humble() -> Option<Vec<Found>> {
    appdata(r"Humble App\config.json").map_or(Some(vec![]), |p| Some(humble_from(&read_json(&p)?)))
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
                    let exe = o
                        .get("executablePath")
                        .and_then(Value::as_str)
                        .map(|e| dir.join(e))
                        .filter(|e| e.is_file())
                        .map(|e| e.display().to_string());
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
    let mut roots: Vec<PathBuf> = local_drives()
        .into_iter()
        .map(|l| PathBuf::from(format!("{l}:\\")))
        .flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()))
        .filter(|p| p.file_name().is_some_and(|n| games_root(&n.to_string_lossy())))
        .collect();
    if let Some(home) = std::env::var_os("USERPROFILE") {
        roots.push(Path::new(&home).join("Games"));
    }
    roots.iter().filter(|r| r.is_dir()).flat_map(|r| games_in(r, skip, 0)).collect()
}

fn games_root(name: &str) -> bool {
    let n = name.to_lowercase();
    ["jeux", "games", "game", "mes jeux", "spiele", "juegos", "jogos", "giochi", "gry", "игры"].contains(&n.as_str())
        || ["jeux ", "games ", "jeux-", "games-", "jeux_", "games_"].iter().any(|p| n.starts_with(p))
}

fn games_in(root: &Path, skip: &HashSet<String>, depth: u8) -> Vec<Found> {
    const NOT_GAMES: [&str; 26] = [
        "steam",
        "steamlibrary",
        "steamapps",
        "epic games",
        "epicgames",
        "gog galaxy",
        "ubisoft",
        "ubisoft game launcher",
        "ea games",
        "ea",
        "origin games",
        "battle.net",
        "riot games",
        "rockstar games",
        "xboxgames",
        "heroic",
        "itch",
        "humble",
        "humble app",
        "legacy games",
        "amazon games",
        "emulators",
        "roms",
        "mods",
        "saves",
        "launchers",
    ];
    let Ok(rd) = std::fs::read_dir(root) else { return vec![] };
    rd.flatten()
        .map(|e| e.path())
        .filter(|d| d.is_dir())
        .filter(|d| {
            let name = d.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
            !name.starts_with('.')
                && !NOT_GAMES.contains(&name.as_str())
                && !d.join("steamapps").is_dir()
                && !skip.contains(&d.display().to_string().to_lowercase())
        })
        .flat_map(|d| {
            let inner = format!("{}\\", d.display().to_string().to_lowercase());
            if is_container(&d) {
                if depth < 4 { games_in(&d, skip, depth + 1) } else { vec![] }
            } else if skip.iter().any(|s| s.starts_with(&inner)) {
                vec![]
            } else {
                best_exe(&d).map(|e| found("Dossier", e, "", &d)).into_iter().collect()
            }
        })
        .collect()
}

fn exes_in(d: &Path) -> impl Iterator<Item = PathBuf> {
    std::fs::read_dir(d)
        .into_iter()
        .flatten()
        .flatten()
        .take(400)
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) && !bad_exe(p))
}

fn is_container(d: &Path) -> bool {
    const PARTS: [&str; 16] = [
        "bin",
        "binaries",
        "engine",
        "x64",
        "x86",
        "win64",
        "win32",
        "tools",
        "redist",
        "_commonredist",
        "support",
        "data",
        "plugins",
        "mods",
        "launcher",
        "directx",
    ];
    let holds_game = |c: &Path| {
        let name = c.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        !PARTS.contains(&name.as_str())
            && (exes_in(c).next().is_some()
                || std::fs::read_dir(c)
                    .into_iter()
                    .flatten()
                    .flatten()
                    .take(50)
                    .any(|e| e.path().is_dir() && exes_in(&e.path()).next().is_some()))
    };
    exes_in(d).next().is_none()
        && std::fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).filter(|c| c.is_dir() && holds_game(c)).take(2).count()
            == 2
}

pub fn installed(failed: &mut Vec<&'static str>) -> Vec<Found> {
    let mut found: Vec<Found> = uninstall_entries().iter().filter_map(classify).collect();
    found.extend(gog());
    found.extend(xbox());
    for (store, list) in [("Amazon Games", amazon()), ("itch.io", itch()), ("Heroic", heroic()), ("Humble", humble())] {
        match list {
            Some(l) => found.extend(l),
            None => {
                failed.push(store);
                if store == "Heroic" {
                    failed.push("GOG");
                }
            }
        }
    }
    found.sort_by(|a, b| (a.store, &a.id).cmp(&(b.store, &b.id)));
    found.dedup_by(|a, b| a.store == b.store && a.id == b.id);
    found
}

#[cfg(test)]
mod tests {
    #[test]
    fn schemes_autorises() {
        // http(s) : toujours acceptés, quel que soit l'état de la machine.
        for ok in ["https://store.steampowered.com", "http://example.com"] {
            assert!(scheme_ok(ok), "{ok}");
        }
        // Schémas hors allowlist : toujours refusés, même si un handler existe.
        for bad in ["javascript:alert(1)", "file:///C:/Windows", "ms-msdt:/id", "shell:startup", ""] {
            assert!(!scheme_ok(bad), "{bad}");
        }
    }

    use super::*;

    fn e(key: &str, name: &str, publisher: &str, icon: &str, uninstall: &str) -> Entry {
        Entry {
            key: key.into(),
            name: name.into(),
            publisher: publisher.into(),
            icon: icon.into(),
            uninstall: uninstall.into(),
            location: String::new(),
        }
    }

    #[test]
    fn drives_include_system_drive() {
        assert!(local_drives().contains(&'C'));
    }

    #[test]
    fn ubisoft_owned_games() {
        fn entry(id: u16, yaml: &str) -> Vec<u8> {
            let mut m = vec![0x08, (id & 0x7f) as u8 | 0x80, (id >> 7) as u8, 0x10, 0, 0x1a];
            let n = yaml.len();
            m.extend(if n < 128 { vec![n as u8] } else { vec![(n & 0x7f) as u8 | 0x80, (n >> 7) as u8] });
            m.extend(yaml.as_bytes());
            let mut out = vec![0x0a];
            let n = m.len();
            out.extend(if n < 128 { vec![n as u8] } else { vec![(n & 0x7f) as u8 | 0x80, (n >> 7) as u8] });
            out.extend(m);
            out
        }
        let raw = [
            entry(5595, "version: 2.0\r\nroot:\r\n  name: Trackmania\r\n  start_game:\r\n    online:\r\n      executables: []\r\nlocalizations: {}\r\n"),
            entry(5780, "version: 2.0\nroot:\n  name: Riders Republic Steam\n  start_game:\n    steam:\n  third_party_platform:\n    name: Steam\n"),
            entry(6134,"version: 2.0\nroot:\n  name: Trackmania - Starter Access\n  is_ulc: yes\n"),
            entry(635, "version: 2.0\nroot:\n  name: l1\n  start_game:\n    offline:\n      executables: []\nlocalizations:\n  default:\n    l1: \"Assassin's Creed Unity\"\n  fr-FR:\n    l1: X\n"),
            entry(5471, "version: 2.0\nroot:\n  title: \n  start_game:\n"),
        ]
        .concat();
        assert_eq!(parse_ubisoft(&raw), [("5595".to_string(), "Trackmania".to_string()), ("635".into(), "Assassin's Creed Unity".into())]);
        assert!(parse_ubisoft(&raw[..raw.len() - 3]).len() == 2);
        assert!(parse_ubisoft(b"\x0a\xff\xff\xff\xff\x0f").is_empty());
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
        let riot = classify(&e(
            "Riot Game valorant.live",
            "VALORANT",
            "Riot Games, Inc",
            "",
            r#""C:\Riot Games\Riot Client\RiotClientServices.exe" --uninstall-product=valorant --uninstall-patchline=live"#,
        ))
        .unwrap();
        assert_eq!(riot.id, r"C:\Riot Games\Riot Client\RiotClientServices.exe|valorant|live");
        let ea = classify(&e("{X}", "Battlefield 2042", "Electronic Arts", r#""D:\EA\BF2042\BF2042.exe",0"#, "")).unwrap();
        assert_eq!((ea.store, ea.id.as_str()), ("EA app", r"D:\EA\BF2042\BF2042.exe"));
        assert_eq!(
            classify(&e("Overwatch", "Overwatch", "Blizzard Entertainment", r"C:\Overwatch\Overwatch Launcher.exe", "")).unwrap().store,
            "Battle.net"
        );
        assert_eq!(
            classify(&e("CTR", "Crash Team Rumble", "Blizzard Entertainment", r"C:\CTR\CrashTeamRumble.exe", "")).unwrap().id,
            r"C:\CTR\CrashTeamRumble.exe"
        );
        let cod = classify(&e(
            "Call of Duty",
            "Call of Duty",
            "Activision",
            r#""C:\Call of Duty\cod.exe""#,
            r#""C:\ProgramData\Battle.net\Agent\Blizzard Uninstaller.exe" --lang=frFR --uid=fore"#,
        ))
        .unwrap();
        assert_eq!(cod.store, "Battle.net");
        let it2 = classify(&e(
            "{Y}",
            "It Takes Two",
            "Hazelight",
            r"D:\EA\ItTakesTwo.exe",
            r#""C:\Program Files\Common Files\EAInstaller\It Takes Two\Cleanup.exe" uninstall_game"#,
        ))
        .unwrap();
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
        let c = tmp("exe4").join("Crash Bandicoot");
        std::fs::create_dir_all(&c).unwrap();
        std::fs::write(c.join("CrashBandicoot.exe"), b"x").unwrap();
        std::fs::write(c.join("UnityCrashHandler64.exe"), b"xxxxxxxx").unwrap();
        assert!(best_exe(&c).unwrap().ends_with("CrashBandicoot.exe"));
        let root = tmp("exe5");
        for g in ["Hades", "Celeste"] {
            std::fs::create_dir_all(root.join("GOG Games").join(g)).unwrap();
            std::fs::write(root.join("GOG Games").join(g).join(format!("{g}.exe")), b"x").unwrap();
        }
        std::fs::create_dir_all(root.join("Solo").join("bin")).unwrap();
        std::fs::write(root.join("Solo").join("bin").join("solo.exe"), b"x").unwrap();
        std::fs::create_dir_all(root.join("Solo").join("redist")).unwrap();
        std::fs::write(root.join("Solo").join("redist").join("tool.exe"), b"x").unwrap();
        let mut names: Vec<String> = games_in(&root, &HashSet::new(), 0).into_iter().map(|f| f.name).collect();
        names.sort();
        assert_eq!(names, ["Celeste", "Hades", "Solo"]);
    }

    #[test]
    fn game_root_names() {
        for ok in ["Jeux", "Games", "Jeux PC", "Jeux Epic Games", "games-old", "Mes jeux"] {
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
        let g = games_in(&root, &skip, 0);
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
        let mut g = itch_from(&db).unwrap();
        g.sort_by(|a, b| a.name.cmp(&b.name));
        assert_eq!(g.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), ["Celeste", "Other"]);
        assert!(g[0].id.ends_with("Celeste.exe") && g[1].id.ends_with("Game.exe"));
        assert!(itch_from(&d.join("missing.db")).unwrap().is_empty());
        let bad = d.join("bad.db");
        std::fs::write(&bad, b"pas une base").unwrap();
        assert!(itch_from(&bad).is_none());
    }

    #[test]
    fn heroic_installs() {
        let base = tmp("heroic");
        let epic = base.join(r"games\Fall Guys");
        std::fs::create_dir_all(&epic).unwrap();
        let gog = base.join(r"games\Cuphead");
        file(&gog.join("Cuphead.exe"), 100);
        std::fs::write(gog.join("goggame-1963513391.info"), r#"{"name":"Cuphead","playTasks":[{"isPrimary":true,"path":"Cuphead.exe"}]}"#)
            .unwrap();
        let side = base.join(r"games\Side\side.exe");
        file(&side, 100);
        let j = |p: &str, v: String| {
            file(&base.join(p), 0);
            std::fs::write(base.join(p), v).unwrap();
        };
        let esc = |p: &Path| p.display().to_string().replace('\\', "\\\\");
        j(
            r"legendaryConfig\legendary\installed.json",
            format!(
                r#"{{"Fall":{{"title":"Fall Guys","install_path":"{}","is_dlc":false}},"Dlc":{{"title":"X","install_path":"{}","is_dlc":true}}}}"#,
                esc(&epic),
                esc(&epic)
            ),
        );
        j(
            r"gog_store\installed.json",
            format!(r#"{{"installed":[{{"appName":"1963513391","install_path":"{}","platform":"windows"}}]}}"#, esc(&gog)),
        );
        j(
            r"sideload_apps\library.json",
            format!(r#"{{"games":[{{"app_name":"abc","title":"Side","install":{{"executable":"{}"}}}}]}}"#, esc(&side)),
        );
        let g = heroic_from(&base).unwrap();
        let ids: Vec<(&str, &str)> = g.iter().map(|f| (f.store, f.name.as_str())).collect();
        assert_eq!(ids, [("Heroic", "Fall Guys"), ("GOG", "Cuphead"), ("Heroic", "Side")]);
        assert_eq!(g[0].id, "legendary|Fall");
        assert!(g[1].id.ends_with("Cuphead.exe"));
        assert_eq!(g[2].id, "sideload|abc");
        assert!(heroic_from(&base.join("nothing")).unwrap().is_empty());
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
