use crate::db::normalize;
use rusqlite::{Connection, OptionalExtension, Transaction, params};
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

#[derive(Debug, PartialEq, Default)]
pub struct Found {
    pub store: &'static str,
    pub id: String,
    pub name: String,
    pub size: Option<i64>,
    pub update: bool,
    pub update_size: Option<i64>,
    pub dir: Option<String>,
}

/// Résultat de la lecture d'une source de détection (magasin, registre, disques).
/// Seules `Partial` et `Error` interdisent le balayage `installed = 0` et le nettoyage
/// des jeux disparus : une source absente (`Unavailable`) peut être balayée sans risque.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SourceStatus {
    /// Source lue en entier (même si elle ne contient aucun jeu).
    Complete,
    /// Source non présente sur cette machine (magasin non installé, cache absent).
    Unavailable,
    /// Source lue partiellement : des jeux peuvent manquer.
    Partial,
    /// Source illisible ou en erreur.
    Error,
}

impl SourceStatus {
    /// Vrai si l'état interdit de conclure qu'un jeu a disparu.
    pub fn blocks_sweep(self) -> bool {
        matches!(self, SourceStatus::Partial | SourceStatus::Error)
    }
}

/// État d'une source pour le rapport de scan (`rescan`, `scan_last`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceReport {
    pub source: &'static str,
    pub status: SourceStatus,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

impl SourceReport {
    pub fn complete(source: &'static str) -> Self {
        Self { source, status: SourceStatus::Complete, detail: None }
    }
    pub fn unavailable(source: &'static str) -> Self {
        Self { source, status: SourceStatus::Unavailable, detail: None }
    }
    pub fn partial(source: &'static str, detail: impl Into<String>) -> Self {
        Self { source, status: SourceStatus::Partial, detail: Some(detail.into()) }
    }
    pub fn error(source: &'static str, detail: impl Into<String>) -> Self {
        Self { source, status: SourceStatus::Error, detail: Some(detail.into()) }
    }
}

pub fn steam_installed() -> Option<Vec<Found>> {
    let Ok(steam) = steamlocate::SteamDir::locate() else { return Some(vec![]) };
    let libraries = steam.libraries().ok()?;
    Some(
        libraries
            .filter_map(Result::ok)
            .flat_map(|lib| lib.apps().filter_map(Result::ok).map(|app| (lib.resolve_app_dir(&app), app)).collect::<Vec<_>>())
            .filter(|(_, app)| app.app_id != 228980)
            .filter_map(|(dir, app)| {
                let flags = app.state_flags.map_or(4, |f| f.0);
                Some(Found {
                    store: "Steam",
                    id: app.app_id.to_string(),
                    name: app.name?,
                    size: app.size_on_disk.filter(|&s| s > 0).map(|s| s as i64),
                    update: flags & 2 != 0 || flags & 4 == 0,
                    update_size: app
                        .bytes_to_download
                        .map(|t| t.saturating_sub(app.bytes_downloaded.unwrap_or(0)) as i64)
                        .filter(|&n| n > 0),
                    dir: Some(dir.display().to_string()),
                })
            })
            .collect(),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct EpicItem {
    display_name: String,
    app_name: String,
    #[serde(rename = "bIsIncompleteInstall", default)]
    incomplete: bool,
    #[serde(default)]
    main_game_app_name: String,
    #[serde(default)]
    app_categories: Vec<String>,
    #[serde(default)]
    install_size: i64,
    #[serde(default)]
    install_location: String,
}

pub fn parse_epic_item(json: &str) -> Option<Found> {
    let it: EpicItem = serde_json::from_str(json.trim_start_matches('\u{feff}')).ok()?;
    let is_dlc = !it.main_game_app_name.is_empty() && it.main_game_app_name != it.app_name;
    if it.incomplete || is_dlc || it.app_name.is_empty() || it.app_categories.iter().any(|c| c == "engines") {
        return None;
    }
    let dir = Some(it.install_location).filter(|d| !d.is_empty());
    Some(Found {
        store: "Epic",
        id: it.app_name,
        name: it.display_name,
        size: (it.install_size > 0).then_some(it.install_size),
        dir,
        ..Default::default()
    })
}

/// Le nouveau client Epic n'écrit plus de `.item` : il tient un journal append-only
/// (`installations.jsonl`) où chaque ligne est un événement d'installation.
#[derive(Deserialize)]
struct EpicInstall {
    #[serde(default, rename = "installationId")]
    id: String,
    #[serde(default)]
    complete: bool,
    #[serde(default)]
    dir: String,
    #[serde(default, rename = "itemId")]
    item: String,
    #[serde(default, rename = "artifactId")]
    artifact: String,
    #[serde(default)]
    version: String,
    #[serde(default, rename = "pendingVersion")]
    pending: String,
    #[serde(default, rename = "parentInstallationId")]
    parent: String,
}

fn epic_install_size(data: &Path, id: &str) -> Option<i64> {
    let raw = std::fs::read_to_string(data.join(r"cache\manifest-summaries").join(format!("{id}.json"))).ok()?;
    let v: serde_json::Value = serde_json::from_str(&raw).ok()?;
    v["installSize"].as_i64().filter(|&n| n > 0)
}

/// Nom d'application Epic (`appId` de la release Windows) d'une fiche de catalogue.
fn epic_app_from_item(item: &serde_json::Value) -> Option<String> {
    let release = item["releaseInfo"].as_array()?;
    release.iter().find(|x| x["platform"].as_array().is_some_and(|p| p.iter().any(|v| v == "Windows"))).or(release.first())?["appId"]
        .as_str()
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Correspondance `itemId` (catalogue) → `appName` : la bibliothèque locale fait foi,
/// le catalogue complète. Le journal `installations.jsonl` du nouveau client Epic ne donne
/// que l'`artifactId` ; sans cette correspondance, l'installation ne peut être ni lancée
/// (`com.epicgames.launcher://apps/<appName>`) ni rapprochée de la possession.
fn epic_app_names(prod: &Path, catalog: &serde_json::Map<String, serde_json::Value>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for it in new_library_items(prod) {
        if let (Some(item), Some(app)) = (it["appId"]["itemId"].as_str(), it["appId"]["appName"].as_str())
            && !app.is_empty()
        {
            map.entry(item.to_string()).or_insert_with(|| app.to_string());
        }
    }
    for (id, item) in catalog {
        if let Some(app) = epic_app_from_item(item) {
            map.entry(id.clone()).or_insert(app);
        }
    }
    map
}

fn epic_installations(
    data: &Path,
    catalog: &serde_json::Map<String, serde_json::Value>,
    app_names: &HashMap<String, String>,
) -> Vec<Found> {
    let Ok(raw) = std::fs::read_to_string(data.join("installations.jsonl")) else { return vec![] };
    let recs: Vec<EpicInstall> =
        raw.lines().filter_map(|l| serde_json::from_str(l).ok()).filter(|r: &EpicInstall| !r.id.is_empty()).collect();
    let mut done: HashMap<&str, &EpicInstall> = HashMap::new();
    let mut last: HashMap<&str, &EpicInstall> = HashMap::new();
    for r in &recs {
        if r.complete {
            done.insert(&r.id, r);
        }
        last.insert(&r.id, r);
    }
    done.values()
        .filter_map(|r| {
            if !r.parent.is_empty() || r.artifact.is_empty() {
                return None;
            }
            let dir = r.dir.trim();
            if dir.is_empty() || !Path::new(dir).is_dir() {
                return None;
            }
            let update = last.get(r.id.as_str()).is_some_and(|l| !l.complete && !l.pending.is_empty() && l.pending != r.version);
            let title = catalog
                .get(&r.item)
                .and_then(|c| c["title"].as_str())
                .map(str::trim)
                .filter(|t| !t.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| dir.rsplit(['\\', '/']).find(|s| !s.is_empty()).unwrap_or(dir).to_string());
            Some(Found {
                store: "Epic",
                // `appName` quand il est résolu (lancement et fiche), sinon l'artifactId historique.
                id: app_names.get(&r.item).cloned().unwrap_or_else(|| r.artifact.clone()),
                name: title,
                size: epic_install_size(data, &r.id),
                update,
                update_size: None,
                dir: Some(dir.to_string()),
            })
        })
        .collect()
}

fn epic_item_dirs(data: &Path) -> Vec<std::path::PathBuf> {
    [r"import-scan\v1-items", "Manifests"].iter().map(|s| data.join(s)).filter(|d| d.is_dir()).collect()
}

/// `data` est la racine de données Epic (registre `AppDataPath`), pas le dossier des manifests.
pub fn epic_installed(data: &Path) -> Option<Vec<Found>> {
    let mut found = vec![];
    for dir in epic_item_dirs(data) {
        let entries = match std::fs::read_dir(&dir) {
            Ok(e) => e,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(_) => return None,
        };
        for path in entries.flatten().map(|e| e.path()) {
            if path.extension().is_some_and(|x| x == "item") && std::fs::metadata(&path).is_ok_and(|m| m.len() < 1 << 20) {
                found.extend(std::fs::read_to_string(&path).ok().and_then(|t| parse_epic_item(&t)));
            }
        }
    }
    let known: HashSet<String> = found.iter().map(|f| f.id.clone()).collect();
    let prod = data.join(r"cache\prod");
    let catalog = new_catalog_items(&prod);
    let app_names = epic_app_names(&prod, &catalog);
    found.extend(epic_installations(data, &catalog, &app_names).into_iter().filter(|f| !known.contains(&f.id)));
    Some(found)
}

#[derive(Debug, PartialEq)]
pub struct EpicEntry {
    pub app: String,
    pub namespace: String,
    pub catalog: String,
    pub title: String,
    pub tall: Option<String>,
    pub wide: Option<String>,
    pub desc: Option<String>,
}

fn b64(s: &[u8]) -> Vec<u8> {
    let val = |c: u8| match c {
        b'A'..=b'Z' => Some(c - b'A'),
        b'a'..=b'z' => Some(c - b'a' + 26),
        b'0'..=b'9' => Some(c - b'0' + 52),
        b'+' | b'-' => Some(62),
        b'/' | b'_' => Some(63),
        _ => None,
    };
    let (mut out, mut acc, mut bits) = (Vec::with_capacity(s.len() * 3 / 4), 0u32, 0);
    for v in s.iter().filter_map(|&c| val(c)) {
        acc = (acc << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
        }
    }
    out
}

pub fn parse_epic_catalog(raw: &[u8]) -> Vec<EpicEntry> {
    let Ok(items) = serde_json::from_slice::<Vec<serde_json::Value>>(&b64(raw)) else { return vec![] };
    items
        .iter()
        .filter(|it| {
            let cats: Vec<&str> = it["categories"].as_array().into_iter().flatten().filter_map(|c| c["path"].as_str()).collect();
            cats.contains(&"games") && !cats.contains(&"addons")
        })
        .filter_map(|it| {
            let image = |kind: &str, size: &str| {
                it["keyImages"].as_array()?.iter().find(|k| k["type"] == kind)?["url"]
                    .as_str()
                    .filter(|u| u.starts_with("https://cdn1.epicgames.com/"))
                    .map(|u| format!("{u}?{size}&resize=1&quality=medium"))
            };
            Some(EpicEntry {
                tall: image("DieselGameBoxTall", "w=400&h=533"),
                wide: image("DieselGameBox", "w=1280&h=720"),
                desc: it["description"].as_str().map(|d| d.trim().to_string()).filter(|d| !d.is_empty()),
                app: it["releaseInfo"].as_array().and_then(|r| {
                    r.iter().find(|x| x["platform"].as_array().is_some_and(|p| p.iter().any(|v| v == "Windows"))).or(r.first())
                })?["appId"]
                    .as_str()?
                    .to_string(),
                namespace: it["namespace"].as_str()?.to_string(),
                catalog: it["id"].as_str()?.to_string(),
                title: it["title"].as_str()?.trim().to_string(),
            })
        })
        .collect()
}

pub fn epic_data_dir() -> Option<std::path::PathBuf> {
    if crate::paths::active() {
        // Bac à sable : pas de registre, uniquement le dossier simulé.
        let dir = crate::paths::programdata().join(r"Epic\EpicGamesLauncher\Data");
        return dir.is_dir().then_some(dir);
    }
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let from_reg = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Epic Games\EpicGamesLauncher")
        .and_then(|k| k.get_value::<String, _>("AppDataPath"))
        .ok()
        .map(std::path::PathBuf::from)
        .filter(|p| p.is_dir());
    from_reg.or_else(|| {
        let old = crate::programdata().join(r"Epic\EpicGamesLauncher\Data");
        old.is_dir().then_some(old)
    })
}

fn new_catalog_items(prod: &Path) -> serde_json::Map<String, serde_json::Value> {
    let Ok(raw) = std::fs::read_to_string(prod.join("catalog-cache.json")) else { return Default::default() };
    let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) else { return Default::default() };
    v["items"]
        .as_object()
        .map(|o| o.iter().filter_map(|(k, it)| it["item"].as_object().map(|_| (k.clone(), it["item"].clone()))).collect())
        .unwrap_or_default()
}

fn new_library_items(prod: &Path) -> Vec<serde_json::Value> {
    let mut out = vec![];
    let Ok(accounts) = std::fs::read_dir(prod.join("account")) else { return out };
    for account in accounts.flatten() {
        let Ok(raw) = std::fs::read_to_string(account.path().join("library-cache.json")) else { continue };
        let Ok(v) = serde_json::from_str::<serde_json::Value>(&raw) else { continue };
        out.extend(v["items"].as_array().cloned().unwrap_or_default());
    }
    out
}

fn epic_game_categories(item: &serde_json::Value) -> bool {
    let cats: Vec<&str> = item["categories"].as_array().into_iter().flatten().filter_map(|c| c["path"].as_str()).collect();
    cats.contains(&"games") && !cats.contains(&"addons")
}

fn epic_entry_from_item(item: &serde_json::Value) -> Option<EpicEntry> {
    if !epic_game_categories(item) {
        return None;
    }
    let image = |kind: &str, size: &str| {
        item["keyImages"].as_array()?.iter().find(|k| k["type"] == kind)?["url"]
            .as_str()
            .filter(|u| u.starts_with("https://cdn1.epicgames.com/"))
            .map(|u| format!("{u}?{size}&resize=1&quality=medium"))
    };
    let app = epic_app_from_item(item)?;
    Some(EpicEntry {
        app,
        namespace: item["namespace"].as_str()?.to_string(),
        catalog: item["id"].as_str()?.to_string(),
        title: item["title"].as_str()?.trim().to_string(),
        tall: image("DieselGameBoxTall", "w=400&h=533"),
        wide: image("DieselGameBox", "w=1280&h=720"),
        desc: item["longDescription"]
            .as_str()
            .or_else(|| item["description"].as_str())
            .map(|d| d.trim().to_string())
            .filter(|d| !d.is_empty()),
    })
}

pub fn epic_owned() -> Vec<(String, String, String, bool)> {
    let Some(dir) = epic_data_dir() else { return vec![] };
    let prod = dir.join(r"cache\prod");
    let catalog = new_catalog_items(&prod);
    let library = new_library_items(&prod);
    if !library.is_empty() {
        return library
            .iter()
            .filter_map(|it| {
                let id = it["appId"]["itemId"].as_str()?;
                let namespace = it["appId"]["namespaceId"].as_str().unwrap_or_default().to_string();
                let title = it["title"].as_str().unwrap_or_default().trim().to_string();
                let game = catalog.get(id).is_none_or(epic_game_categories);
                Some((id.to_string(), namespace, title, game))
            })
            .collect();
    }
    let raw = std::fs::read(dir.join(r"Catalog\catcache.bin")).unwrap_or_default();
    let Ok(items) = serde_json::from_slice::<Vec<serde_json::Value>>(&b64(&raw)) else { return vec![] };
    items
        .iter()
        .filter_map(|it| {
            let game = it["categories"].as_array().into_iter().flatten().any(|c| c["path"] == "games");
            Some((
                it["id"].as_str()?.to_string(),
                it["namespace"].as_str()?.to_string(),
                it["title"].as_str().unwrap_or_default().trim().to_string(),
                game,
            ))
        })
        .collect()
}

pub fn epic_catalog() -> Vec<EpicEntry> {
    let Some(dir) = epic_data_dir() else { return vec![] };
    let prod = dir.join(r"cache\prod");
    let owned: HashSet<String> =
        new_library_items(&prod).iter().filter_map(|it| it["appId"]["itemId"].as_str().map(str::to_string)).collect();
    let catalog = new_catalog_items(&prod);
    if !catalog.is_empty() {
        return catalog
            .iter()
            .filter(|(id, _)| owned.is_empty() || owned.contains(id.as_str()))
            .filter_map(|(_, item)| epic_entry_from_item(item))
            .collect();
    }
    std::fs::read(dir.join(r"Catalog\catcache.bin")).map(|raw| parse_epic_catalog(&raw)).unwrap_or_default()
}

fn library_owned_apps(library: &[serde_json::Value], catalog: &serde_json::Map<String, serde_json::Value>) -> Vec<(String, String)> {
    library
        .iter()
        .filter_map(|it| {
            let id = it["appId"]["itemId"].as_str()?;
            let app = it["appId"]["appName"].as_str()?;
            if !catalog.get(id).is_none_or(epic_game_categories) {
                return None;
            }
            Some((app.to_string(), it["title"].as_str().unwrap_or_default().trim().to_string()))
        })
        .collect()
}

pub fn epic_owned_apps() -> Vec<(String, String)> {
    let Some(dir) = epic_data_dir() else { return vec![] };
    let prod = dir.join(r"cache\prod");
    let library = new_library_items(&prod);
    if !library.is_empty() {
        return library_owned_apps(&library, &new_catalog_items(&prod));
    }
    std::fs::read(dir.join(r"Catalog\catcache.bin"))
        .map(|raw| parse_epic_catalog(&raw).into_iter().map(|e| (e.app, e.title)).collect())
        .unwrap_or_default()
}

pub fn sync_owned(conn: &mut Connection, store: &str, owned: &[(String, String)]) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    let mut added = 0;
    for (id, name) in owned {
        let known: bool = tx
            .prepare_cached("SELECT EXISTS (SELECT 1 FROM game_sources WHERE store = ?1 AND store_id = ?2)")?
            .query_row(params![store, id], |r| r.get(0))?;
        if known {
            continue;
        }
        // Un jeu déjà présent dans ce magasin sous un autre identifiant (ex. détecté installé
        // par chemin d'exécutable) ne doit pas créer une seconde fiche.
        let norm = normalize(name);
        if !norm.is_empty() {
            let same_store: bool = tx
                .prepare_cached(
                    "SELECT EXISTS (SELECT 1 FROM games g JOIN game_sources s ON s.game_id = g.id WHERE g.norm = ?1 AND s.store = ?2)",
                )?
                .query_row(params![norm, store], |r| r.get(0))?;
            if same_store {
                continue;
            }
        }
        if add_game(&tx, store, id, name, false, 0, 0)? {
            added += 1;
        }
    }
    tx.commit()?;
    Ok(added)
}

fn add_game(tx: &Transaction, store: &str, id: &str, name: &str, installed: bool, playtime: i64, last: i64) -> rusqlite::Result<bool> {
    let norm = normalize(name);
    let same: Option<i64> = if norm.is_empty() {
        None
    } else {
        tx.prepare_cached(
            "SELECT g.id FROM games g WHERE g.norm = ?1
             AND NOT EXISTS (SELECT 1 FROM game_sources s WHERE s.game_id = g.id AND s.store = ?2) ORDER BY g.id LIMIT 1",
        )?
        .query_row(params![norm, store], |r| r.get(0))
        .optional()?
    };
    let game_id = match same {
        Some(id) => id,
        None => {
            tx.prepare_cached("INSERT INTO games (name, norm, added_at) VALUES (?1, ?2, ?3)")?.execute(params![
                name.trim(),
                norm,
                now()
            ])?;
            tx.last_insert_rowid()
        }
    };
    tx.prepare_cached(
        "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions, last_played)
         VALUES (?1, ?2, ?3, ?4, ?5, 0, NULLIF(?6, 0))",
    )?
    .execute(params![game_id, store, id, installed, playtime, last])?;
    Ok(same.is_none())
}

pub fn add_manual(conn: &mut Connection, path: &str, name: &str) -> rusqlite::Result<bool> {
    let tx = conn.transaction()?;
    let known: bool =
        tx.query_row("SELECT EXISTS (SELECT 1 FROM game_sources WHERE store = 'Manuel' AND store_id = ?1)", [path], |r| r.get(0))?;
    if !known {
        add_game(&tx, "Manuel", path, name, true, 0, 0)?;
        tx.execute(
            "UPDATE games SET hidden = 0 WHERE id = (SELECT game_id FROM game_sources WHERE store = 'Manuel' AND store_id = ?1)",
            [path],
        )?;
    }
    tx.commit()?;
    Ok(!known)
}

/// Oublie les métadonnées propres à un jeu supprimé ou fusionné. Sans cela, la fiche
/// générique `game:{id}` survit au renommage et un id recyclé par SQLite peut hériter
/// de la fiche d'un ancien jeu ; `meta_tried` empêcherait aussi IGDB de retenter.
fn forget_game_meta(conn: &Connection, game_id: i64) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM epic_meta WHERE app = 'game:' || ?1", [game_id])?;
    conn.execute("DELETE FROM meta_tried WHERE game_id = ?1", [game_id])?;
    Ok(())
}

pub fn rename_merge(conn: &mut Connection, game_id: i64, name: &str) -> rusqlite::Result<Option<i64>> {
    let norm = normalize(name);
    let tx = conn.transaction()?;
    let target: Option<i64> = if norm.is_empty() {
        None
    } else {
        tx.query_row("SELECT id FROM games WHERE norm = ?1 AND id != ?2 AND NOT EXISTS (SELECT 1 FROM game_sources a JOIN game_sources b ON a.store = b.store WHERE a.game_id = ?2 AND b.game_id = games.id) LIMIT 1", params![norm, game_id], |r| r.get(0)).optional()?
    };
    match target {
        Some(t) => {
            tx.execute("UPDATE game_sources SET game_id = ?1 WHERE game_id = ?2", params![t, game_id])?;
            tx.execute(
                "UPDATE games SET custom_art = coalesce(custom_art, (SELECT custom_art FROM games WHERE id = ?2)),
                 note = coalesce(note, (SELECT note FROM games WHERE id = ?2)),
                 favorite = max(favorite, (SELECT favorite FROM games WHERE id = ?2)),
                 finished = max(finished, (SELECT finished FROM games WHERE id = ?2)),
                 added_at = coalesce(min(added_at, (SELECT added_at FROM games WHERE id = ?2)), added_at, (SELECT added_at FROM games WHERE id = ?2)) WHERE id = ?1",
                params![t, game_id],
            )?;
            tx.execute("DELETE FROM games WHERE id = ?1", [game_id])?;
            forget_game_meta(&tx, game_id)?;
        }
        None => {
            tx.execute("UPDATE games SET name = ?1, norm = ?2, art_appid = NULL, pick = NULL WHERE id = ?3", params![name, norm, game_id])?;
            forget_game_meta(&tx, game_id)?;
        }
    }
    tx.commit()?;
    Ok(target)
}

pub fn remove_manual(conn: &mut Connection, game_id: i64) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    tx.execute("INSERT OR IGNORE INTO settings (k, v) SELECT 'removed_dir:' || store_id, '1' FROM game_sources WHERE game_id = ?1 AND store IN ('Manuel', 'Dossier')", [game_id])?;
    tx.execute("DELETE FROM game_sources WHERE game_id = ?1 AND store IN ('Manuel', 'Dossier')", [game_id])?;
    // La fiche n'est oubliée que si le jeu quitte vraiment la bibliothèque (aucune autre source).
    let deleted =
        tx.execute("DELETE FROM games WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM game_sources WHERE game_id = ?1)", [game_id])?;
    if deleted > 0 {
        forget_game_meta(&tx, game_id)?;
    }
    tx.commit()
}

pub fn clean_name(raw: &str) -> String {
    const NOISE: [&str; 9] = ["repack", "portable", "multi", "x64", "x86", "gog", "drm free", "drm-free", "Release"];
    let mut s = String::new();
    let mut depth = 0;
    for c in raw.chars() {
        match c {
            '[' | '(' | '{' => depth += 1,
            ']' | ')' | '}' => depth = (depth - 1).max(0),
            _ if depth == 0 => s.push(c),
            _ => {}
        }
    }
    if !s.contains(' ') {
        s = s.replace(['.', '_'], " ");
    }
    if let Some((left, group)) = s.rsplit_once('-')
        && group.len() >= 3
        && group.len() <= 12
        && left.trim().len() > 1
        && group.chars().all(|c| c.is_ascii_alphanumeric() && !c.is_lowercase())
        && group.chars().any(|c| c.is_ascii_alphabetic())
        && !group.chars().all(|c| "IVXL".contains(c))
    {
        s = left.to_string();
    }
    let words: Vec<&str> = s.split_whitespace().collect();
    let keep = words.iter().position(|w| {
        let l = w.to_lowercase();
        let version = l.strip_prefix('v').is_some_and(|r| r.starts_with(|c: char| c.is_ascii_digit())) || l == "build" || l == "update";
        version || NOISE.contains(&l.as_str())
    });
    let out = words[..keep.unwrap_or(words.len())].join(" ");
    let out = out.trim_matches(|c: char| c == '-' || c == '_' || c.is_whitespace()).to_string();
    if out.is_empty() { raw.trim().to_string() } else { out }
}

fn stem_name(stem: &str) -> String {
    let mut s = String::new();
    let mut prev = ' ';
    for c in stem.chars() {
        let c = if matches!(c, '-' | '_' | '.') { ' ' } else { c };
        if c.is_uppercase() && prev.is_lowercase() {
            s.push(' ');
        }
        s.push(c);
        prev = c;
    }
    let s = clean_name(&s);
    let words: Vec<&str> =
        s.split_whitespace().take_while(|w| !matches!(w.to_lowercase().as_str(), "setup" | "install" | "installer" | "launcher")).collect();
    let s = if words.is_empty() { clean_name(stem) } else { words.join(" ") };
    if s.chars().any(char::is_uppercase) {
        return s;
    }
    s.split(' ')
        .map(|w| {
            let mut c = w.chars();
            c.next().map(|f| f.to_uppercase().chain(c).collect()).unwrap_or_default()
        })
        .collect::<Vec<String>>()
        .join(" ")
}

pub fn manual_name(path: &Path) -> String {
    const GENERIC: [&str; 22] = [
        "bin",
        "binaries",
        "engine",
        "win64",
        "win32",
        "x64",
        "x86",
        "game",
        "retail",
        "shipping",
        "client",
        "app",
        "windows",
        "release",
        "debug",
        "bin64",
        "bin32",
        "x86_64",
        "win_x64",
        "windows64",
        "windowsnoeditor",
        "build",
    ];
    const PLACES: [&str; 14] = [
        "downloads",
        "téléchargements",
        "desktop",
        "bureau",
        "documents",
        "games",
        "jeux",
        "program files",
        "program files (x86)",
        "programs",
        "common",
        "users",
        "user",
        "public",
    ];
    path.ancestors()
        .skip(1)
        .filter_map(|p| p.file_name()?.to_str())
        .find(|n| !GENERIC.contains(&n.to_lowercase().as_str()))
        .filter(|n| !PLACES.contains(&n.to_lowercase().as_str()))
        .map(clean_name)
        .or_else(|| path.file_stem()?.to_str().map(stem_name))
        .unwrap_or_else(|| "Jeu".into())
}

pub fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

pub fn sync_installed(conn: &mut Connection, found: &[Found], failed: &[&str]) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    let before: HashSet<(String, String)> = {
        let mut stmt = tx.prepare("SELECT store, store_id FROM game_sources WHERE installed = 1")?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
        rows.collect::<rusqlite::Result<_>>()?
    };
    for store in crate::stores::DETECTED.iter().filter(|s| !failed.contains(s)) {
        tx.prepare_cached("UPDATE game_sources SET installed = 0 WHERE store = ?1")?.execute([store])?;
    }
    let mut added = 0;
    let mut exact = Vec::with_capacity(found.len());
    for f in found {
        exact.push(
            tx.prepare_cached("UPDATE game_sources SET installed = 1 WHERE store = ?1 AND store_id = ?2")?
                .execute(params![f.store, f.id])?,
        );
    }
    for (f, mut known) in found.iter().zip(exact) {
        // Identifiant-chemin (GOG, EA, itch…) remplacé par l'entrée magasin, ou `appName` Epic
        // résolu remplaçant l'ancien `artifactId` du nouveau client Epic (même jeu, même magasin).
        if known == 0 && (f.id.contains('\\') || f.store == "Epic") {
            let old = tx
                .prepare_cached(
                    "SELECT s.rowid, s.store_id, s.dir, g.norm = ?2 FROM game_sources s JOIN games g ON g.id = s.game_id
                 WHERE s.store = ?1 AND s.installed = 0 AND (g.norm = ?2 OR s.dir = ?3) ORDER BY s.rowid",
                )?
                .query_map(params![f.store, normalize(&f.name), f.dir], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, bool>(3)?))
                })?
                .filter_map(Result::ok)
                .find(|(_, p, d, same)| {
                    (d.as_deref().and_then(crate::track::folder).is_some() && *d == f.dir)
                        || (*same && p.get(..3).is_some_and(|d| Path::new(d).exists()) && !Path::new(p).exists())
                        // Fiche possédée (identifiant sans chemin, ex. numéro GOG) remplacée par l'installation.
                        || (*same && !p.contains('\\') && !p.contains('/'))
                });
            if let Some((rowid, ..)) = old {
                known = tx
                    .prepare_cached("UPDATE game_sources SET store_id = ?1, installed = 1 WHERE rowid = ?2")?
                    .execute(params![f.id, rowid])?;
            }
        }
        if known == 0 && add_game(&tx, f.store, &f.id, &f.name, true, 0, 0)? {
            added += 1;
        }
        let fresh = !before.contains(&(f.store.to_string(), f.id.clone()))
            && tx.prepare_cached("SELECT 1 FROM game_sources WHERE store = ?1 AND store_id = ?2 AND ?3 IS NOT NULL AND dir = ?3 AND installed_at IS NOT NULL")?
                .query_row(params![f.store, f.id, f.dir], |_| Ok(())).optional()?.is_none();
        tx.prepare_cached("UPDATE game_sources SET size = CASE WHEN ?3 IS NOT NULL THEN ?3 WHEN ?6 THEN NULL ELSE size END, needs_update = ?4, dir = coalesce(?5, dir),
             installed_at = CASE WHEN ?6 THEN ?7 ELSE installed_at END, update_size = ?8 WHERE store = ?1 AND store_id = ?2")?.execute(
            params![f.store, f.id, f.size, f.update, f.dir, fresh, now(), f.update_size],
        )?;
    }
    // Une boutique qui reconnaît un dossier remplace l'entrée « trouvé sur le disque » du même dossier.
    let claimed: HashSet<String> =
        found.iter().filter(|f| f.store != "Dossier" && f.store != "Manuel").filter_map(|f| f.dir.as_deref().map(dir_key)).collect();
    if !claimed.is_empty() {
        let stale: Vec<(i64, i64)> = tx
            .prepare("SELECT s.game_id, (SELECT count(*) FROM game_sources t WHERE t.game_id = s.game_id), coalesce(s.dir, '') FROM game_sources s WHERE s.store = 'Dossier'")?
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, String>(2)?)))?
            .filter_map(Result::ok)
            .filter_map(|(game, n, dir)| claimed.contains(&dir_key(&dir)).then_some((game, n)))
            .collect();
        for (game, n) in stale {
            tx.execute("DELETE FROM game_sources WHERE game_id = ?1 AND store = 'Dossier'", [game])?;
            if n == 1 {
                let deleted = tx.execute(
                    "DELETE FROM games WHERE id = ?1 AND favorite = 0 AND coalesce(note, '') = '' AND coalesce(custom_art, '') = '' AND coalesce(pick, '') = ''",
                    [game],
                )?;
                if deleted > 0 {
                    forget_game_meta(&tx, game)?;
                }
            }
        }
    }
    tx.commit()?;
    Ok(added)
}

fn dir_key(dir: &str) -> String {
    dir.replace('/', "\\").trim_end_matches('\\').to_lowercase()
}

/// Vrai si le disque du chemin est monté. Un jeu sur une clé USB débranchée n'est pas « disparu ».
fn drive_online(path: &str) -> bool {
    match path.as_bytes().get(1) {
        Some(b':') => Path::new(&format!("{}:\\", &path[..1])).exists(),
        _ => true,
    }
}

/// Retire les jeux trouvés sur le disque ou ajoutés à la main qui ne sont plus présents :
/// ils quittent la bibliothèque, les favoris et la liste des jeux masqués.
pub fn prune_missing(conn: &mut Connection) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    let stale: Vec<i64> = tx
        .prepare("SELECT rowid, coalesce(dir, store_id) FROM game_sources WHERE store IN ('Dossier', 'Manuel') AND installed = 0")?
        .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))?
        .filter_map(Result::ok)
        .filter(|(_, path)| drive_online(path))
        .map(|(row, _)| row)
        .collect();
    let mut removed = 0;
    for row in stale {
        removed += tx.execute("DELETE FROM game_sources WHERE rowid = ?1", [row])?;
    }
    // Jeux devenus orphelins (y compris ceux qui l'étaient déjà) : on oublie aussi leurs métadonnées.
    let orphans: Vec<i64> = tx
        .prepare("SELECT id FROM games g WHERE NOT EXISTS (SELECT 1 FROM game_sources s WHERE s.game_id = g.id)")?
        .query_map([], |r| r.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    tx.execute("DELETE FROM games WHERE NOT EXISTS (SELECT 1 FROM game_sources s WHERE s.game_id = games.id)", [])?;
    for game in orphans {
        forget_game_meta(&tx, game)?;
    }
    tx.commit()?;
    Ok(removed)
}

pub type Names = HashMap<u32, (String, String)>;
pub type Owned = (Vec<Played>, Names);

#[derive(Debug, PartialEq)]
pub struct Played {
    pub appid: u32,
    pub minutes: i64,
    pub last: i64,
}

pub fn parse_localconfig(vdf: &str) -> Vec<Played> {
    let mut out: BTreeMap<u32, Played> = BTreeMap::new();
    let mut path: Vec<String> = vec![];
    let mut key: Option<String> = None;
    let mut chars = vdf.chars();
    while let Some(c) = chars.next() {
        match c {
            '{' => path.push(key.take().unwrap_or_default()),
            '}' => {
                path.pop();
                key = None;
            }
            '"' => {
                let mut s = String::new();
                while let Some(c) = chars.next() {
                    match c {
                        '\\' => s.extend(chars.next()),
                        '"' => break,
                        _ => s.push(c),
                    }
                }
                let Some(k) = key.take() else {
                    key = Some(s);
                    continue;
                };
                let n = path.len();
                let in_apps = n >= 3 && path[n - 2].eq_ignore_ascii_case("apps") && path[n - 3].eq_ignore_ascii_case("Steam");
                let appid = path.last().and_then(|a| a.parse::<u32>().ok()).filter(|_| in_apps);
                let (Some(appid), Ok(v)) = (appid, s.parse::<i64>()) else { continue };
                let p = out.entry(appid).or_insert(Played { appid, minutes: 0, last: 0 });
                match k.as_str() {
                    "Playtime" => p.minutes = v,
                    "LastPlayed" => p.last = v,
                    _ => {}
                }
            }
            _ => {}
        }
    }
    out.into_values().filter(|p| p.minutes > 0 || p.last > 0).collect()
}

struct Cur<'a> {
    b: &'a [u8],
    p: usize,
}
impl<'a> Cur<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let s = self.b.get(self.p..self.p.checked_add(n)?)?;
        self.p += n;
        Some(s)
    }
    fn u8(&mut self) -> Option<u8> {
        Some(self.take(1)?[0])
    }
    fn u32(&mut self) -> Option<u32> {
        Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?))
    }
    fn cstr(&mut self) -> Option<String> {
        let len = self.b.get(self.p..)?.iter().position(|&c| c == 0)?;
        let s = String::from_utf8_lossy(self.take(len)?).into_owned();
        self.p += 1;
        Some(s)
    }
}

fn appinfo_each<T>(data: &[u8], wanted: &HashSet<u32>, mut read: impl FnMut(&mut Cur, Option<&[String]>) -> Option<T>) -> HashMap<u32, T> {
    let mut out = HashMap::new();
    let mut c = Cur { b: data, p: 0 };
    let magic = c.u32();
    c.u32();
    let strings: Option<Vec<String>> = match magic {
        Some(0x0756_4429) => {
            let Some(off) = c.take(8).and_then(|b| Some(u64::from_le_bytes(b.try_into().ok()?) as usize)) else { return out };
            let mut t = Cur { b: data, p: off };
            let Some(v) = t.u32().and_then(|n| (0..n).map(|_| t.cstr()).collect()) else { return out };
            Some(v)
        }
        Some(0x0756_4428) => None,
        _ => return out,
    };
    while let Some(appid) = c.u32().filter(|&a| a != 0) {
        let Some(end) = c.u32().map(|size| c.p + size as usize) else { break };
        if wanted.contains(&appid) {
            let mut kv = Cur { b: data.get(..end).unwrap_or(&[]), p: c.p + 60 };
            if let Some(v) = read(&mut kv, strings.as_deref()) {
                out.insert(appid, v);
            }
        }
        c.p = end;
    }
    out
}

pub fn appinfo_names(data: &[u8], wanted: &HashSet<u32>) -> Names {
    appinfo_each(data, wanted, common_name_type)
}

#[derive(Debug)]
enum Kv {
    S(String),
    N(i64),
    M(Vec<(String, Kv)>),
}

impl Kv {
    fn get(&self, k: &str) -> Option<&Kv> {
        match self {
            Kv::M(v) => v.iter().find(|(key, _)| key.eq_ignore_ascii_case(k)).map(|(_, v)| v),
            _ => None,
        }
    }
    fn text(&self) -> Option<&str> {
        if let Kv::S(s) = self { Some(s) } else { None }
    }
    fn num(&self) -> Option<i64> {
        match self {
            Kv::N(n) => Some(*n),
            Kv::S(s) => s.parse().ok(),
            Kv::M(_) => None,
        }
    }
}

fn parse_kv(c: &mut Cur, strings: Option<&[String]>, depth: u8) -> Option<Kv> {
    if depth > 64 {
        return None;
    }
    let mut out = vec![];
    loop {
        let t = c.u8()?;
        if t == 8 || t == 11 {
            return Some(Kv::M(out));
        }
        let key = match strings {
            Some(s) => s.get(c.u32()? as usize)?.clone(),
            None => c.cstr()?,
        };
        let v = match t {
            0 => parse_kv(c, strings, depth + 1)?,
            1 => Kv::S(c.cstr()?),
            2 | 4 | 6 => Kv::N(i32::from_le_bytes(c.take(4)?.try_into().ok()?) as i64),
            3 => Kv::N(f32::from_le_bytes(c.take(4)?.try_into().ok()?) as i64),
            7 | 10 => Kv::N(i64::from_le_bytes(c.take(8)?.try_into().ok()?)),
            _ => return None,
        };
        out.push((key, v));
    }
}

fn install_size(app: &Kv, lang: &str) -> Option<i64> {
    let Some(Kv::M(depots)) = app.get("depots") else { return None };
    let mut total: i64 = 0;
    for (id, d) in depots {
        if !id.bytes().all(|b| b.is_ascii_digit()) || d.get("dlcappid").is_some() || d.get("sharedinstall").is_some() {
            continue;
        }
        let config = d.get("config");
        let os = config.and_then(|c| c.get("oslist")).and_then(Kv::text).unwrap_or("");
        let language = config.and_then(|c| c.get("language")).and_then(Kv::text).unwrap_or("");
        if (!os.is_empty() && !os.contains("windows")) || (!language.is_empty() && language != lang) {
            continue;
        }
        total = total.saturating_add(
            d.get("manifests").and_then(|m| m.get("public")).and_then(|p| p.get("size")).and_then(Kv::num).unwrap_or(0).max(0),
        );
    }
    (total > 0).then_some(total)
}

pub fn appinfo_sizes(data: &[u8], wanted: &HashSet<u32>, lang: &str) -> HashMap<u32, i64> {
    appinfo_each(data, wanted, |kv, strings| {
        let root = parse_kv(kv, strings, 0)?;
        install_size(root.get("appinfo").unwrap_or(&root), lang)
    })
}

pub fn dir_size(path: &Path) -> u64 {
    fn walk(path: &Path, depth: u32) -> u64 {
        if depth > 64 {
            return 0;
        }
        let Ok(entries) = std::fs::read_dir(path) else { return 0 };
        entries
            .filter_map(Result::ok)
            .map(|e| match e.file_type() {
                Ok(t) if t.is_dir() => walk(&e.path(), depth + 1),
                Ok(t) if t.is_file() => e.metadata().map_or(0, |m| m.len()),
                _ => 0,
            })
            .sum()
    }
    walk(path, 0)
}

fn common_name_type(c: &mut Cur, strings: Option<&[String]>) -> Option<(String, String)> {
    let mut path: Vec<String> = vec![];
    let (mut name, mut kind) = (None, None);
    loop {
        let t = c.u8()?;
        if t == 8 || t == 11 {
            path.pop();
            if path.is_empty() {
                break;
            }
            continue;
        }
        let key = match strings {
            Some(s) => s.get(c.u32()? as usize)?.clone(),
            None => c.cstr()?,
        };
        match t {
            0 => path.push(key),
            1 => {
                let v = c.cstr()?;
                if path.len() == 2 && path[1] == "common" {
                    match key.as_str() {
                        "name" => name = Some(v),
                        "type" => kind = Some(v),
                        _ => {}
                    }
                    if name.is_some() && kind.is_some() {
                        break;
                    }
                }
            }
            2..=4 | 6 => {
                c.take(4)?;
            }
            7 | 10 => {
                c.take(8)?;
            }
            5 => while u16::from_le_bytes(c.take(2)?.try_into().ok()?) != 0 {},
            _ => return None,
        }
    }
    Some((name?, kind.unwrap_or_default()))
}

pub fn steam_played(installed: &[u32]) -> Owned {
    let Ok(steam) = steamlocate::SteamDir::locate() else { return Default::default() };
    let account = crate::steamapi::steam_id()
        .and_then(|id| id.parse::<u64>().ok())
        .and_then(|id| id.checked_sub(76561197960265728))
        .map(|a| a.to_string());
    let mut played: Vec<Played> = std::fs::read_dir(steam.path().join("userdata"))
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|d| account.as_deref().is_none_or(|a| d.file_name() == a))
        .filter_map(|d| std::fs::read_to_string(d.path().join(r"config\localconfig.vdf")).ok())
        .flat_map(|s| parse_localconfig(&s))
        .collect();
    played.sort_by_key(|p| p.appid);
    played.dedup_by(|b, a| {
        let same = a.appid == b.appid;
        if same {
            a.minutes = a.minutes.max(b.minutes);
            a.last = a.last.max(b.last);
        }
        same
    });
    let wanted = played.iter().map(|p| p.appid).chain(installed.iter().copied()).collect();
    let names = std::fs::read(steam.path().join(r"appcache\appinfo.vdf")).map(|d| appinfo_names(&d, &wanted)).unwrap_or_default();
    (played, names)
}

pub fn sync_played(conn: &mut Connection, played: &[Played], names: &Names) -> rusqlite::Result<usize> {
    let tx = conn.transaction()?;
    let mut added = 0;
    for p in played {
        let id = p.appid.to_string();
        let known = tx
            .prepare_cached(
                "UPDATE game_sources SET playtime = max(playtime, ?1), last_played = NULLIF(max(coalesce(last_played, 0), ?2), 0)
             WHERE store = 'Steam' AND store_id = ?3",
            )?
            .execute(params![p.minutes * 60, p.last, id])?;
        if known > 0 {
            continue;
        }
        let Some((name, _)) = names.get(&p.appid).filter(|(_, t)| t.eq_ignore_ascii_case("game")) else { continue };
        if add_game(&tx, "Steam", &id, name, false, p.minutes * 60, p.last)? {
            added += 1;
        }
    }
    tx.commit()?;
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn manual_names() {
        assert_eq!(manual_name(Path::new(r"C:\Jeux\Hollow Knight\hollow_knight.exe")), "Hollow Knight");
        assert_eq!(manual_name(Path::new(r"D:\Games\Satisfactory\Engine\Binaries\Win64\x.exe")), "Satisfactory");
        assert_eq!(manual_name(Path::new(r"D:\Outer Wilds\Bin\x64\OuterWilds.exe")), "Outer Wilds");
        assert_eq!(manual_name(Path::new(r"D:\Games\Demo.v1.0.3\Demo.exe")), "Demo");
        assert_eq!(manual_name(Path::new(r"D:\Jeux\Hollow Knight [FitGirl Repack]\hollow_knight.exe")), "Hollow Knight");
        assert_eq!(manual_name(Path::new(r"D:\Jeux\Lies of P v1.2 (Deluxe)\LOP.exe")), "Lies of P");
        assert_eq!(manual_name(Path::new(r"D:\Jeux\Half-Life 2\hl2.exe")), "Half-Life 2");
        assert_eq!(manual_name(Path::new(r"D:\Jeux\Spider-Man\Spider-Man.exe")), "Spider-Man");
        assert_eq!(manual_name(Path::new(r"D:\Jeux\Cyberpunk.2077-RUNE\bin\x64\Cyberpunk2077.exe")), "Cyberpunk 2077");
        assert_eq!(manual_name(Path::new(r"C:\Users\Exemple\Downloads\horizon-launcher-setup.exe")), "Horizon");
        assert_eq!(manual_name(Path::new(r"C:\Users\Exemple\Desktop\Demo.exe")), "Demo");
        assert_eq!(manual_name(Path::new(r"D:\Jeux\celeste.exe")), "Celeste");
        assert_eq!(manual_name(Path::new(r"D:\hollow_knight.exe")), "Hollow Knight");
        assert_eq!(manual_name(Path::new(r"C:\Users\Exemple\Downloads\celeste.exe")), "Celeste");
        assert_eq!(manual_name(Path::new(r"D:\Jeux\Hades\Release\x64\Hades.exe")), "Hades");
        assert_eq!(clean_name("Half-Life-2"), "Half-Life-2");
        assert_eq!(clean_name("Warcraft-III"), "Warcraft-III");
        assert_eq!(clean_name("Some.Game-CODEX"), "Some Game");
    }

    #[test]
    fn rename_merges_same_game() {
        let mut conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(crate::db::SCHEMA).unwrap();
        let tx = conn.transaction().unwrap();
        add_game(&tx, "Steam", "367520", "Hollow Knight", true, 60, 0).unwrap();
        tx.commit().unwrap();
        add_manual(&mut conn, r"C:\x\hk.exe", "Hk").unwrap();
        let m: i64 = conn.query_row("SELECT game_id FROM game_sources WHERE store = 'Manuel'", [], |r| r.get(0)).unwrap();
        conn.execute("UPDATE games SET note = 'n' WHERE id = ?1", [m]).unwrap();
        assert_eq!(rename_merge(&mut conn, m, "Autre").unwrap(), None);
        let e = add_manual(&mut conn, r"C:\y\a.exe", "®")
            .map(|_| {
                conn.query_row("SELECT game_id FROM game_sources WHERE store_id = 'C:\\y\\a.exe'", [], |r| r.get::<_, i64>(0)).unwrap()
            })
            .unwrap();
        add_manual(&mut conn, r"C:\z\b.exe", "!").unwrap();
        assert_eq!(rename_merge(&mut conn, e, "™").unwrap(), None);
        assert_eq!(conn.query_row("SELECT count(*) FROM games", [], |r| r.get::<_, i64>(0)).unwrap(), 4);
        conn.execute("DELETE FROM game_sources WHERE store_id IN ('C:\\y\\a.exe', 'C:\\z\\b.exe')", []).unwrap();
        conn.execute("DELETE FROM games WHERE id NOT IN (SELECT game_id FROM game_sources)", []).unwrap();
        let t = rename_merge(&mut conn, m, "Hollow Knight").unwrap().unwrap();
        assert_ne!(t, m);
        let (games, sources, note): (i64, i64, String) = conn.query_row(
            "SELECT (SELECT count(*) FROM games), (SELECT count(*) FROM game_sources WHERE game_id = ?1), (SELECT note FROM games WHERE id = ?1)",
            [t], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap();
        assert_eq!((games, sources, note.as_str()), (1, 2, "n"));
        let tx = conn.transaction().unwrap();
        add_game(&tx, "Steam", "70", "Half-Life", true, 0, 0).unwrap();
        tx.commit().unwrap();
        let hl: i64 = conn.query_row("SELECT game_id FROM game_sources WHERE store_id = '70'", [], |r| r.get(0)).unwrap();
        assert_eq!(rename_merge(&mut conn, hl, "Hollow Knight").unwrap(), None);
    }
    use rusqlite::Connection;

    fn mem() -> Connection {
        let c = Connection::open_in_memory().unwrap();
        // Même réglage que `db::open` : les tests doivent exercer les cascades réelles.
        c.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        c.execute_batch(crate::db::SCHEMA).unwrap();
        c
    }
    fn found(store: &'static str, id: &str, name: &str) -> Found {
        Found { store, id: id.into(), name: name.into(), ..Default::default() }
    }
    fn installed(c: &Connection, store: &str, id: &str) -> Option<bool> {
        c.query_row("SELECT installed FROM game_sources WHERE store=?1 AND store_id=?2", [store, id], |r| r.get(0)).ok()
    }

    #[test]
    fn remove_disk_game_is_remembered() {
        let mut c = mem();
        sync_installed(&mut c, &[found("Dossier", "D:\\Games\\Demo\\demo.exe", "Moto")], &[]).unwrap();
        let id: i64 = c.query_row("SELECT game_id FROM game_sources", [], |r| r.get(0)).unwrap();
        remove_manual(&mut c, id).unwrap();
        assert_eq!(installed(&c, "Dossier", "D:\\Games\\Demo\\demo.exe"), None);
        let k: String = c.query_row("SELECT k FROM settings WHERE k LIKE 'removed_dir:%'", [], |r| r.get(0)).unwrap();
        assert_eq!(k, "removed_dir:D:\\Games\\Demo\\demo.exe");
    }

    #[test]
    fn missing_disk_games_are_pruned_but_offline_drives_are_kept() {
        let mut c = mem();
        // Lettre de lecteur non montée choisie dynamiquement (Q: pouvait exister sur la machine).
        let offline = ('D'..='Z').rev().find(|l| !Path::new(&format!("{l}:\\")).exists()).expect("une lettre de lecteur libre");
        let offline_src = format!("{offline}:\\Jeux\\horsligne.exe");
        let offline_dir = format!("{offline}:\\Jeux");
        c.execute(
            "INSERT INTO games (id, name, norm, hidden) VALUES (1, 'Disparu', 'disparu', 1), (2, 'Hors ligne', 'horsligne', 0), (3, 'Present', 'present', 0), (4, 'Manuel', 'manuel', 0)",
            [],
        )
        .unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions, dir) VALUES
                (1, 'Dossier', 'C:\\Nowhere\\disparu.exe', 0, 0, 0, 'C:\\Nowhere'),
                (2, 'Dossier', ?1, 0, 0, 0, ?2),
                (3, 'Dossier', 'C:\\Jeux\\present.exe', 1, 0, 0, 'C:\\Jeux'),
                (4, 'Manuel', 'C:\\Nowhere\\manuel.exe', 0, 0, 0, NULL)",
            rusqlite::params![offline_src, offline_dir],
        )
        .unwrap();
        assert_eq!(prune_missing(&mut c).unwrap(), 2);
        let left: Vec<i64> = {
            let mut st = c.prepare("SELECT id FROM games ORDER BY id").unwrap();
            st.query_map([], |r| r.get(0)).unwrap().filter_map(Result::ok).collect()
        };
        assert_eq!(left, vec![2, 3], "un jeu masqué disparu ne doit plus rester");
        let hidden: i64 = c.query_row("SELECT count(*) FROM games WHERE hidden = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(hidden, 0);
    }

    /// `(fiche générique game:{id}, marqueurs meta_tried)` d'un jeu.
    fn game_meta(c: &Connection, id: i64) -> (i64, i64) {
        let meta: i64 = c.query_row("SELECT count(*) FROM epic_meta WHERE app = ?1", [format!("game:{id}")], |r| r.get(0)).unwrap();
        let tried: i64 = c.query_row("SELECT count(*) FROM meta_tried WHERE game_id = ?1", [id], |r| r.get(0)).unwrap();
        (meta, tried)
    }

    #[test]
    fn renommer_ou_fusionner_oublie_les_metadonnees_du_jeu() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Ancien', 'ancien'), (2, 'Cible', 'cible')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1, 'Manuel', 'C:\\x\\a.exe', 1, 0, 0), (2, 'Dossier', 'C:\\x\\b.exe', 1, 0, 0)",
            [],
        )
        .unwrap();
        c.execute("INSERT INTO epic_meta (app, about) VALUES ('game:1', 'fiche 1'), ('game:2', 'fiche 2')", []).unwrap();
        c.execute("INSERT INTO meta_tried (game_id, kind, at) VALUES (1, 'game', 1), (1, 'epic', 1), (2, 'game', 1)", []).unwrap();
        // Renommage sans fusion : la fiche générique et les essais de ce jeu sont oubliés.
        assert_eq!(rename_merge(&mut c, 1, "Nouveau nom").unwrap(), None);
        assert_eq!(game_meta(&c, 1), (0, 0));
        assert_eq!(game_meta(&c, 2), (1, 1), "les métadonnées des autres jeux restent");
        // Fusion : le jeu source disparaît avec ses métadonnées, la cible garde les siennes.
        c.execute("INSERT INTO epic_meta (app, about) VALUES ('game:1', 'fiche 1')", []).unwrap();
        c.execute("INSERT INTO meta_tried (game_id, kind, at) VALUES (1, 'game', 1)", []).unwrap();
        assert_eq!(rename_merge(&mut c, 1, "Cible").unwrap(), Some(2));
        assert_eq!(game_meta(&c, 1), (0, 0));
        assert_eq!(game_meta(&c, 2), (1, 1));
    }

    #[test]
    fn supprimer_manuel_efface_les_metadonnees_si_le_jeu_disparait() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Manuel', 'manuel'), (2, 'Mixte', 'mixte')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1, 'Manuel', 'C:\\x\\a.exe', 1, 0, 0), (2, 'Manuel', 'C:\\x\\b.exe', 1, 0, 0), (2, 'Steam', '620', 1, 0, 0)",
            [],
        )
        .unwrap();
        c.execute("INSERT INTO epic_meta (app, about) VALUES ('game:1', 'fiche 1'), ('game:2', 'fiche 2')", []).unwrap();
        c.execute("INSERT INTO meta_tried (game_id, kind, at) VALUES (1, 'game', 1), (2, 'game', 1)", []).unwrap();
        remove_manual(&mut c, 1).unwrap();
        assert_eq!(game_meta(&c, 1), (0, 0));
        let left: i64 = c.query_row("SELECT count(*) FROM games WHERE id = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(left, 0);
        // Le jeu qui garde une source Steam reste en bibliothèque avec sa fiche.
        remove_manual(&mut c, 2).unwrap();
        assert_eq!(game_meta(&c, 2), (1, 1));
        let kept: i64 = c.query_row("SELECT count(*) FROM games WHERE id = 2", [], |r| r.get(0)).unwrap();
        assert_eq!(kept, 1);
    }

    #[test]
    fn elaguer_efface_les_metadonnees_des_jeux_disparus() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Disparu', 'disparu'), (2, 'Present', 'present')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions, dir) VALUES
                (1, 'Dossier', 'C:\\Nowhere\\disparu.exe', 0, 0, 0, 'C:\\Nowhere'),
                (2, 'Dossier', 'C:\\Jeux\\present.exe', 1, 0, 0, 'C:\\Jeux')",
            [],
        )
        .unwrap();
        c.execute("INSERT INTO epic_meta (app, about) VALUES ('game:1', 'fiche 1'), ('game:2', 'fiche 2'), ('xbox:X', 'fiche x')", [])
            .unwrap();
        c.execute("INSERT INTO meta_tried (game_id, kind, at) VALUES (1, 'game', 1), (1, 'epic', 1), (2, 'game', 1)", []).unwrap();
        assert_eq!(prune_missing(&mut c).unwrap(), 1);
        assert_eq!(game_meta(&c, 1), (0, 0));
        assert_eq!(game_meta(&c, 2), (1, 1));
        let xbox: i64 = c.query_row("SELECT count(*) FROM epic_meta WHERE app = 'xbox:X'", [], |r| r.get(0)).unwrap();
        assert_eq!(xbox, 1, "les fiches des autres sources ne sont pas touchées");
    }

    #[test]
    fn une_entree_dossier_remplacee_par_un_magasin_efface_ses_metadonnees() {
        let mut c = mem();
        let disk = Found {
            store: "Dossier",
            id: r"C:\Jeux\Portal 2\portal2.exe".into(),
            // Nom différent de celui du magasin : la détection disque laisse une fiche
            // distincte, que l'entrée Steam remplace (même dossier).
            name: "Portail".into(),
            dir: Some(r"C:\Jeux\Portal 2".into()),
            ..Default::default()
        };
        sync_installed(&mut c, &[disk], &[]).unwrap();
        let old: i64 = c.query_row("SELECT game_id FROM game_sources WHERE store = 'Dossier'", [], |r| r.get(0)).unwrap();
        c.execute("INSERT INTO epic_meta (app, about) VALUES (?1, 'fiche')", [format!("game:{old}")]).unwrap();
        c.execute("INSERT INTO meta_tried (game_id, kind, at) VALUES (?1, 'game', 1)", [old]).unwrap();
        let steam = Found {
            store: "Steam",
            id: "620".into(),
            name: "Portal 2".into(),
            dir: Some(r"C:\Jeux\Portal 2".into()),
            ..Default::default()
        };
        sync_installed(&mut c, &[steam], &[]).unwrap();
        assert_eq!(game_meta(&c, old), (0, 0));
        let gone: i64 = c.query_row("SELECT count(*) FROM games WHERE id = ?1", [old], |r| r.get(0)).unwrap();
        assert_eq!(gone, 0, "un jeu Dossier sans favori ni note est remplacé par l'entrée Steam");
    }

    #[test]
    fn epic_catalog_keeps_games_only() {
        let json = r#"[
            {"namespace":"ns","id":"c1","title":" Alba ","categories":[{"path":"applications"},{"path":"games"}],"releaseInfo":[{"appId":"Alba1"}]},
            {"namespace":"ns","id":"c2","title":"Pack","categories":[{"path":"addons"}],"releaseInfo":[{"appId":"dlc"}],"mainGameItem":{"id":"c1"}},
            {"namespace":"ns","id":"c3","title":"Outil","categories":[{"path":"applications"},{"path":"software"}],"releaseInfo":[{"appId":"tool"}]}
        ]"#;
        let enc = {
            const T: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            let mut s = String::new();
            for ch in json.as_bytes().chunks(3) {
                let n = ch.iter().enumerate().fold(0u32, |a, (i, &b)| a | (b as u32) << (16 - 8 * i));
                for i in 0..=ch.len() {
                    s.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
                }
                for _ in ch.len()..3 {
                    s.push('=');
                }
            }
            s
        };
        assert_eq!(
            parse_epic_catalog(enc.as_bytes()),
            vec![EpicEntry {
                app: "Alba1".into(),
                namespace: "ns".into(),
                catalog: "c1".into(),
                title: "Alba".into(),
                tall: None,
                wide: None,
                desc: None
            }]
        );
        assert!(parse_epic_catalog(b"pas du base64 json").is_empty());
    }

    #[test]
    #[ignore = "machine réelle"]
    fn real_epic_catalog() {
        let all = epic_catalog();
        if all.is_empty() {
            eprintln!("Epic absent : test ignoré");
            return;
        }
        eprintln!("{} jeux Epic dans le cache", all.len());
        assert!(all.iter().all(|e| !e.app.is_empty() && !e.namespace.is_empty()));
    }

    #[test]
    fn epic_v2_item_is_parsed() {
        let v: serde_json::Value = serde_json::from_str(r#"{"id":"c1","namespace":"ns","title":" Alba ","categories":[{"path":"games"},{"path":"applications"}],"releaseInfo":[{"appId":"Alba1","platform":"Windows"}],"keyImages":[{"type":"DieselGameBoxTall","url":"https://cdn1.epicgames.com/x"},{"type":"DieselGameBox","url":"https://example.com/y"}],"longDescription":" Desc "}"#).unwrap();
        let e = epic_entry_from_item(&v).unwrap();
        assert_eq!(
            (e.app.as_str(), e.namespace.as_str(), e.catalog.as_str(), e.title.as_str(), e.desc.as_deref()),
            ("Alba1", "ns", "c1", "Alba", Some("Desc"))
        );
        assert_eq!(e.tall.as_deref(), Some("https://cdn1.epicgames.com/x?w=400&h=533&resize=1&quality=medium"));
        assert_eq!(e.wide, None);
        assert!(epic_entry_from_item(&serde_json::json!({"categories":[{"path":"addons"}]})).is_none());
    }

    fn tmp_dir(tag: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("manette-test-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn new_client_installations_are_read() {
        let root = tmp_dir("epic-installations");
        let game = root.join("jeux").join("LawnMowing");
        std::fs::create_dir_all(&game).unwrap();
        std::fs::create_dir_all(root.join(r"cache\manifest-summaries")).unwrap();
        let catalog: serde_json::Map<String, serde_json::Value> =
            serde_json::from_str(r#"{"i1":{"title":" Lawn Mowing Simulator ","categories":[{"path":"games"}]}}"#).unwrap();
        let rec = |id: &str, art: &str, complete: bool, ver: &str, pending: &str, parent: &str| {
            serde_json::json!({
                "installationId": id, "complete": complete, "dir": game.display().to_string(),
                "namespace": "ns", "itemId": "i1", "artifactId": art, "version": ver,
                "pendingVersion": pending, "parentInstallationId": parent,
            })
            .to_string()
        };
        let log = [
            r#"{"version":1,"writtenAt":"2026-12-09T17:54:32Z","entries":0}"#.to_string(),
            rec("A", "art1", false, "", "v1", ""),
            rec("A", "art1", true, "v1", "", ""),
            rec("B", "dlc", true, "v1", "", "A"),
            rec("A", "art1", false, "v1", "v2", ""),
        ]
        .join("\n");
        std::fs::write(root.join("installations.jsonl"), log).unwrap();
        std::fs::write(root.join(r"cache\manifest-summaries\A.json"), r#"{"installSize":23934775449}"#).unwrap();
        assert_eq!(
            epic_installations(&root, &catalog, &HashMap::new()),
            vec![Found {
                store: "Epic",
                id: "art1".into(),
                name: "Lawn Mowing Simulator".into(),
                size: Some(23934775449),
                update: true,
                update_size: None,
                dir: Some(game.display().to_string()),
            }]
        );
        assert_eq!(epic_installed(&tmp_dir("epic-vide")), Some(vec![]));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn new_client_installations_use_app_name_when_resolved() {
        let root = tmp_dir("epic-app-name");
        let game = root.join("jeux").join("LawnMowing");
        std::fs::create_dir_all(&game).unwrap();
        std::fs::create_dir_all(root.join(r"cache\prod\account\acc1")).unwrap();
        // Catalogue : itemId → releaseInfo.appId (appName).
        std::fs::write(
            root.join(r"cache\prod\catalog-cache.json"),
            r#"{"items":{"i1":{"item":{"title":"Lawn Mowing Simulator","categories":[{"path":"games"}],"releaseInfo":[{"appId":"Quail","platform":["Windows"]}]}}}}"#,
        )
        .unwrap();
        // Bibliothèque : appName pour un second item, absent du catalogue.
        std::fs::write(
            root.join(r"cache\prod\account\acc1\library-cache.json"),
            r#"{"items":[{"appId":{"itemId":"i2","appName":"AppTwo"},"title":"Deuxieme Jeu"}]}"#,
        )
        .unwrap();
        let rec = |id: &str, item: &str, art: &str| {
            serde_json::json!({
                "installationId": id, "complete": true, "dir": game.display().to_string(), "namespace": "ns",
                "itemId": item, "artifactId": art, "version": "v1", "pendingVersion": "", "parentInstallationId": "",
            })
            .to_string()
        };
        std::fs::write(root.join("installations.jsonl"), [rec("A", "i1", "art1"), rec("B", "i2", "art2")].join("\n")).unwrap();
        let mut found = epic_installed(&root).unwrap();
        found.sort_by(|a, b| a.id.cmp(&b.id));
        assert_eq!(found.iter().map(|f| f.id.as_str()).collect::<Vec<_>>(), ["AppTwo", "Quail"]);
        assert_eq!(found[1].name, "Lawn Mowing Simulator");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn sync_installed_replaces_epic_artifact_by_app_name() {
        let mut c = mem();
        sync_owned(&mut c, "Epic", &[("Quail".into(), "Lawn Mowing Simulator".into())]).unwrap();
        // Ancienne base : le nouveau client avait enregistré l'artifactId comme id installé.
        c.execute("UPDATE game_sources SET store_id = 'art1', installed = 1 WHERE store = 'Epic'", []).unwrap();
        assert_eq!(installed(&c, "Epic", "art1"), Some(true));
        let f = Found { dir: Some(r"D:\Epic\LawnMowing".into()), ..found("Epic", "Quail", "Lawn Mowing Simulator") };
        assert_eq!(sync_installed(&mut c, &[f], &[]).unwrap(), 0);
        assert_eq!(installed(&c, "Epic", "art1"), None, "l'ancien artifactId est remplacé, pas dupliqué");
        assert_eq!(installed(&c, "Epic", "Quail"), Some(true));
        assert_eq!(c.query_row("SELECT count(*) FROM games", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
        assert_eq!(c.query_row("SELECT count(*) FROM game_sources WHERE store = 'Epic'", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    }

    #[test]
    fn store_install_replaces_disk_entry() {
        let mut c = mem();
        let disk = Found {
            dir: Some(r"D:\Jeux Epic Games\LawnMowing".into()),
            ..found("Dossier", r"D:\Jeux Epic Games\LawnMowing\game.exe", "Lawn")
        };
        sync_installed(&mut c, &[disk], &[]).unwrap();
        assert_eq!(installed(&c, "Dossier", r"D:\Jeux Epic Games\LawnMowing\game.exe"), Some(true));
        let epic = Found { dir: Some(r"D:/Jeux Epic Games/LawnMowing/".into()), ..found("Epic", "art1", "Lawn Mowing Simulator") };
        sync_installed(&mut c, &[epic], &[]).unwrap();
        assert_eq!(installed(&c, "Dossier", r"D:\Jeux Epic Games\LawnMowing\game.exe"), None);
        assert_eq!(installed(&c, "Epic", "art1"), Some(true));
        assert_eq!(c.query_row("SELECT count(*) FROM games", [], |r| r.get::<_, i64>(0)).unwrap(), 1);
    }

    #[test]
    #[ignore = "machine réelle"]
    fn real_epic_installed() {
        let Some(dir) = epic_data_dir() else { return };
        let all = epic_installed(&dir).unwrap_or_default();
        if all.is_empty() {
            eprintln!("Epic absent : test ignoré");
            return;
        }
        for f in &all {
            eprintln!("Epic installé : {} [{}] {}", f.name, f.id, f.dir.as_deref().unwrap_or(""));
        }
        assert!(all.iter().all(|f| !f.id.is_empty() && !f.name.is_empty() && f.dir.is_some()));
    }

    #[test]
    fn owned_apps_keep_games_and_skip_addons() {
        let library: Vec<serde_json::Value> = serde_json::from_str(
            r#"[
            {"appId":{"namespaceId":"ns","itemId":"g1","appName":"Game1"},"title":" Game 1 ","recordType":"APPLICATION"},
            {"appId":{"namespaceId":"ns","itemId":"d1","appName":"Dlc1"},"title":"Dlc","recordType":"APPLICATION"},
            {"appId":{"namespaceId":"ns","itemId":"x1","appName":"Tool"},"title":"Tool","recordType":"APPLICATION"}
        ]"#,
        )
        .unwrap();
        let cat: serde_json::Map<String, serde_json::Value> = serde_json::from_str(
            r#"{
            "g1":{"categories":[{"path":"games"}]},
            "d1":{"categories":[{"path":"addons"}]},
            "x1":{"categories":[{"path":"applications"},{"path":"software"}]}
        }"#,
        )
        .unwrap();
        assert_eq!(library_owned_apps(&library, &cat), vec![("Game1".to_string(), "Game 1".to_string())]);
    }

    #[test]
    #[ignore = "machine réelle"]
    fn real_epic_owned() {
        let all = epic_owned_apps();
        if all.is_empty() {
            eprintln!("Epic absent : test ignoré");
            return;
        }
        assert!(all.iter().all(|(app, _)| !app.is_empty()));
    }

    #[test]
    fn epic_game_manifest_is_read() {
        let json = r#"{"DisplayName":"Fortnite","AppName":"Fortnite","bIsIncompleteInstall":false,"MainGameAppName":"Fortnite"}"#;
        assert_eq!(parse_epic_item(json), Some(found("Epic", "Fortnite", "Fortnite")));
    }

    #[test]
    fn epic_dlc_and_incomplete_installs_are_ignored() {
        let dlc = r#"{"DisplayName":"Pack","AppName":"dlc1","bIsIncompleteInstall":false,"MainGameAppName":"Game"}"#;
        let partial = r#"{"DisplayName":"Game","AppName":"Game","bIsIncompleteInstall":true,"MainGameAppName":"Game"}"#;
        assert_eq!(parse_epic_item(dlc), None);
        assert_eq!(parse_epic_item(partial), None);
        assert_eq!(parse_epic_item("pas du json"), None);
        let engine = r#"{"DisplayName":"Unreal Engine","AppName":"UE_5.3","bIsIncompleteInstall":false,"MainGameAppName":"UE_5.3","AppCategories":["engines","applications"]}"#;
        assert_eq!(parse_epic_item(engine), None);
    }

    #[test]
    fn sync_marks_installed_adds_new_and_unmarks_removed() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Portal 2', 'portal2'), (2, 'Team Fortress 2', 'teamfortress2')", [])
            .unwrap();
        c.execute("INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES (1, 'Steam', '620', 0, 0, 0), (2, 'Steam', '440', 1, 0, 0)", []).unwrap();
        let new = sync_installed(&mut c, &[found("Steam", "620", "Portal 2"), found("Steam", "400", "Portal")], &[]).unwrap();
        assert_eq!(new, 1);
        assert_eq!(installed(&c, "Steam", "620"), Some(true));
        assert_eq!(installed(&c, "Steam", "440"), Some(false));
        assert_eq!(installed(&c, "Steam", "400"), Some(true));
        sync_installed(&mut c, &[], &["Steam"]).unwrap();
        assert_eq!(installed(&c, "Steam", "620"), Some(true));
        let fresh: Option<i64> = c.query_row("SELECT installed_at FROM game_sources WHERE store_id = '620'", [], |r| r.get(0)).unwrap();
        sync_installed(&mut c, &[found("Steam", "620", "Portal 2")], &[]).unwrap();
        let again: Option<i64> = c.query_row("SELECT installed_at FROM game_sources WHERE store_id = '620'", [], |r| r.get(0)).unwrap();
        assert_eq!(fresh, again);
        c.execute("UPDATE game_sources SET installed_at = 5, size = 9 WHERE store_id = '620'", []).unwrap();
        let on_d = Found { dir: Some("D:\\Steam\\Portal 2".into()), ..found("Steam", "620", "Portal 2") };
        sync_installed(&mut c, std::slice::from_ref(&on_d), &[]).unwrap();
        sync_installed(&mut c, &[], &[]).unwrap();
        assert_eq!(installed(&c, "Steam", "620"), Some(false));
        sync_installed(&mut c, &[on_d], &[]).unwrap();
        let back: (i64, Option<i64>) =
            c.query_row("SELECT installed_at, size FROM game_sources WHERE store_id = '620'", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!(back, (5, Some(9)));
    }

    #[test]
    fn import_possede_sans_doublon_du_meme_magasin() {
        let mut c = mem();
        // Possédé GOG (numéro), puis installé (chemin d'exécutable) : une seule fiche,
        // la source installée remplace l'identifiant possédé.
        assert_eq!(sync_owned(&mut c, "GOG", &[("123456".into(), "Cuphead".into())]).unwrap(), 1);
        assert_eq!(installed(&c, "GOG", "123456"), Some(false));
        assert_eq!(sync_owned(&mut c, "GOG", &[("123456".into(), "Cuphead".into()), ("999".into(), "Autre Jeu".into())]).unwrap(), 1);
        sync_installed(&mut c, &[found("GOG", r"D:\GOG\Cuphead\cuphead.exe", "Cuphead")], &[]).unwrap();
        let rows: Vec<(String, i64)> = c
            .prepare("SELECT s.store_id, s.installed FROM game_sources s JOIN games g ON g.id = s.game_id WHERE g.norm = 'cuphead'")
            .unwrap()
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap()
            .filter_map(Result::ok)
            .collect();
        assert_eq!(rows, vec![(r"D:\GOG\Cuphead\cuphead.exe".to_string(), 1)]);
        // Même nom dans un autre magasin : une seule fiche, deux sources.
        assert_eq!(sync_owned(&mut c, "Epic", &[("Cuphead".into(), "Cuphead".into())]).unwrap(), 0);
        let games: i64 = c.query_row("SELECT count(*) FROM games WHERE norm = 'cuphead'", [], |r| r.get(0)).unwrap();
        assert_eq!(games, 1);
        // Import possédé après coup sur un jeu déjà installé : pas de doublon.
        let mut c2 = mem();
        sync_installed(&mut c2, &[found("GOG", r"D:\GOG\Cuphead\cuphead.exe", "Cuphead")], &[]).unwrap();
        assert_eq!(sync_owned(&mut c2, "GOG", &[("123456".into(), "Cuphead".into())]).unwrap(), 0);
        let n: i64 = c2.query_row("SELECT count(*) FROM games", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1);
    }

    #[test]
    fn sync_merges_an_epic_game_with_the_same_steam_game() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Brotato', 'brotato')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES (1, 'Steam', '1942280', 0, 0, 0)",
            [],
        )
        .unwrap();
        let new = sync_installed(&mut c, &[found("Epic", "abc", "Brotato")], &[]).unwrap();
        assert_eq!(new, 0);
        let game: i64 = c.query_row("SELECT game_id FROM game_sources WHERE store='Epic'", [], |r| r.get(0)).unwrap();
        assert_eq!(game, 1);
    }

    #[test]
    fn install_size_keeps_windows_and_user_language() {
        let depot = |cfg: &[(&str, &str)], size: i64| {
            let cfg = cfg.iter().map(|(k, v)| (k.to_string(), Kv::S(v.to_string()))).collect();
            let public = Kv::M(vec![("size".into(), Kv::N(size))]);
            Kv::M(vec![("config".into(), Kv::M(cfg)), ("manifests".into(), Kv::M(vec![("public".into(), public)]))])
        };
        let app = Kv::M(vec![(
            "depots".into(),
            Kv::M(vec![
                ("1".into(), depot(&[], 100)),
                ("2".into(), depot(&[("oslist", "macos")], 50)),
                ("3".into(), depot(&[("language", "french")], 10)),
                ("4".into(), depot(&[("language", "german")], 10)),
                ("branches".into(), Kv::M(vec![])),
            ]),
        )]);
        assert_eq!(install_size(&app, "french"), Some(110));
    }

    #[test]
    fn sync_follows_a_moved_exe_game() {
        let mut c = mem();
        let new = sync_installed(&mut c, &[found("EA app", r"C:\Jeux\bf.exe", "Battlefield")], &[]).unwrap();
        assert_eq!(new, 1);
        let new = sync_installed(&mut c, &[found("EA app", r"D:\Jeux\bf.exe", "Battlefield")], &[]).unwrap();
        assert_eq!(new, 0);
        let games: i64 = c.query_row("SELECT count(*) FROM games", [], |r| r.get(0)).unwrap();
        assert_eq!(games, 1);
        assert_eq!(installed(&c, "EA app", r"D:\Jeux\bf.exe"), Some(true));
    }

    #[test]
    fn localconfig_playtime_is_read_only_under_steam_apps() {
        let vdf = r#""UserLocalConfigStore" { "Software" { "Valve" { "Steam" { "apps" {
            "7" { "cloud" { "last_sync_state" "synchronized" } }
            "440" { "LastPlayed" "1796076472" "Playtime" "44794" "autocloud" { "lastlaunch" "1" } }
            "620" { "Playtime" "30" }
        } } } } "apps" { "999" { "Playtime" "5" } } }"#;
        assert_eq!(
            parse_localconfig(vdf),
            vec![Played { appid: 440, minutes: 44794, last: 1796076472 }, Played { appid: 620, minutes: 30, last: 0 }]
        );
    }

    fn appinfo_v29() -> Vec<u8> {
        let strings = ["appinfo", "common", "name", "type"];
        let entry = |appid: u32, name: &str, kind: &str| {
            let mut kv = vec![0u8];
            kv.extend(0u32.to_le_bytes());
            kv.push(0);
            kv.extend(1u32.to_le_bytes());
            for (k, v) in [(2u32, name), (3, kind)] {
                kv.push(1);
                kv.extend(k.to_le_bytes());
                kv.extend(v.as_bytes());
                kv.push(0);
            }
            kv.extend([8, 8]);
            let mut e = appid.to_le_bytes().to_vec();
            e.extend(((60 + kv.len()) as u32).to_le_bytes());
            e.extend([0u8; 60]);
            e.extend(kv);
            e
        };
        let mut body = [entry(440, "Team Fortress 2", "Game"), entry(228980, "Redist", "Tool")].concat();
        body.extend(0u32.to_le_bytes());
        let mut f = 0x0756_4429u32.to_le_bytes().to_vec();
        f.extend(1u32.to_le_bytes());
        f.extend(((16 + body.len()) as u64).to_le_bytes());
        f.extend(body);
        f.extend((strings.len() as u32).to_le_bytes());
        for s in strings {
            f.extend(s.as_bytes());
            f.push(0);
        }
        f
    }

    #[test]
    fn appinfo_v29_gives_name_and_type() {
        let names = appinfo_names(&appinfo_v29(), &HashSet::from([440, 228980, 1]));
        assert_eq!(names.get(&440), Some(&("Team Fortress 2".into(), "Game".into())));
        assert_eq!(names.get(&228980), Some(&("Redist".into(), "Tool".into())));
        assert_eq!(names.len(), 2);
        assert!(appinfo_names(b"pas un appinfo", &HashSet::from([440])).is_empty());
    }

    #[test]
    fn sync_played_updates_known_and_adds_only_games() {
        let mut c = mem();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Portal 2', 'portal2')", []).unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES (1, 'Steam', '620', 1, 99999, 0)",
            [],
        )
        .unwrap();
        let played = [
            Played { appid: 620, minutes: 10, last: 1700000000 },
            Played { appid: 440, minutes: 60, last: 1800000000 },
            Played { appid: 228980, minutes: 5, last: 0 },
        ];
        let names = HashMap::from([(440, ("Team Fortress 2".into(), "game".into())), (228980, ("Redist".into(), "Tool".into()))]);
        assert_eq!(sync_played(&mut c, &played, &names).unwrap(), 1);
        let get = |id: &str| {
            c.query_row("SELECT playtime, last_played FROM game_sources WHERE store_id=?1", [id], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, Option<i64>>(1)?))
            })
            .ok()
        };
        assert_eq!(get("620"), Some((99999, Some(1700000000))));
        assert_eq!(get("440"), Some((3600, Some(1800000000))));
        assert_eq!(get("228980"), None);
    }

    #[test]
    #[ignore = "machine réelle"]
    fn real_steam_files() {
        let (played, names) = steam_played(&[]);
        if played.is_empty() {
            eprintln!("Steam absent : test ignoré");
            return;
        }
        let games = names.values().filter(|(_, t)| t.eq_ignore_ascii_case("game")).count();
        eprintln!("{} jeux lancés, {} noms trouvés dont {games} jeux", played.len(), names.len());
        assert!(names.len() * 2 > played.len(), "la plupart des noms doivent être trouvés");
        let mut c = mem();
        sync_installed(&mut c, &steam_installed().unwrap(), &[]).unwrap();
        sync_played(&mut c, &played, &names).unwrap();
        let all = crate::db::all_games(&c).unwrap().len();
        let with_time: i64 = c.query_row("SELECT count(DISTINCT game_id) FROM game_sources WHERE playtime > 0", [], |r| r.get(0)).unwrap();
        eprintln!("base neuve : {all} jeux, {with_time} avec temps de jeu");
        assert!(with_time > 0);
    }
}
