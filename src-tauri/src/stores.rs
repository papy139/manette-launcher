use crate::db::normalize as norm;
use crate::scan::{Found, SourceReport, SourceStatus, clean_name};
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

/// Magasins dont la détection dépend du registre de désinstallation : si sa lecture est
/// partielle, le balayage `installed = 0` de ces magasins doit être bloqué.
pub const UNINSTALL_STORES: [&str; 7] = ["EA app", "Battle.net", "Rockstar", "Legacy Games", "GOG", "Ubisoft Connect", "Riot"];
/// Magasins touchés par Heroic : un fichier Heroic en échec peut aussi faire manquer des jeux GOG.
pub const HEROIC_STORES: [&str; 2] = ["Heroic", "GOG"];

/// Magasins de `DETECTED` dont `stores.rs` assure la détection (hors Steam, Epic et Dossier).
const SCANNED_STORES: [&str; 12] = [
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

const LAUNCHERS: &[&str] = &[
    "ea app",
    "origin",
    "ea desktop",
    "battle.net",
    "blizzard battle.net",
    "rockstar games launcher",
    "rockstar games sdk",
    "rockstar games social club",
    "riot client",
    "ubisoft connect",
    "legacy games launcher",
    "gog galaxy",
    "amazon games",
    "amazon app",
    "amazon music",
    "kindle",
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
    let mk_found = |store: &'static str, id: String| {
        let dir = Some(e.location.trim().trim_matches('"').to_string()).filter(|d| !d.is_empty()).or_else(|| {
            Path::new(id.split('|').next().unwrap_or(""))
                .parent()
                .map(|p| p.display().to_string())
                .filter(|_| store != "Riot" && id.contains('\\'))
        });
        Some(Found { store, id, name: name.to_string(), dir, ..Default::default() })
    };
    if let Some(id) = e.key.strip_prefix("Uplay Install ") {
        return if id.bytes().all(|b| b.is_ascii_digit()) && !id.is_empty() { mk_found("Ubisoft Connect", id.to_string()) } else { None };
    }
    if e.key.starts_with("Riot Game ") {
        return mk_found("Riot", riot(&e.uninstall)?);
    }
    let uninstall = e.uninstall.to_ascii_lowercase();
    let store = publisher_store(&e.publisher)
        .or_else(|| uninstall.contains("eainstaller").then_some("EA app"))
        .or_else(|| (uninstall.contains("blizzard uninstaller") || uninstall.contains("battle.net")).then_some("Battle.net"))
        .or_else(|| (uninstall.contains("goggalaxy") || uninstall.contains("gog.exe")).then_some("GOG"))?;
    let location = e.location.trim().trim_matches('"');
    let want = norm(&clean_name(name));
    let exe = exe_of(&e.icon)
        .map(|x| expand_env(&x))
        .filter(|x| named(Path::new(x), &want) || !bad_exe(Path::new(x)))
        .or_else(|| Some(location).filter(|l| !l.is_empty()).and_then(|l| best_exe(Path::new(l))))?;
    let own_dir = Path::new(&exe).parent().filter(|p| p.is_dir()).map(Path::to_path_buf);
    let dir = if location.is_empty() { own_dir } else { Some(PathBuf::from(location)) };
    // Pour GOG, le fichier `goggame-<id>.info` donne le vrai nom du jeu, plus fiable que l'entrée Windows.
    let name = if store == "GOG" { dir.as_deref().and_then(gog_info_name).unwrap_or_else(|| name.to_string()) } else { name.to_string() };
    let mut out = found(store, exe, &name, dir.as_deref().unwrap_or(Path::new("")));
    if out.dir.as_deref() == Some("") {
        out.dir = None;
    }
    Some(out)
}

/// Éditeur Windows → magasin. Une seule table, testée, plutôt qu'une cascade de conditions.
fn publisher_store(publisher: &str) -> Option<&'static str> {
    match publisher.trim() {
        "Electronic Arts" | "EA Swiss Sàrl" => Some("EA app"),
        "Blizzard Entertainment" | "Blizzard Entertainment, Inc." => Some("Battle.net"),
        "Rockstar Games" => Some("Rockstar"),
        "Legacy Games" => Some("Legacy Games"),
        "GOG.com" | "GOG sp. z o.o." | "GOG" => Some("GOG"),
        // Amazon n'est pas mappé par éditeur : ses jeux ont un identifiant produit
        // (`amzn1...`) qui ne se lance qu'en URI, jamais par un chemin d'exécutable.
        _ => None,
    }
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
    "galaxyclient",
    "amazongames",
];

fn bad_exe(p: &Path) -> bool {
    let stem = p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default();
    BAD.iter().any(|b| stem.contains(b))
}

fn named(p: &Path, want: &str) -> bool {
    let n = norm(&p.file_stem().map(|s| s.to_string_lossy().to_lowercase()).unwrap_or_default());
    n.len() >= 3 && !want.is_empty() && (want.contains(&n) || n.contains(want))
}

/// Lit les entrées de désinstallation Windows et rend leur état de lecture :
/// une racine absente (`NotFound`) est normale, toute autre erreur rend le registre
/// partiel (ou en erreur si aucune racine n'a pu être lue).
fn uninstall_entries() -> (Vec<Entry>, SourceReport) {
    let roots = [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
    ];
    let mut out = vec![];
    let mut read = 0usize;
    let mut failed: Vec<&str> = vec![];
    for (hive, path) in roots {
        let root = match RegKey::predef(hive).open_subkey(path) {
            Ok(root) => root,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => {
                failed.push(path);
                continue;
            }
        };
        let mut root_ok = true;
        for key in root.enum_keys() {
            let Ok(key) = key else {
                root_ok = false;
                continue;
            };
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
        if root_ok {
            read += 1;
        } else {
            failed.push(path);
        }
    }
    let report = if failed.is_empty() {
        SourceReport::complete("Registre Windows")
    } else if read == 0 {
        SourceReport::error("Registre Windows", format!("registre de désinstallation illisible : {}", failed.join(", ")))
    } else {
        SourceReport::partial("Registre Windows", format!("registre de désinstallation partiellement illisible : {}", failed.join(", ")))
    };
    (out, report)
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

/// Lit le registre GOG installé (`GOG.com\Games`). Clé absente = GOG non installé
/// (`Unavailable`) ; toute autre erreur de lecture est une `Error`.
fn gog() -> (Vec<Found>, SourceReport) {
    let root = match RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\GOG.com\Games") {
        Ok(root) => root,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return (vec![], SourceReport::unavailable("GOG")),
        Err(_) => return (vec![], SourceReport::error("GOG", "registre GOG.com\\Games illisible")),
    };
    let mut out = vec![];
    let mut complete = true;
    for id in root.enum_keys() {
        let Ok(id) = id else {
            complete = false;
            continue;
        };
        let k = match root.open_subkey(&id) {
            Ok(k) => k,
            Err(_) => continue,
        };
        let get = |v: &str| k.get_value::<String, _>(v).unwrap_or_default();
        if !get("dependsOn").trim().is_empty() {
            continue;
        }
        let path = get("path");
        let Some(id) = exe_of(&get("exe")) else { continue };
        let name = get("gameName");
        if name.trim().is_empty() {
            continue;
        }
        out.push(Found { store: "GOG", id, name, dir: (!path.is_empty()).then_some(path), ..Default::default() });
    }
    let report = if complete {
        SourceReport::complete("GOG")
    } else {
        SourceReport::error("GOG", "énumération du registre GOG.com\\Games interrompue")
    };
    (out, report)
}

fn amazon() -> (Vec<Found>, SourceReport) {
    let Some(base) = crate::paths::localappdata() else { return (vec![], SourceReport::unavailable("Amazon Games")) };
    let db = base.join(r"Amazon Games\Data\Games\Sql\GameInstallInfo.sqlite");
    if !db.is_file() {
        return (vec![], SourceReport::unavailable("Amazon Games"));
    }
    match amazon_from(&db) {
        Some(games) => (games, SourceReport::complete("Amazon Games")),
        None => (vec![], SourceReport::error("Amazon Games", "base GameInstallInfo.sqlite illisible")),
    }
}

fn amazon_from(db: &Path) -> Option<Vec<Found>> {
    if !db.is_file() {
        return Some(vec![]);
    }
    let read = |conn: &rusqlite::Connection| -> Option<Vec<Found>> {
        let mut stmt = conn.prepare("SELECT Id, ProductTitle, InstallDirectory FROM DbSet WHERE Installed = 1").ok()?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Found { store: "Amazon Games", id: r.get(0)?, name: r.get(1)?, dir: r.get(2).ok(), ..Default::default() })
            })
            .ok()?;
        rows.collect::<rusqlite::Result<_>>().ok()
    };
    // Amazon met à jour sa base pendant les téléchargements : on patiente, puis on lit une copie.
    read_db(db, read)
}

/// Lit `goggame-<id>.info` : identifiant GOG et nom du jeu.
pub fn parse_gog_info(json: &str) -> Option<(String, String)> {
    let v: Value = serde_json::from_str(json).ok()?;
    let id = match v.get("gameId")? {
        Value::Number(n) => n.to_string(),
        Value::String(s) if !s.trim().is_empty() => s.trim().to_string(),
        _ => return None,
    };
    let name = v.get("name").and_then(Value::as_str).unwrap_or_default().trim().to_string();
    Some((id, name))
}

/// Nom du jeu depuis le fichier `goggame-*.info` du dossier d'installation.
fn gog_info_name(dir: &Path) -> Option<String> {
    for entry in std::fs::read_dir(dir).ok()?.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        if !(name.starts_with("goggame-") && name.ends_with(".info")) {
            continue;
        }
        if entry.metadata().map(|m| m.len()).unwrap_or(0) > 256 * 1024 {
            continue;
        }
        let Ok(raw) = std::fs::read_to_string(entry.path()) else { continue };
        if let Some((_, jeu)) = parse_gog_info(&raw).filter(|(_, n)| !n.is_empty()) {
            return Some(jeu);
        }
    }
    None
}

/// Racine des métadonnées Riot (`...\Riot Games\Metadata`).
/// `Ok(None)` = racine absente (normal) ; `Err` = erreur de lecture.
fn riot_metadata_root() -> std::io::Result<Option<PathBuf>> {
    let root = crate::paths::programdata().join(r"Riot Games\Metadata");
    match std::fs::read_dir(&root) {
        Ok(_) => Ok(Some(root)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

/// Lit une fiche de métadonnées Riot : (produit, patchline, dossier installé).
/// Le nom du dossier sert de repli quand le JSON ne donne pas le produit.
pub fn parse_riot_metadata(dir_name: &str, json: &str) -> Option<(String, String, String)> {
    let v: Value = serde_json::from_str(json).ok()?;
    let text = |k: &str| v.get(k).and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
    let (mut product, mut patch) = (text("product"), text("patchline"));
    if (product.is_none() || patch.is_none())
        && let Some((p, l)) = dir_name.split_once('.')
    {
        product.get_or_insert_with(|| p.to_string());
        patch.get_or_insert_with(|| l.to_string());
    }
    let product = product?.to_ascii_lowercase();
    let patch = patch.unwrap_or_else(|| "live".into()).to_ascii_lowercase();
    let ok = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    if !ok(&product) || !ok(&patch) {
        return None;
    }
    let dir = text("product_install_full_path").or_else(|| text("product_install_root")).or_else(|| text("patchline_install_full_path"))?;
    // Le dossier doit être un chemin local absolu : jamais un relatif, jamais un partage réseau.
    let path = Path::new(&dir);
    if !path.is_absolute() || dir.starts_with(r"\\") {
        return None;
    }
    Some((product, patch, dir))
}

/// `RiotClientServices.exe` se trouve dans le dossier voisin « Riot Client ».
fn riot_client(install: &Path) -> Option<PathBuf> {
    let mut dir = install.parent()?;
    for _ in 0..5 {
        let candidate = dir.join(r"Riot Client\RiotClientServices.exe");
        if candidate.is_file() {
            return Some(candidate);
        }
        dir = dir.parent()?;
    }
    None
}

fn riot_name(product: &str) -> Option<String> {
    let name = match product.to_ascii_lowercase().as_str() {
        "riot_client" => return None,
        "valorant" => "VALORANT",
        "league_of_legends" => "League of Legends",
        "teamfight_tactics" => "Teamfight Tactics",
        "bacon" => "Legends of Runeterra",
        _ => return Some(clean_name(product)),
    };
    Some(name.to_string())
}

/// Jeux Riot lus dans les métadonnées (`ProgramData\Riot Games\Metadata`).
/// Racine absente = normal (`Unavailable`) ; erreur de lecture = `Partial` (des jeux
/// peuvent manquer, on ne conclut pas qu'ils ont disparu).
fn riot_metadata_games() -> (Vec<Found>, SourceReport) {
    match riot_metadata_root() {
        Ok(Some(root)) => {
            let (out, complete) = riot_metadata_games_checked(&root);
            let report = if complete {
                SourceReport::complete("Riot")
            } else {
                SourceReport::partial("Riot", "métadonnées Riot partiellement illisibles")
            };
            (out, report)
        }
        Ok(None) => (vec![], SourceReport::unavailable("Riot")),
        Err(_) => (vec![], SourceReport::partial("Riot", "métadonnées Riot illisibles")),
    }
}

/// Seam de test : les mêmes jeux, sans l'état de complétude (voir `riot_metadata_games_checked`).
#[cfg(test)]
fn riot_metadata_games_from(root: &Path) -> Vec<Found> {
    riot_metadata_games_checked(root).0
}

/// Lit les fiches de métadonnées Riot. Le booléen est faux si une lecture a échoué
/// (entrée, sous-dossier, fiche illisible) : des jeux peuvent alors manquer.
fn riot_metadata_games_checked(root: &Path) -> (Vec<Found>, bool) {
    let mut out = vec![];
    let mut complete = true;
    let entries = match std::fs::read_dir(root) {
        Ok(entries) => entries,
        Err(_) => return (out, false),
    };
    for entry in entries {
        let Ok(entry) = entry else {
            complete = false;
            continue;
        };
        let dir_name = entry.file_name().to_string_lossy().to_string();
        let files = match std::fs::read_dir(entry.path()) {
            Ok(files) => files,
            Err(_) => {
                complete = false;
                continue;
            }
        };
        for f in files {
            let Ok(f) = f else {
                complete = false;
                continue;
            };
            if f.path().extension().is_none_or(|e| e != "json") {
                continue;
            }
            if f.metadata().map(|m| m.len()).unwrap_or(0) > 512 * 1024 {
                continue;
            }
            let raw = match std::fs::read_to_string(f.path()) {
                Ok(raw) => raw,
                Err(_) => {
                    complete = false;
                    continue;
                }
            };
            let Some((product, patch, dir)) = parse_riot_metadata(&dir_name, &raw) else { continue };
            let install = Path::new(&dir);
            let Some(name) = riot_name(&product) else { continue };
            if !install.is_dir() {
                continue;
            }
            // Sans le client Riot, l'identifiant ne serait pas lançable : on n'ajoute rien.
            let Some(exe) = riot_client(install) else { continue };
            out.push(found("Riot", format!("{}|{product}|{patch}", exe.display()), &name, install));
        }
    }
    (out, complete)
}

/// Sous-clés de `Blizzard Entertainment` qui ne sont pas des jeux.
fn blizzard_key_ignored(name: &str) -> bool {
    matches!(name.to_ascii_lowercase().as_str(), "battle.net" | "agent" | "blizzard browser" | "blizzard error" | "blizzard entertainment")
}

/// Identifiants de contenu EA lus dans `__Installer\installerdata.xml`.
pub fn parse_ea_content_ids(xml: &str) -> Vec<String> {
    let mut out = vec![];
    let mut rest = xml;
    while let Some(at) = rest.find("<contentID>") {
        let start = at + "<contentID>".len();
        let Some(end) = rest[start..].find("</contentID>") else { break };
        let id = rest[start..start + end].trim();
        if !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
            out.push(id.to_string());
        }
        rest = &rest[start + end..];
    }
    out
}

/// Jeux EA app installés : dossiers `EA Games\<jeu>\__Installer\installerdata.xml`.
/// L'entrée de désinstallation ne suffit pas : l'EA app en crée de moins en moins.
/// Dossier `EA Games` absent = normal ; `read_dir` en échec = `EA app` `Partial`.
fn ea_games() -> (Vec<Found>, SourceReport) {
    let mut bases: Vec<PathBuf> = vec![];
    let mut failed: Vec<PathBuf> = vec![];
    for base in crate::paths::program_files().into_iter().map(|p| p.join("EA Games")) {
        match std::fs::read_dir(&base) {
            Ok(_) => bases.push(base),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => failed.push(base),
        }
    }
    bases.sort();
    bases.dedup();
    let report = if !failed.is_empty() {
        let noms: Vec<String> = failed.iter().map(|p| p.display().to_string()).collect();
        SourceReport::partial("EA app", format!("dossiers EA Games illisibles : {}", noms.join(", ")))
    } else if bases.is_empty() {
        SourceReport::unavailable("EA app")
    } else {
        SourceReport::complete("EA app")
    };
    (ea_games_from(&bases), report)
}

fn ea_games_from(bases: &[PathBuf]) -> Vec<Found> {
    let mut out = vec![];
    for base in bases {
        for entry in std::fs::read_dir(base).into_iter().flatten().flatten() {
            let dir = entry.path();
            let manifest = dir.join(r"__Installer\installerdata.xml");
            if !dir.is_dir() {
                continue;
            }
            // Un vrai jeu EA porte au moins un identifiant de contenu dans son manifeste.
            let Ok(xml) = std::fs::read_to_string(&manifest) else { continue };
            if parse_ea_content_ids(&xml).is_empty() {
                continue;
            }
            let Some(exe) = best_exe(&dir) else { continue };
            let name = clean_name(&entry.file_name().to_string_lossy());
            if name.is_empty() {
                continue;
            }
            out.push(found("EA app", exe, &name, &dir));
        }
    }
    out
}

/// Délai maximal du scan des disques : un disque réseau lent ne doit pas bloquer le démarrage.
static SCAN_DEADLINE: Mutex<Option<std::time::Instant>> = Mutex::new(None);
static SCAN_TRUNCATED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn scan_begin(secs: u64) {
    if let Ok(mut d) = SCAN_DEADLINE.lock() {
        *d = Some(std::time::Instant::now() + std::time::Duration::from_secs(secs));
    }
    SCAN_TRUNCATED.store(false, std::sync::atomic::Ordering::Relaxed);
}

fn scan_clear() {
    if let Ok(mut d) = SCAN_DEADLINE.lock() {
        *d = None;
    }
    SCAN_TRUNCATED.store(false, std::sync::atomic::Ordering::Relaxed);
}

fn scan_truncated() -> bool {
    SCAN_TRUNCATED.load(std::sync::atomic::Ordering::Relaxed)
}

/// Signale que le scan n'a pas pu tout lire (plafond ou lecture en échec) :
/// un jeu absent du résultat ne peut pas être considéré comme disparu.
fn mark_truncated() {
    SCAN_TRUNCATED.store(true, std::sync::atomic::Ordering::Relaxed);
}

fn scan_expired() -> bool {
    SCAN_DEADLINE.lock().ok().and_then(|d| *d).is_some_and(|t| std::time::Instant::now() > t)
}

/// Lit une base SQLite d'un client qui peut l'écrire en même temps : on patiente (`busy_timeout`),
/// puis on lit une copie si la base reste verrouillée. La copie temporaire est toujours supprimée.
fn read_db<R>(db: &Path, read: impl Fn(&rusqlite::Connection) -> Option<R>) -> Option<R> {
    let flags = rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY;
    if let Ok(conn) = rusqlite::Connection::open_with_flags(db, flags)
        && let Ok(_) = conn.busy_timeout(std::time::Duration::from_secs(2))
        && let Some(out) = read(&conn)
    {
        return Some(out);
    }
    let name = db.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "base.db".into());
    let tmp = std::env::temp_dir().join(format!("manette-{}-{name}", std::process::id()));
    if std::fs::copy(db, &tmp).is_err() {
        return None;
    }
    // Une base en mode WAL n'est lisible qu'avec ses fichiers annexes.
    for suffix in ["-wal", "-shm"] {
        let src = PathBuf::from(format!("{}{suffix}", db.display()));
        if src.is_file() {
            let _ = std::fs::copy(&src, PathBuf::from(format!("{}{suffix}", tmp.display())));
        }
    }
    let out = (|| {
        let conn = rusqlite::Connection::open_with_flags(&tmp, flags).ok()?;
        let _ = conn.busy_timeout(std::time::Duration::from_secs(2));
        read(&conn)
    })();
    for path in [tmp.clone(), PathBuf::from(format!("{}-wal", tmp.display())), PathBuf::from(format!("{}-shm", tmp.display()))] {
        let _ = std::fs::remove_file(path);
    }
    out
}

/// Jeux Battle.net installés, repérés par le registre Blizzard (complète les entrées de désinstallation).
/// Racines absentes : normal, Battle.net reste alimenté par le registre de désinstallation.
/// Erreur de lecture d'une racine : `Battle.net` `Partial`.
fn blizzard() -> (Vec<Found>, SourceReport) {
    let mut out = vec![];
    let mut read = 0usize;
    let mut failed: Vec<&str> = vec![];
    for path in [r"SOFTWARE\WOW6432Node\Blizzard Entertainment", r"SOFTWARE\Blizzard Entertainment"] {
        let root = match RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(path) {
            Ok(root) => root,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => {
                failed.push(path);
                continue;
            }
        };
        let mut root_ok = true;
        for name in root.enum_keys() {
            let Ok(name) = name else {
                root_ok = false;
                continue;
            };
            if blizzard_key_ignored(&name) {
                continue;
            }
            let Ok(k) = root.open_subkey(&name) else { continue };
            let dir = ["InstallPath", "GamePath", "InstallLocation"]
                .iter()
                .filter_map(|v| k.get_value::<String, _>(*v).ok())
                .map(|d| d.trim().trim_matches('"').to_string())
                .find(|d| !d.is_empty() && Path::new(d).is_dir());
            let Some(dir) = dir else { continue };
            let path = Path::new(&dir);
            if let Some(exe) = best_exe(path) {
                out.push(found("Battle.net", exe, &name, path));
            }
        }
        if root_ok {
            read += 1;
        } else {
            failed.push(path);
        }
    }
    let report = if !failed.is_empty() {
        SourceReport::partial("Battle.net", format!("registre Blizzard partiellement illisible : {}", failed.join(", ")))
    } else if read > 0 {
        SourceReport::complete("Battle.net")
    } else {
        SourceReport::unavailable("Battle.net")
    };
    (out, report)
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

/// Jeux Xbox : registre `GamingServices` + manifestes des paquets.
/// Racine absente = Xbox absent (`Unavailable`) ; autre erreur = `Error` ; lue = `Complete`.
fn xbox() -> (Vec<Found>, SourceReport) {
    let root = match RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\Microsoft\GamingServices\PackageRepository\Root") {
        Ok(root) => root,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return (vec![], SourceReport::unavailable("Xbox")),
        Err(_) => return (vec![], SourceReport::error("Xbox", "registre GamingServices illisible")),
    };
    let content = xbox_content_dirs();
    let mut out = vec![];
    let mut complete = true;
    for group in root.enum_keys() {
        let Ok(group) = group else {
            complete = false;
            continue;
        };
        let Ok(gk) = root.open_subkey(&group) else { continue };
        for p in gk.enum_keys() {
            let Ok(p) = p else {
                complete = false;
                continue;
            };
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
    let report = if complete {
        SourceReport::complete("Xbox")
    } else {
        SourceReport::error("Xbox", "énumération du registre GamingServices interrompue")
    };
    (out, report)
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
    let dir = if crate::paths::active() {
        // Bac à sable : le lanceur est simulé au chemin d'installation habituel.
        crate::paths::program_files().into_iter().map(|p| p.join(r"Ubisoft\Ubisoft Game Launcher")).find(|p| p.is_dir())
    } else {
        RegKey::predef(HKEY_LOCAL_MACHINE)
            .open_subkey(r"SOFTWARE\WOW6432Node\Ubisoft\Launcher")
            .and_then(|k| k.get_value::<String, _>("InstallDir"))
            .ok()
            .map(PathBuf::from)
    };
    dir.and_then(|dir| std::fs::read(dir.join(r"cache\configuration\configurations")).ok())
        .map(|raw| parse_ubisoft(&raw))
        .unwrap_or_default()
}

fn appdata(rel: &str) -> Option<PathBuf> {
    crate::paths::appdata().map(|a| a.join(rel))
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
        let rd = match std::fs::read_dir(&d) {
            Ok(rd) => rd,
            Err(_) => {
                // Un dossier illisible peut cacher l'exécutable principal du jeu.
                mark_truncated();
                continue;
            }
        };
        for e in rd {
            let Ok(e) = e else {
                mark_truncated();
                continue;
            };
            seen += 1;
            if seen > 4000 {
                mark_truncated();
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

/// Jeux itch.io : base `butler.db`. Base absente = `Unavailable` ; présente et lue =
/// `Complete` ; présente mais illisible/corrompue = `Error`.
fn itch() -> (Vec<Found>, SourceReport) {
    let Some(base) = crate::paths::appdata() else { return (vec![], SourceReport::unavailable("itch.io")) };
    let db = base.join(r"itch\db\butler.db");
    if !db.is_file() {
        return (vec![], SourceReport::unavailable("itch.io"));
    }
    match itch_from(&db) {
        Some(games) => (games, SourceReport::complete("itch.io")),
        None => (vec![], SourceReport::error("itch.io", "base butler.db illisible")),
    }
}

fn itch_from(db: &Path) -> Option<Vec<Found>> {
    if !db.is_file() {
        return Some(vec![]);
    }
    let read = |conn: &rusqlite::Connection| -> Option<Vec<(String, String, String, String)>> {
        let mut stmt = conn
            .prepare(
                "SELECT coalesce(g.title, ''), l.path, c.install_folder_name, coalesce(c.verdict, '') FROM caves c
             JOIN install_locations l ON l.id = c.install_location_id LEFT JOIN games g ON g.id = c.game_id",
            )
            .ok()?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)))
            .ok()?;
        rows.collect::<rusqlite::Result<_>>().ok()
    };
    // itch.io verrouille sa base quand l'app tourne : on patiente, puis on lit une copie.
    let rows = read_db(db, read)?;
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

fn heroic() -> (Vec<Found>, SourceReport) {
    match appdata("heroic") {
        Some(base) if base.is_dir() => heroic_from(&base),
        _ => (vec![], SourceReport::unavailable("Heroic")),
    }
}

/// Traite les quatre sous-sources Heroic **indépendamment** : un fichier absent est normal,
/// un fichier illisible ou invalide est signalé (`Partial`, avec le fichier en cause) sans
/// annuler les autres. Base absente = `Unavailable` ; tout lu = `Complete`.
fn heroic_from(base: &Path) -> (Vec<Found>, SourceReport) {
    if !base.is_dir() {
        return (vec![], SourceReport::unavailable("Heroic"));
    }
    let mut out = vec![];
    let mut failed: Vec<&'static str> = vec![];

    // 1. Legendary : objet { app: { title, install_path, is_dlc } }.
    const LEGENDARY: &str = r"legendaryConfig\legendary\installed.json";
    match read_json(&base.join(LEGENDARY)) {
        None => failed.push(LEGENDARY),
        Some(v) if v.is_null() => {}
        Some(v) => match v.as_object() {
            Some(map) => {
                for (app, v) in map {
                    let dir = v["install_path"].as_str().unwrap_or_default();
                    if v["is_dlc"] != true && !dir.is_empty() && Path::new(dir).is_dir() {
                        out.push(found("Heroic", format!("legendary|{app}"), v["title"].as_str().unwrap_or_default(), Path::new(dir)));
                    }
                }
            }
            None => failed.push(LEGENDARY),
        },
    }

    // 2. GOG via Heroic : { installed: [ { appName, install_path, platform } ] }.
    const HEROIC_GOG: &str = r"gog_store\installed.json";
    match read_json(&base.join(HEROIC_GOG)) {
        None => failed.push(HEROIC_GOG),
        Some(v) if v.is_null() => {}
        Some(v) => match v["installed"].as_array() {
            Some(list) => {
                for v in list {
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
            }
            None => failed.push(HEROIC_GOG),
        },
    }

    // 3. Amazon via Heroic : `nile_config\nile\installed.json` (tableau nu) ; titres dans le cache.
    const NILE: &str = r"nile_config\nile\installed.json";
    match read_json(&base.join(NILE)) {
        None => failed.push(NILE),
        Some(v) if v.is_null() => {}
        Some(v) => match v.as_array() {
            Some(arr) => {
                let titles: HashMap<String, String> =
                    read_json(&base.join(r"store_cache\nile_library.json")).unwrap_or(Value::Null)["library"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|g| Some((g["app_name"].as_str()?.to_string(), g["title"].as_str()?.trim().to_string())))
                        .filter(|(_, n)| !n.is_empty())
                        .collect();
                for v in arr {
                    let (id, path) = (v["id"].as_str().unwrap_or_default(), Path::new(v["path"].as_str().unwrap_or_default()));
                    if id.is_empty() || !path.is_dir() {
                        continue;
                    }
                    let name = titles
                        .get(id)
                        .cloned()
                        .unwrap_or_else(|| path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
                    out.push(found("Heroic", format!("nile|{id}"), &name, path));
                }
            }
            None => failed.push(NILE),
        },
    }

    // 4. Applications ajoutées à la main : { games: [ { app_name, title, install.executable } ] }.
    const SIDELOAD: &str = r"sideload_apps\library.json";
    match read_json(&base.join(SIDELOAD)) {
        None => failed.push(SIDELOAD),
        Some(v) if v.is_null() => {}
        Some(v) => match v["games"].as_array() {
            Some(list) => {
                for v in list {
                    let (app, exe) =
                        (v["app_name"].as_str().unwrap_or_default(), Path::new(v["install"]["executable"].as_str().unwrap_or_default()));
                    if !app.is_empty() && exe.is_file() {
                        out.push(found(
                            "Heroic",
                            format!("sideload|{app}"),
                            v["title"].as_str().unwrap_or_default(),
                            exe.parent().unwrap_or(exe),
                        ));
                    }
                }
            }
            None => failed.push(SIDELOAD),
        },
    }

    let report = if failed.is_empty() {
        SourceReport::complete("Heroic")
    } else {
        SourceReport::partial("Heroic", format!("fichier(s) illisible(s) : {}", failed.join(", ")))
    };
    (out, report)
}

/// Jeux Humble : `config.json`. Fichier absent = `Unavailable` ; illisible ou invalide
/// (`null`, JSON corrompu, fichier trop gros) = `Error` ; présent et lu = `Complete`.
fn humble() -> (Vec<Found>, SourceReport) {
    let Some(p) = appdata(r"Humble App\config.json") else { return (vec![], SourceReport::unavailable("Humble")) };
    if !p.is_file() {
        return (vec![], SourceReport::unavailable("Humble"));
    }
    match read_json(&p) {
        Some(v) if !v.is_null() => (humble_from(&v), SourceReport::complete("Humble")),
        _ => (vec![], SourceReport::error("Humble", "config.json illisible ou invalide")),
    }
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

/// Scan des dossiers de jeux sur les disques. Le budget de 8 s (`scan_begin`) est démarré
/// par `installed()` et couvre l'ensemble du scan ; appelée seule (tests), cette fonction
/// n'a pas d'échéance : `complete` ne reflète alors que les plafonds et lectures en échec.
pub fn disk_games(skip: &HashSet<String>) -> (Vec<Found>, bool) {
    let mut roots: Vec<PathBuf> = vec![];
    for letter in local_drives() {
        let drive = PathBuf::from(format!("{letter}:\\"));
        // Lecteur amovible non prêt (carte mémoire, clé USB vide) : il est hors ligne, pas en
        // échec de lecture. Ses jeux « Dossier » restent protégés du prune par `drive_online`.
        if !drive.exists() {
            continue;
        }
        let entries = match std::fs::read_dir(&drive) {
            Ok(entries) => entries,
            Err(_) => {
                // Un lecteur présent mais illisible peut cacher un dossier de jeux.
                mark_truncated();
                continue;
            }
        };
        for entry in entries {
            match entry {
                Ok(entry) => {
                    let path = entry.path();
                    if path.file_name().is_some_and(|n| games_root(&n.to_string_lossy())) {
                        roots.push(path);
                    }
                }
                // Même logique que pour le lecteur : une entrée illisible sur un lecteur toujours
                // présent est un vrai échec ; s'il a disparu, il est simplement hors ligne.
                Err(_) if drive.exists() => mark_truncated(),
                Err(_) => {}
            }
        }
    }
    if let Some(home) = std::env::var_os("USERPROFILE") {
        roots.push(Path::new(&home).join("Games"));
    }
    let mut found = vec![];
    for root in roots {
        match std::fs::metadata(&root) {
            Ok(m) if m.is_dir() => found.extend(games_in(&root, skip, 0)),
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
            Err(_) => mark_truncated(),
        }
    }
    let complete = !scan_truncated();
    scan_clear();
    (found, complete)
}

fn games_root(name: &str) -> bool {
    let n = name.to_lowercase();
    ["jeux", "games", "game", "mes jeux", "spiele", "juegos", "jogos", "giochi", "gry", "игры"].contains(&n.as_str())
        || ["jeux ", "games ", "jeux-", "games-", "jeux_", "games_"].iter().any(|p| n.starts_with(p))
}

fn games_in(root: &Path, skip: &HashSet<String>, depth: u8) -> Vec<Found> {
    if scan_expired() {
        mark_truncated();
        return vec![];
    }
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
    let rd = match std::fs::read_dir(root) {
        Ok(rd) => rd,
        Err(_) => {
            // Racine (ou sous-dossier en récursion) illisible : des jeux peuvent manquer.
            mark_truncated();
            return vec![];
        }
    };
    let mut paths: Vec<PathBuf> = vec![];
    for entry in rd {
        match entry {
            Ok(entry) => paths.push(entry.path()),
            Err(_) => mark_truncated(),
        }
    }
    paths
        .into_iter()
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

/// Itérateur sur les exécutables d'un dossier, plafonné à 400 entrées lues.
/// Signale la troncature si le plafond est atteint ou si une lecture échoue.
struct ExesIn {
    rd: Option<std::fs::ReadDir>,
    vus: usize,
}

impl Iterator for ExesIn {
    type Item = PathBuf;

    fn next(&mut self) -> Option<PathBuf> {
        loop {
            let entry = {
                let rd = self.rd.as_mut()?;
                rd.next()
            };
            let entry = match entry {
                Some(Ok(entry)) => entry,
                Some(Err(_)) => {
                    mark_truncated();
                    continue;
                }
                None => return None,
            };
            self.vus += 1;
            if self.vus > 400 {
                mark_truncated();
                self.rd = None;
                return None;
            }
            let p = entry.path();
            if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) && !bad_exe(&p) {
                return Some(p);
            }
        }
    }
}

fn exes_in(d: &Path) -> ExesIn {
    let rd = match std::fs::read_dir(d) {
        Ok(rd) => Some(rd),
        Err(_) => {
            mark_truncated();
            None
        }
    };
    ExesIn { rd, vus: 0 }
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

/// Rang d'un statut : plus il est élevé, plus il est « pire » (Error > Partial > Complete > Unavailable).
fn status_rank(status: SourceStatus) -> u8 {
    match status {
        SourceStatus::Unavailable => 0,
        SourceStatus::Complete => 1,
        SourceStatus::Partial => 2,
        SourceStatus::Error => 3,
    }
}

/// Pire des deux statuts (Error > Partial > Complete > Unavailable).
fn worse_status(a: SourceStatus, b: SourceStatus) -> SourceStatus {
    if status_rank(b) > status_rank(a) { b } else { a }
}

/// Fusionne des rapports par source : un seul rapport par source, le pire statut gagne
/// (à statut égal, le premier détail est conservé) ; l'ordre de première apparition est gardé.
fn merge_reports(reports: impl IntoIterator<Item = SourceReport>) -> Vec<SourceReport> {
    let mut out: Vec<SourceReport> = vec![];
    for report in reports {
        if let Some(prev) = out.iter_mut().find(|p| p.source == report.source) {
            if worse_status(prev.status, report.status) != prev.status {
                *prev = report;
            }
        } else {
            out.push(report);
        }
    }
    out
}

/// Rapport final : une entrée par magasin attendu (ordre de `DETECTED`), puis
/// « Registre Windows ». Un magasin sans sous-détecteur présent est `Unavailable`.
fn finalize_reports(reports: Vec<SourceReport>) -> Vec<SourceReport> {
    let merged = merge_reports(reports);
    SCANNED_STORES
        .into_iter()
        .chain(["Registre Windows"])
        .map(|source| merged.iter().find(|r| r.source == source).cloned().unwrap_or_else(|| SourceReport::unavailable(source)))
        .collect()
}

/// Détecte les jeux installés (hors Steam/Epic) et rend un rapport par source.
/// Le budget de 8 s est démarré ici : il couvre aussi le scan des disques qui suit.
pub fn installed() -> (Vec<Found>, Vec<SourceReport>) {
    scan_begin(8);
    // En bac à sable, on ne lit ni le registre ni les paquets AppX de la vraie machine :
    // seules les sources en fichiers (fixtures) sont prises en compte.
    let simulated = crate::paths::active();
    let (entries, registre) = if simulated { (vec![], SourceReport::unavailable("Registre Windows")) } else { uninstall_entries() };
    let mut found: Vec<Found> = if simulated { vec![] } else { entries.iter().filter_map(classify).collect() };
    let mut reports: Vec<SourceReport> = vec![];
    // Le registre Blizzard complète les entrées de désinstallation : on n'ajoute pas un jeu déjà connu.
    let mut seen: HashSet<(String, String)> = found.iter().map(|f| (f.store.to_string(), norm(&f.name))).collect();
    if !simulated {
        let (jeux, report) = gog();
        found.extend(jeux);
        reports.push(report);
        let (jeux, report) = xbox();
        found.extend(jeux);
        reports.push(report);
        let (jeux, report) = blizzard();
        found.extend(jeux.into_iter().filter(|f| seen.insert((f.store.to_string(), norm(&f.name)))));
        reports.push(report);
    }
    let (jeux, report) = riot_metadata_games();
    found.extend(jeux);
    reports.push(report);
    let (jeux, report) = ea_games();
    found.extend(jeux);
    reports.push(report);
    for (jeux, report) in [amazon(), itch(), heroic(), humble()] {
        found.extend(jeux);
        reports.push(report);
    }
    // Un scan d'exécutables tronqué (plafonds ou lectures en échec) peut faire manquer des
    // jeux alimentés par le registre : on le signale et on bloque leur balayage.
    let mut registre = registre;
    if scan_truncated() && status_rank(SourceStatus::Partial) > status_rank(registre.status) {
        registre = SourceReport::partial("Registre Windows", "recherche d'exécutables interrompue");
    }
    reports.push(registre.clone());
    // Les magasins du registre de désinstallation héritent de son état (erreur, troncature).
    for store in UNINSTALL_STORES {
        reports.push(SourceReport { source: store, status: registre.status, detail: registre.detail.clone() });
    }
    (dedupe_installed(found), finalize_reports(reports))
}

/// Clé de comparaison d'un identifiant : insensible à la casse et aux séparateurs de chemin,
/// et pour Riot au format `exe|produit|patchline`.
fn id_key(store: &str, id: &str) -> String {
    if store == "Riot" {
        return id.split('|').map(|p| p.to_ascii_lowercase().replace('/', "\\")).collect::<Vec<_>>().join("|");
    }
    if id.contains('\\') || id.contains('/') {
        return id.trim_start_matches(r"\\?\").replace('/', "\\").to_ascii_lowercase();
    }
    id.to_ascii_lowercase()
}

/// Fusione les doublons d'un même magasin (deux sources pour le même jeu) en gardant le plus d'infos.
pub fn dedupe_installed(mut found: Vec<Found>) -> Vec<Found> {
    found.sort_by(|a, b| (a.store, id_key(a.store, &a.id)).cmp(&(b.store, id_key(b.store, &b.id))));
    let mut out: Vec<Found> = Vec::with_capacity(found.len());
    for f in found {
        let same = out.last().is_some_and(|p| p.store == f.store && id_key(p.store, &p.id) == id_key(f.store, &f.id));
        if same {
            let prev = out.last_mut().expect("élément présent");
            if prev.dir.as_deref().is_none_or(str::is_empty) && f.dir.as_deref().is_some_and(|d| !d.is_empty()) {
                prev.dir = f.dir;
            }
            if prev.size.is_none() {
                prev.size = f.size;
            }
            if prev.update_size.is_none() {
                prev.update_size = f.update_size;
            }
            continue;
        }
        out.push(f);
    }
    out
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

    #[test]
    fn editeurs_mappes_aux_magasins() {
        assert_eq!(publisher_store("Electronic Arts"), Some("EA app"));
        assert_eq!(publisher_store("EA Swiss Sàrl"), Some("EA app"));
        assert_eq!(publisher_store("Blizzard Entertainment"), Some("Battle.net"));
        assert_eq!(publisher_store("Rockstar Games"), Some("Rockstar"));
        assert_eq!(publisher_store("Legacy Games"), Some("Legacy Games"));
        assert_eq!(publisher_store("GOG.com"), Some("GOG"));
        assert_eq!(publisher_store("GOG sp. z o.o."), Some("GOG"));
        // Amazon n'est pas mappé par éditeur : ses jeux se lancent par identifiant produit.
        assert_eq!(publisher_store("Amazon Games"), None);
        assert_eq!(publisher_store("Amazon.com Services LLC"), None);
        assert_eq!(publisher_store("Microsoft Corporation"), None);
        assert_eq!(publisher_store(""), None);
    }

    #[test]
    fn gog_info_lu() {
        let (id, nom) = parse_gog_info(r#"{"gameId":"1207664643","name":"The Witcher 3"}"#).unwrap();
        assert_eq!((id.as_str(), nom.as_str()), ("1207664643", "The Witcher 3"));
        assert_eq!(parse_gog_info(r#"{"gameId":42,"name":"X"}"#).unwrap().0, "42");
        assert_eq!(parse_gog_info(r#"{"gameId":"1"}"#).unwrap().1, "");
        assert!(parse_gog_info(r#"{"name":"sans id"}"#).is_none());
        assert!(parse_gog_info("pas du json").is_none());
    }

    #[test]
    fn metadonnees_riot_lues() {
        let json = r#"{"product":"valorant","patchline":"live","product_install_full_path":"D:\\Riot Games\\VALORANT\\live"}"#;
        assert_eq!(parse_riot_metadata("ignored", json), Some(("valorant".into(), "live".into(), r"D:\Riot Games\VALORANT\live".into())));
        // repli sur le nom de dossier, patchline par défaut
        let json = r#"{"product_install_full_path":"C:\\Riot Games\\LoL\\Game"}"#;
        assert_eq!(
            parse_riot_metadata("league_of_legends.live", json),
            Some(("league_of_legends".into(), "live".into(), r"C:\Riot Games\LoL\Game".into()))
        );
        // produit douteux, ou dossier d'installation absent
        assert!(parse_riot_metadata("x", r#"{"product":"a b","patchline":"live","product_install_full_path":"C:\\"}"#).is_none());
        assert!(parse_riot_metadata("x", r#"{"product":"ok","product_install_full_path":"C:\\"}"#).is_some());
        assert!(parse_riot_metadata("x", r#"{"product":"ok","patchline":"live"}"#).is_none());
        assert!(parse_riot_metadata("x", "pas du json").is_none());
        // chemins refusés : relatif, partage réseau
        assert!(parse_riot_metadata("x", r#"{"product":"ok","product_install_full_path":"relatif\\dossier"}"#).is_none());
        assert!(parse_riot_metadata("x", r#"{"product":"ok","product_install_full_path":"\\\\serveur\\partage"}"#).is_none());
        // produit et patchline normalisés en minuscules (mêmes identifiants que le registre)
        let (produit, patch, _) = parse_riot_metadata(
            "x",
            r#"{"product":"VALORANT","patchline":"LIVE","product_install_full_path":"C:\\Riot Games\\VALORANT\\live"}"#,
        )
        .unwrap();
        assert_eq!((produit.as_str(), patch.as_str()), ("valorant", "live"));
    }

    #[test]
    fn sous_cles_blizzard() {
        assert!(blizzard_key_ignored("Battle.net"));
        assert!(blizzard_key_ignored("Agent"));
        assert!(blizzard_key_ignored("Blizzard Browser"));
        assert!(!blizzard_key_ignored("World of Warcraft"));
        assert!(!blizzard_key_ignored("Diablo IV"));
    }

    #[test]
    fn identifiants_ea_lus() {
        let xml = r#"<DiPManifest><contentIDs><contentID>194908</contentID><contentID> 1025874 </contentID></contentIDs></DiPManifest>"#;
        assert_eq!(parse_ea_content_ids(xml), vec!["194908".to_string(), "1025874".to_string()]);
        assert!(parse_ea_content_ids("<contentIDs></contentIDs>").is_empty());
        assert!(parse_ea_content_ids("<contentID>a b</contentID>").is_empty());
        assert!(parse_ea_content_ids("<contentID>123").is_empty(), "balise non fermée : ignorée");
        assert!(parse_ea_content_ids("").is_empty());
    }

    #[test]
    fn doublons_detectes_et_fusionnes() {
        let f = |id: &str, dir: Option<&str>| Found {
            store: "GOG",
            id: id.into(),
            name: "Jeu".into(),
            dir: dir.map(str::to_string),
            ..Default::default()
        };
        let out = dedupe_installed(vec![
            f(r"C:\Games\Jeu\jeu.exe", None),
            f(r"c:/games/jeu/JEU.EXE", Some(r"C:\Games\Jeu")),
            f(r"D:\Autre\autre.exe", None),
        ]);
        assert_eq!(out.len(), 2);
        let jeu = out.iter().find(|x| x.id.to_ascii_lowercase().contains("jeu.exe")).unwrap();
        assert_eq!(jeu.dir.as_deref(), Some(r"C:\Games\Jeu"), "le dossier connu est conservé");
    }

    #[test]
    fn magasins_sans_identifiant_de_jeu() {
        // Amazon : identifiant produit (amzn1…), jamais un chemin d'exécutable
        assert!(classify(&e("Uninstall", "Amazon Games", "Amazon Games", r"C:\x\amazon.exe", "")).is_none());
        assert!(classify(&e("Uninstall", "Kindle", "Amazon.com", r"C:\x\kindle.exe", "")).is_none());
        // GOG Galaxy est un launcher, pas un jeu
        assert!(classify(&e("Uninstall", "GOG GALAXY", "GOG.com", r"C:\x\GalaxyClient.exe", "")).is_none());
        // Un vrai jeu GOG reste détecté
        let jeu = classify(&e("Uninstall", "The Witcher 3", "GOG.com", r"C:\GOG\Witcher3\witcher3.exe", "")).unwrap();
        assert_eq!((jeu.store, jeu.id.as_str()), ("GOG", r"C:\GOG\Witcher3\witcher3.exe"));
    }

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
        // Amazon via Heroic : installés en tableau nu, titres dans le cache de bibliothèque.
        let amz = base.join(r"games\Example Amazon Game");
        std::fs::create_dir_all(&amz).unwrap();
        j(
            r"nile_config\nile\installed.json",
            format!(r#"[{{"id":"amzn1.adg.product.abc-123","version":"1.0","path":"{}","size":123}}]"#, esc(&amz)),
        );
        j(
            r"store_cache\nile_library.json",
            r#"{"library":[{"app_name":"amzn1.adg.product.abc-123","title":"Example Amazon Game"}]}"#.to_string(),
        );
        let (g, report) = heroic_from(&base);
        let ids: Vec<(&str, &str)> = g.iter().map(|f| (f.store, f.name.as_str())).collect();
        assert_eq!(ids, [("Heroic", "Fall Guys"), ("GOG", "Cuphead"), ("Heroic", "Example Amazon Game"), ("Heroic", "Side")]);
        assert_eq!(g[0].id, "legendary|Fall");
        assert!(g[1].id.ends_with("Cuphead.exe"));
        assert_eq!(g[2].id, "nile|amzn1.adg.product.abc-123");
        assert_eq!(g[2].dir.as_deref().map(str::to_lowercase), Some(amz.display().to_string().to_lowercase()));
        assert_eq!(g[3].id, "sideload|abc");
        assert_eq!((report.source, report.status), ("Heroic", SourceStatus::Complete));
        let (g, report) = heroic_from(&base.join("nothing"));
        assert!(g.is_empty());
        assert_eq!(report.status, SourceStatus::Unavailable, "base absente : source non présente, pas un échec");
    }

    #[test]
    fn heroic_fichier_corrompu_garde_les_autres_sources() {
        let base = tmp("heroic-corrompu");
        let epic = base.join(r"games\Fall Guys");
        std::fs::create_dir_all(&epic).unwrap();
        let gog = base.join(r"games\Cuphead");
        file(&gog.join("Cuphead.exe"), 100);
        std::fs::write(gog.join("goggame-1963513391.info"), r#"{"name":"Cuphead","playTasks":[{"isPrimary":true,"path":"Cuphead.exe"}]}"#)
            .unwrap();
        let amz = base.join(r"games\Amazon Game");
        std::fs::create_dir_all(&amz).unwrap();
        let side = base.join(r"games\Side\side.exe");
        file(&side, 100);
        let esc = |p: &Path| p.display().to_string().replace('\\', "\\\\");
        let write = |p: &str, v: &str| {
            std::fs::create_dir_all(base.join(p).parent().unwrap()).unwrap();
            std::fs::write(base.join(p), v).unwrap();
        };
        write(
            r"legendaryConfig\legendary\installed.json",
            &format!(r#"{{"Fall":{{"title":"Fall Guys","install_path":"{}","is_dlc":false}}}}"#, esc(&epic)),
        );
        write(
            r"gog_store\installed.json",
            &format!(r#"{{"installed":[{{"appName":"1963513391","install_path":"{}","platform":"windows"}}]}}"#, esc(&gog)),
        );
        write(r"nile_config\nile\installed.json", &format!(r#"[{{"id":"amzn1.adg.product.abc","path":"{}"}}]"#, esc(&amz)));
        write(
            r"sideload_apps\library.json",
            &format!(r#"{{"games":[{{"app_name":"abc","title":"Side","install":{{"executable":"{}"}}}}]}}"#, esc(&side)),
        );

        // 1) `gog_store` corrompu : les trois autres sous-sources restent lues (avant, `?`
        //    annulait toute la fonction) et l'échec est signalé sans faire perdre les jeux.
        write(r"gog_store\installed.json", "{pas du json");
        let (games, report) = heroic_from(&base);
        let mut noms: Vec<(&str, &str)> = games.iter().map(|f| (f.store, f.name.as_str())).collect();
        noms.sort();
        assert_eq!(noms, [("Heroic", "Amazon Game"), ("Heroic", "Fall Guys"), ("Heroic", "Side")]);
        assert_eq!(report.status, SourceStatus::Partial);
        assert!(report.detail.as_deref().is_some_and(|d| d.contains("gog_store")), "{:?}", report.detail);

        // 2) `nile` invalide (JSON valide mais forme inattendue) : même garantie, et l'échec
        //    n'est plus avalé silencieusement comme avant.
        write(
            r"gog_store\installed.json",
            &format!(r#"{{"installed":[{{"appName":"1963513391","install_path":"{}","platform":"windows"}}]}}"#, esc(&gog)),
        );
        write(r"nile_config\nile\installed.json", "{}");
        let (games, report) = heroic_from(&base);
        let mut noms: Vec<(&str, &str)> = games.iter().map(|f| (f.store, f.name.as_str())).collect();
        noms.sort();
        assert_eq!(noms, [("GOG", "Cuphead"), ("Heroic", "Fall Guys"), ("Heroic", "Side")]);
        assert_eq!(report.status, SourceStatus::Partial);
        assert!(report.detail.as_deref().is_some_and(|d| d.contains("nile_config")), "{:?}", report.detail);
    }

    #[test]
    fn read_json_distingue_absent_et_invalide() {
        let d = tmp("json");
        assert_eq!(read_json(&d.join("absent.json")), Some(Value::Null), "absent : normal");
        let bad = d.join("invalide.json");
        std::fs::write(&bad, "{pas du json").unwrap();
        assert_eq!(read_json(&bad), None, "présent mais invalide : erreur");
        let good = d.join("valide.json");
        std::fs::write(&good, "\u{feff}{\"a\":1}").unwrap();
        assert_eq!(read_json(&good).unwrap()["a"], 1);
    }

    #[test]
    fn pire_statut_gagne_et_rapports_fusionnes() {
        use SourceStatus::{Complete, Error, Partial, Unavailable};
        assert_eq!(worse_status(Unavailable, Complete), Complete);
        assert_eq!(worse_status(Complete, Unavailable), Complete);
        assert_eq!(worse_status(Complete, Partial), Partial);
        assert_eq!(worse_status(Partial, Error), Error);
        assert_eq!(worse_status(Error, Partial), Error);
        assert_eq!(worse_status(Unavailable, Unavailable), Unavailable);

        // Fusion par source : le pire statut l'emporte, l'ordre de première apparition est gardé.
        let merged = merge_reports(vec![
            SourceReport::complete("GOG"),
            SourceReport::unavailable("GOG"),
            SourceReport::complete("Xbox"),
            SourceReport::partial("GOG", "registre GOG partiel"),
            SourceReport::error("GOG", "disque GOG illisible"),
        ]);
        assert_eq!(merged.iter().map(|r| r.source).collect::<Vec<_>>(), ["GOG", "Xbox"]);
        assert_eq!(merged[0].status, Error);
        assert_eq!(merged[0].detail.as_deref(), Some("disque GOG illisible"));
        assert_eq!(merged[1].status, Complete);

        // Un Complete n'est pas dégradé par une source absente.
        let merged = merge_reports(vec![SourceReport::unavailable("GOG"), SourceReport::complete("GOG")]);
        assert_eq!(merged[0].status, Complete);
    }

    #[test]
    fn rapport_pour_chaque_magasin_attendu() {
        // Tous les magasins de DETECTED que stores.rs détecte, plus le registre de désinstallation.
        let mut attendus: Vec<&str> = DETECTED.iter().copied().filter(|s| !["Steam", "Epic", "Dossier"].contains(s)).collect();
        attendus.push("Registre Windows");
        let reports = finalize_reports(vec![]);
        assert_eq!(reports.iter().map(|r| r.source).collect::<Vec<_>>(), attendus);
        assert!(reports.iter().all(|r| r.status == SourceStatus::Unavailable), "sans sous-détecteur : Unavailable");

        // Les sous-détecteurs fournis sont conservés et complétés par les magasins manquants.
        let reports = finalize_reports(vec![SourceReport::complete("Heroic"), SourceReport::partial("Registre Windows", "x")]);
        assert_eq!(reports.len(), attendus.len());
        assert!(reports.iter().any(|r| r.source == "Heroic" && r.status == SourceStatus::Complete));
        assert!(reports.iter().any(|r| r.source == "Registre Windows" && r.status == SourceStatus::Partial));
        // Les constantes de propagation désignent bien des magasins attendus.
        assert!(UNINSTALL_STORES.iter().all(|s| attendus.contains(s)));
        assert!(HEROIC_STORES.iter().all(|s| attendus.contains(s)));
    }

    #[test]
    fn jeux_amazon_lus_dans_leur_base() {
        let d = tmp("amazon");
        let db = d.join(r"Amazon Games\Data\Games\Sql\GameInstallInfo.sqlite");
        std::fs::create_dir_all(db.parent().unwrap()).unwrap();
        let c = rusqlite::Connection::open(&db).unwrap();
        c.execute_batch(
            "CREATE TABLE DbSet (Id TEXT, ProductTitle TEXT, InstallDirectory TEXT, Installed INTEGER);
             INSERT INTO DbSet VALUES ('amzn1.adg.product.a', 'Jeu A', 'C:\\Jeux\\A', 1),
                                      ('amzn1.adg.product.b', 'Jeu B', 'C:\\Jeux\\B', 0);",
        )
        .unwrap();
        drop(c);
        let g = amazon_from(&db).unwrap();
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].store, g[0].id.as_str(), g[0].name.as_str()), ("Amazon Games", "amzn1.adg.product.a", "Jeu A"));
        assert_eq!(g[0].dir.as_deref(), Some(r"C:\Jeux\A"));
        assert!(amazon_from(&d.join("absent.sqlite")).unwrap().is_empty());
        let bad = d.join("abimee.sqlite");
        std::fs::write(&bad, b"pas une base").unwrap();
        assert!(amazon_from(&bad).is_none(), "base illisible signalée");
    }

    #[test]
    fn jeux_ea_lus_dans_leurs_dossiers() {
        let base = tmp("ea").join("EA Games");
        let good = base.join("Battlefield 2042");
        file(&good.join(r"__Installer\installerdata.xml"), 10);
        std::fs::write(good.join(r"__Installer\installerdata.xml"), "<contentIDs><contentID>194908</contentID></contentIDs>").unwrap();
        file(&good.join("bf2042.exe"), 300);
        file(&good.join("unins000.exe"), 9000);
        // Dossier sans identifiant de contenu : pas un jeu EA.
        let tool = base.join("EA app");
        file(&tool.join(r"__Installer\installerdata.xml"), 10);
        std::fs::write(tool.join(r"__Installer\installerdata.xml"), "<contentIDs></contentIDs>").unwrap();
        file(&tool.join("EADesktop.exe"), 500);
        let g = ea_games_from(std::slice::from_ref(&base));
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].store, g[0].name.as_str()), ("EA app", "Battlefield 2042"));
        assert!(g[0].id.ends_with("bf2042.exe"));
        assert_eq!(g[0].dir.as_deref().map(str::to_lowercase), Some(good.display().to_string().to_lowercase()));
        assert!(ea_games_from(&[base.join("absent")]).is_empty());
    }

    #[test]
    fn jeux_riot_lus_dans_les_metadonnees() {
        let base = tmp("riot");
        let games = base.join("Riot Games");
        file(&games.join(r"Riot Client\RiotClientServices.exe"), 100);
        let install = games.join(r"VALORANT\live");
        file(&install.join("VALORANT.exe"), 100);
        let root = base.join(r"ProgramData\Riot Games\Metadata");
        file(&root.join(r"valorant.live\valorant.live.json"), 10);
        std::fs::write(
            root.join(r"valorant.live\valorant.live.json"),
            format!(
                r#"{{"product":"valorant","patchline":"live","product_install_full_path":"{}"}}"#,
                install.display().to_string().replace('\\', "\\\\")
            ),
        )
        .unwrap();
        let g = riot_metadata_games_from(&root);
        assert_eq!(g.len(), 1);
        assert_eq!((g[0].store, g[0].name.as_str()), ("Riot", "VALORANT"));
        assert!(g[0].id.ends_with(r"RiotClientServices.exe|valorant|live"));
        // Sans client Riot, l'identifiant ne serait pas lançable : rien n'est ajouté.
        std::fs::remove_file(games.join(r"Riot Client\RiotClientServices.exe")).unwrap();
        assert!(riot_metadata_games_from(&root).is_empty());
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
