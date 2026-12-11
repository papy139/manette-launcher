//! Succès Steam : cache local des succès (débloqués) et de leur schéma (noms, icônes),
//! puis synchronisation depuis l'API Web Steam. Phase 1 : lecture seule, rien n'est publié.

use crate::Db;
use crate::scan;
use crate::steamapi;
use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};
use std::time::Duration;
use tauri::{Manager, State};

/// Pause entre deux appels à l'API des succès : Steam limite le débit, un appel à la fois.
const PAUSE_MS: u64 = 150;
/// Un état plus vieux que six heures est périmé.
const STALE_SECS: i64 = 6 * 3600;
/// Réglage local : date de la dernière synchronisation menée jusqu'au bout.
/// Une synchronisation interrompue ne l'écrit pas, la prochaine relance reprend le travail.
const FULL_KEY: &str = "ach_last_full_sync";

// ---------------------------------------------------------------------------
// Analyse des réponses de l'API Steam (pure, testable sans réseau)
// ---------------------------------------------------------------------------

/// Un succès tel que renvoyé par GetPlayerAchievements.
#[derive(Debug, PartialEq)]
pub(crate) struct AchUnlock {
    pub api: String,
    pub achieved: bool,
    /// Horodatage Unix du déblocage, 0 quand Steam ne le fournit pas.
    pub at: i64,
}

/// Réponse de GetPlayerAchievements : les succès, ou l'erreur déclarée par Steam
/// (profil privé, jeu sans statistiques…).
#[derive(Debug, Default, PartialEq)]
pub(crate) struct PlayerStats {
    pub achievements: Vec<AchUnlock>,
    pub error: Option<String>,
}

pub(crate) fn parse_player(json: &str) -> Option<PlayerStats> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let stats = v.get("playerstats")?.as_object()?;
    let error = stats.get("error").and_then(|e| e.as_str()).map(|e| e.trim().to_string()).filter(|e| !e.is_empty());
    let achievements = stats
        .get("achievements")
        .and_then(|a| a.as_array())
        .map(|list| {
            list.iter()
                .filter_map(|a| {
                    let api = a.get("apiname").and_then(|x| x.as_str())?.trim();
                    (!api.is_empty()).then(|| AchUnlock {
                        api: api.to_string(),
                        achieved: a.get("achieved").and_then(|x| x.as_i64()).is_some_and(|n| n != 0),
                        at: a.get("unlocktime").and_then(|x| x.as_i64()).unwrap_or(0),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    Some(PlayerStats { achievements, error })
}

/// Fiche d'un succès telle que renvoyée par GetSchemaForGame.
#[derive(Debug, Default, PartialEq, Clone)]
pub(crate) struct AchDef {
    pub api: String,
    pub name: String,
    pub descr: String,
    pub icon: String,
    pub gray: String,
    pub hidden: bool,
}

pub(crate) fn parse_schema(json: &str) -> Option<Vec<AchDef>> {
    let v: serde_json::Value = serde_json::from_str(json).ok()?;
    let game = v.get("game")?.as_object()?;
    let list = game.get("availableGameStats").and_then(|s| s.get("achievements")).and_then(|a| a.as_array());
    Some(list.map(|l| l.iter().filter_map(parse_def).collect()).unwrap_or_default())
}

fn parse_def(a: &serde_json::Value) -> Option<AchDef> {
    let api = a.get("name").and_then(|x| x.as_str())?.trim();
    if api.is_empty() {
        return None;
    }
    let text = |k: &str| a.get(k).and_then(|x| x.as_str()).unwrap_or_default().trim().to_string();
    // Les icônes viennent du CDN Steam : on n'accepte qu'un lien chiffré.
    let url =
        |k: &str| a.get(k).and_then(|x| x.as_str()).map(str::trim).filter(|u| u.starts_with("https://")).unwrap_or_default().to_string();
    Some(AchDef {
        api: api.to_string(),
        name: text("displayName"),
        descr: text("description"),
        icon: url("icon"),
        gray: url("icongray"),
        hidden: a.get("hidden").and_then(|x| x.as_i64()).is_some_and(|n| n != 0),
    })
}

// ---------------------------------------------------------------------------
// Modèles envoyés au front
// ---------------------------------------------------------------------------

/// Un succès prêt à afficher : verrouillé (`at` absent) ou débloqué (`at` = horodatage Unix).
#[derive(Serialize, Debug, PartialEq, Clone)]
pub(crate) struct AchItem {
    pub api: String,
    pub name: String,
    pub desc: String,
    pub icon: String,
    pub gray: String,
    pub hidden: bool,
    pub at: Option<i64>,
}

#[derive(Serialize, Debug, PartialEq)]
pub(crate) struct AchGame {
    pub total: i64,
    pub unlocked: i64,
    /// Dernière synchronisation réussie avec Steam.
    pub synced: bool,
    pub items: Vec<AchItem>,
}

/// Agrégats de tous les jeux synchronisés.
#[derive(Serialize, Debug, Default, PartialEq)]
pub(crate) struct AchState {
    /// Jeux ayant au moins un succès.
    pub games: i64,
    pub unlocked: i64,
    pub total: i64,
    /// Dernière synchronisation, 0 si aucune.
    pub synced_at: i64,
}

// ---------------------------------------------------------------------------
// Base locale
// ---------------------------------------------------------------------------

/// Identifiants Steam numériques présents dans la bibliothèque locale.
pub(crate) fn local_steam_ids(conn: &Connection) -> rusqlite::Result<Vec<String>> {
    let mut stmt = conn.prepare("SELECT store_id FROM game_sources WHERE store = 'Steam' AND store_id GLOB '[0-9]*'")?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0))?;
    rows.collect()
}

/// Candidats à la synchronisation : jeux possédés (GetOwnedGames) ∩ bibliothèque locale,
/// dédoublonnés et triés. Fonction pure, testable sans base ni réseau.
pub(crate) fn select_candidates(owned: &[u32], local: &[String]) -> Vec<String> {
    let owned: HashSet<u32> = owned.iter().copied().collect();
    let mut ids: Vec<u32> = local.iter().filter_map(|s| s.trim().parse::<u32>().ok()).filter(|a| owned.contains(a)).collect();
    ids.sort_unstable();
    ids.dedup();
    ids.into_iter().map(|a| a.to_string()).collect()
}

/// Écrit l'état d'un jeu (succès débloqués inclus) après une synchronisation réussie.
/// Les succès débloqués du jeu sont remplacés, les autres jeux ne sont pas touchés.
pub(crate) fn store_game(conn: &mut Connection, appid: &str, stats: &PlayerStats, now: i64) -> rusqlite::Result<()> {
    let total = stats.achievements.len() as i64;
    let unlocked = stats.achievements.iter().filter(|a| a.achieved).count() as i64;
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO ach_game (appid, total, unlocked, synced_at, ok) VALUES (?1, ?2, ?3, ?4, 1)
         ON CONFLICT(appid) DO UPDATE SET total = excluded.total, unlocked = excluded.unlocked,
             synced_at = excluded.synced_at, ok = 1",
        params![appid, total, unlocked, now],
    )?;
    tx.execute("DELETE FROM ach_unlocked WHERE appid = ?1", [appid])?;
    {
        let mut ins = tx.prepare("INSERT OR REPLACE INTO ach_unlocked (appid, api, at) VALUES (?1, ?2, ?3)")?;
        for a in stats.achievements.iter().filter(|a| a.achieved) {
            // unlocktime absent ou nul : on retient l'heure de la synchronisation.
            let at = if a.at > 0 { a.at } else { now };
            ins.execute(params![appid, a.api, at])?;
        }
    }
    tx.commit()
}

/// Remplace le schéma des succès d'un jeu (noms, descriptions, icônes).
pub(crate) fn store_defs(conn: &mut Connection, appid: &str, defs: &[AchDef]) -> rusqlite::Result<()> {
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM ach_item WHERE appid = ?1", [appid])?;
    {
        let mut ins = tx
            .prepare("INSERT OR REPLACE INTO ach_item (appid, api, name, descr, icon, gray, hidden) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)")?;
        for d in defs {
            ins.execute(params![appid, d.api, d.name, d.descr, d.icon, d.gray, d.hidden])?;
        }
    }
    tx.commit()
}

fn schema_count(conn: &Connection, appid: &str) -> rusqlite::Result<i64> {
    conn.query_row("SELECT count(*) FROM ach_item WHERE appid = ?1", [appid], |r| r.get(0))
}

fn load_defs(conn: &Connection, appid: &str) -> rusqlite::Result<Vec<AchDef>> {
    let mut stmt =
        conn.prepare("SELECT api, name, descr, icon, gray, hidden FROM ach_item WHERE appid = ?1 ORDER BY name COLLATE NOCASE")?;
    let rows = stmt.query_map([appid], |r| {
        Ok(AchDef { api: r.get(0)?, name: r.get(1)?, descr: r.get(2)?, icon: r.get(3)?, gray: r.get(4)?, hidden: r.get(5)? })
    })?;
    rows.collect()
}

fn load_unlocked(conn: &Connection, appid: &str) -> rusqlite::Result<HashMap<String, i64>> {
    let mut stmt = conn.prepare("SELECT api, at FROM ach_unlocked WHERE appid = ?1")?;
    let rows = stmt.query_map([appid], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?;
    rows.collect()
}

fn build_game(total: i64, unlocked: i64, synced: bool, defs: &[AchDef], times: &HashMap<String, i64>) -> AchGame {
    let mut items: Vec<AchItem> = defs
        .iter()
        .map(|d| AchItem {
            api: d.api.clone(),
            name: if d.name.is_empty() { d.api.clone() } else { d.name.clone() },
            desc: d.descr.clone(),
            icon: d.icon.clone(),
            gray: d.gray.clone(),
            hidden: d.hidden,
            at: times.get(&d.api).copied(),
        })
        .collect();
    // Sans schéma en cache (ou succès absent du schéma), le déblocage reste affichable grâce à son identifiant.
    for (api, at) in times.iter().filter(|(api, _)| !defs.iter().any(|d| d.api == **api)) {
        items.push(AchItem {
            api: api.clone(),
            name: api.clone(),
            desc: String::new(),
            icon: String::new(),
            gray: String::new(),
            hidden: false,
            at: Some(*at),
        });
    }
    // Débloqués d'abord (plus récent d'abord), puis verrouillés par ordre alphabétique.
    items.sort_by_cached_key(|i| (i.at.is_none(), Reverse(i.at.unwrap_or(0)), i.name.to_lowercase()));
    AchGame { total, unlocked, synced, items }
}

fn load_game(conn: &Connection, appid: &str) -> rusqlite::Result<Option<AchGame>> {
    let row = conn
        .query_row("SELECT total, unlocked, ok FROM ach_game WHERE appid = ?1", [appid], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?, r.get::<_, bool>(2)?))
        })
        .optional()?;
    let Some((total, unlocked, synced)) = row else { return Ok(None) };
    let defs = load_defs(conn, appid)?;
    let times = load_unlocked(conn, appid)?;
    Ok(Some(build_game(total, unlocked, synced, &defs, &times)))
}

fn state(conn: &Connection) -> rusqlite::Result<AchState> {
    conn.query_row(
        "SELECT coalesce(sum(total > 0), 0), coalesce(sum(unlocked), 0), coalesce(sum(total), 0), coalesce(max(synced_at), 0) FROM ach_game",
        [],
        |r| Ok(AchState { games: r.get(0)?, unlocked: r.get(1)?, total: r.get(2)?, synced_at: r.get(3)? }),
    )
}

fn stale(full_sync: i64, games: i64, now: i64) -> bool {
    games <= 0 || full_sync <= 0 || now - full_sync > STALE_SECS
}

/// Date de la dernière synchronisation complète, 0 si elle n'a jamais abouti.
fn last_full_sync(conn: &Connection) -> i64 {
    conn.query_row("SELECT v FROM settings WHERE k = ?1", [FULL_KEY], |r| r.get::<_, String>(0))
        .optional()
        .ok()
        .flatten()
        .and_then(|v| v.trim().parse::<i64>().ok())
        .unwrap_or(0)
}

/// Note qu'une synchronisation est allée jusqu'au bout (appelée en fin de boucle seulement).
fn mark_full_sync(conn: &Connection, now: i64) -> rusqlite::Result<()> {
    conn.execute("INSERT OR REPLACE INTO settings (k, v) VALUES (?1, ?2)", params![FULL_KEY, now.to_string()]).map(|_| ())
}

// ---------------------------------------------------------------------------
// Réseau (appelé depuis spawn_blocking uniquement)
// ---------------------------------------------------------------------------

fn fetch_json(url: &str) -> Result<String, String> {
    let agent = crate::meta::agent();
    match agent.get(url).call() {
        Ok(mut r) => r.body_mut().read_to_string().map_err(|_| "Réponse de Steam illisible".to_string()),
        Err(ureq::Error::StatusCode(401 | 403)) => Err("Clé refusée par Steam".into()),
        Err(_) => Err("Steam ne répond pas (connexion Internet ?)".into()),
    }
}

fn fetch_player(key: &str, steamid: &str, appid: &str) -> Result<PlayerStats, String> {
    let url = format!(
        "https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?key={key}&steamid={steamid}&appid={appid}&format=json"
    );
    let body = fetch_json(&url)?;
    parse_player(&body).ok_or_else(|| "Réponse de Steam illisible".into())
}

fn fetch_schema(key: &str, appid: &str) -> Result<Vec<AchDef>, String> {
    let url = format!("https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key={key}&appid={appid}&format=json");
    let body = fetch_json(&url)?;
    parse_schema(&body).ok_or_else(|| "Réponse de Steam illisible".into())
}

/// Synchronise les succès de tous les jeux Steam de la bibliothèque. Tourne dans un thread
/// bloquant : une seule requête à la fois, pause entre les appels, un échec n'arrête pas la boucle.
fn sync_all(app: &tauri::AppHandle, key: &str, steamid: &str) -> Result<usize, String> {
    let (played, _) = steamapi::fetch_owned(key, steamid)?;
    let owned: Vec<u32> = played.iter().map(|p| p.appid).collect();
    let local = {
        let db = app.state::<Db>();
        let conn = db.conn();
        local_steam_ids(&conn).map_err(|e| e.to_string())?
    };
    let candidates = select_candidates(&owned, &local);
    let mut done = 0;
    for (i, appid) in candidates.iter().enumerate() {
        if i > 0 {
            std::thread::sleep(Duration::from_millis(PAUSE_MS));
        }
        let stats = match fetch_player(key, steamid, appid) {
            Ok(s) => s,
            Err(_) => continue,
        };
        if stats.error.is_some() {
            // Profil privé ou jeu sans succès : on laisse le jeu tel quel et on continue.
            continue;
        }
        let db = app.state::<Db>();
        let mut conn = db.conn();
        if store_game(&mut conn, appid, &stats, scan::now()).is_ok() {
            done += 1;
        }
    }
    // La boucle est allée jusqu'au bout : la synchronisation est complète.
    {
        let db = app.state::<Db>();
        let conn = db.conn();
        let _ = mark_full_sync(&conn, scan::now());
    }
    Ok(done)
}

fn valid_appid(appid: &str) -> bool {
    !appid.is_empty() && appid.len() <= 10 && appid.bytes().all(|b| b.is_ascii_digit())
}

// ---------------------------------------------------------------------------
// Commandes
// ---------------------------------------------------------------------------

/// Succès d'un jeu : depuis le cache local, en complétant le schéma une seule fois si besoin.
#[tauri::command]
pub(crate) async fn ach_game(db: State<'_, Db>, appid: String) -> Result<Option<AchGame>, String> {
    let appid = appid.trim().to_string();
    if !valid_appid(&appid) {
        return Err("appid invalide".into());
    }
    let (game, has_schema, key) = {
        let conn = db.conn();
        let Some(game) = load_game(&conn, &appid).map_err(|e| e.to_string())? else { return Ok(None) };
        let has_schema = schema_count(&conn, &appid).map_err(|e| e.to_string())? > 0;
        (game, has_schema, steamapi::get_key(&conn))
    };
    if game.total > 0
        && !has_schema
        && let Some(key) = key
    {
        let id = appid.clone();
        let fetched = tauri::async_runtime::spawn_blocking(move || fetch_schema(&key, &id)).await.map_err(|e| e.to_string())?;
        if let Ok(defs) = fetched
            && !defs.is_empty()
        {
            {
                let mut conn = db.conn();
                store_defs(&mut conn, &appid, &defs).map_err(|e| e.to_string())?;
            }
            let conn = db.conn();
            return load_game(&conn, &appid).map_err(|e| e.to_string());
        }
    }
    Ok(Some(game))
}

/// Agrégats du cache, sans réseau.
#[tauri::command(async)]
pub(crate) fn ach_state(db: State<Db>) -> Result<AchState, String> {
    let conn = db.conn();
    state(&conn).map_err(|e| e.to_string())
}

/// Synchronise les succès des jeux Steam de la bibliothèque ; renvoie le nombre de jeux traités.
#[tauri::command]
pub(crate) async fn ach_sync(app: tauri::AppHandle, db: State<'_, Db>) -> Result<usize, String> {
    let (key, steamid) = {
        let conn = db.conn();
        (steamapi::get_key(&conn), steamapi::steam_id())
    };
    // Sans clé ou sans compte Steam, il n'y a rien à faire : ce n'est pas une erreur.
    let (Some(key), Some(steamid)) = (key, steamid) else { return Ok(0) };
    let task = tauri::async_runtime::spawn_blocking(move || sync_all(&app, &key, &steamid));
    task.await.map_err(|e| e.to_string())?
}

/// Vrai si la synchronisation n'a jamais abouti ou date de plus de six heures.
#[tauri::command(async)]
pub(crate) fn ach_stale(db: State<Db>) -> Result<bool, String> {
    let conn = db.conn();
    let s = state(&conn).map_err(|e| e.to_string())?;
    let full = last_full_sync(&conn);
    Ok(stale(full, s.games, scan::now()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(crate::db::SCHEMA).unwrap();
        conn
    }

    fn unlocked_rows(conn: &Connection, appid: &str) -> Vec<(String, i64)> {
        let mut stmt = conn.prepare("SELECT api, at FROM ach_unlocked WHERE appid = ?1 ORDER BY api").unwrap();
        let rows = stmt.query_map([appid], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        rows.collect::<rusqlite::Result<_>>().unwrap()
    }

    fn def(api: &str, name: &str) -> AchDef {
        AchDef { api: api.into(), name: name.into(), ..Default::default() }
    }

    #[test]
    fn succes_joueur_analyses() {
        let json = r#"{"playerstats":{"success":true,"achievements":[
            {"apiname":"ACH_A","achieved":1,"unlocktime":1697088750},
            {"apiname":"ACH_B","achieved":0,"unlocktime":0},
            {"apiname":"ACH_C","achieved":1},
            {"apiname":"","achieved":1,"unlocktime":5}]}}"#;
        let s = parse_player(json).unwrap();
        assert_eq!(s.error, None);
        assert_eq!(
            s.achievements,
            vec![
                AchUnlock { api: "ACH_A".into(), achieved: true, at: 1697088750 },
                AchUnlock { api: "ACH_B".into(), achieved: false, at: 0 },
                AchUnlock { api: "ACH_C".into(), achieved: true, at: 0 },
            ]
        );
    }

    #[test]
    fn succes_joueur_erreurs_et_json_vide() {
        let s = parse_player(r#"{"playerstats":{"error":"Profil privé"}}"#).unwrap();
        assert_eq!(s.error.as_deref(), Some("Profil privé"));
        assert!(s.achievements.is_empty());
        assert_eq!(parse_player(r#"{"playerstats":{}}"#).unwrap(), PlayerStats::default());
        assert!(parse_player("{}").is_none());
        assert!(parse_player(r#"{"playerstats":null}"#).is_none());
        assert!(parse_player(r#"{"playerstats":{"achievements":"x"}}"#).unwrap().achievements.is_empty());
        assert!(parse_player("pas du json").is_none());
    }

    #[test]
    fn schema_des_succes_analyse() {
        let json = r#"{"game":{"availableGameStats":{"achievements":[
            {"name":"A","defaultvalue":0,"displayName":"Premier pas","description":"Finir le tutoriel","hidden":0,
             "icon":"https://cdn.akamai.steamstatic.com/a.jpg","icongray":"https://cdn.akamai.steamstatic.com/ag.jpg"},
            {"name":"B","displayName":"Secret","hidden":1,
             "icon":"https://cdn.akamai.steamstatic.com/b.jpg","icongray":"https://cdn.akamai.steamstatic.com/bg.jpg"},
            {"name":"C","displayName":"Sans icones","icon":"http://insecure.example/c.jpg","icongray":""},
            {"name":"","displayName":"Sans api"}]}}}"#;
        let d = parse_schema(json).unwrap();
        assert_eq!(d.len(), 3);
        assert_eq!(
            d[0],
            AchDef {
                api: "A".into(),
                name: "Premier pas".into(),
                descr: "Finir le tutoriel".into(),
                icon: "https://cdn.akamai.steamstatic.com/a.jpg".into(),
                gray: "https://cdn.akamai.steamstatic.com/ag.jpg".into(),
                hidden: false,
            }
        );
        assert_eq!((d[1].api.as_str(), d[1].hidden), ("B", true));
        assert_eq!(d[1].descr, "", "une description absente reste vide");
        assert_eq!((d[2].icon.as_str(), d[2].gray.as_str()), ("", ""), "seules les icônes https sont retenues");
        assert!(parse_schema(r#"{"game":{}}"#).unwrap().is_empty());
        assert!(parse_schema(r#"{"game":{"availableGameStats":{}}}"#).unwrap().is_empty());
        assert!(parse_schema("{}").is_none());
        assert!(parse_schema("pas du json").is_none());
    }

    #[test]
    fn stockage_remplace_les_succes_debloques() {
        let mut c = base();
        let first = parse_player(
            r#"{"playerstats":{"achievements":[
                {"apiname":"A","achieved":1,"unlocktime":100},
                {"apiname":"B","achieved":1,"unlocktime":200},
                {"apiname":"C","achieved":0,"unlocktime":0}]}}"#,
        )
        .unwrap();
        store_game(&mut c, "440", &first, 1000).unwrap();
        let row: (i64, i64, i64, i64) = c
            .query_row("SELECT total, unlocked, synced_at, ok FROM ach_game WHERE appid = '440'", [], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))
            })
            .unwrap();
        assert_eq!(row, (3, 2, 1000, 1));
        assert_eq!(unlocked_rows(&c, "440"), vec![("A".to_string(), 100), ("B".to_string(), 200)]);

        // Deuxième synchronisation : B n'est plus débloqué et C l'est sans horodatage Steam.
        let second = parse_player(
            r#"{"playerstats":{"achievements":[
                {"apiname":"A","achieved":1,"unlocktime":100},
                {"apiname":"B","achieved":0,"unlocktime":0},
                {"apiname":"C","achieved":1,"unlocktime":0}]}}"#,
        )
        .unwrap();
        store_game(&mut c, "440", &second, 2000).unwrap();
        let row: (i64, i64, i64) = c
            .query_row("SELECT total, unlocked, synced_at FROM ach_game WHERE appid = '440'", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .unwrap();
        assert_eq!(row, (3, 2, 2000));
        assert_eq!(
            unlocked_rows(&c, "440"),
            vec![("A".to_string(), 100), ("C".to_string(), 2000)],
            "les lignes du jeu sont remplacées, pas fusionnées"
        );
        // Un autre jeu n'est jamais touché.
        assert!(unlocked_rows(&c, "620").is_empty());
    }

    #[test]
    fn items_debloques_dabord_puis_verrouilles() {
        let mut c = base();
        store_defs(&mut c, "440", &[def("A", "Zêta"), def("B", "Alpha"), def("C", "Beta")]).unwrap();
        let stats = parse_player(
            r#"{"playerstats":{"achievements":[
                {"apiname":"A","achieved":0,"unlocktime":0},
                {"apiname":"B","achieved":0,"unlocktime":0},
                {"apiname":"C","achieved":1,"unlocktime":100},
                {"apiname":"D","achieved":1,"unlocktime":300}]}}"#,
        )
        .unwrap();
        store_game(&mut c, "440", &stats, 1000).unwrap();
        let g = load_game(&c, "440").unwrap().unwrap();
        assert_eq!((g.total, g.unlocked, g.synced), (4, 2, true));
        let order: Vec<(&str, Option<i64>)> = g.items.iter().map(|i| (i.name.as_str(), i.at)).collect();
        assert_eq!(
            order,
            vec![("D", Some(300)), ("Beta", Some(100)), ("Alpha", None), ("Zêta", None)],
            "débloqués récents d'abord, verrouillés par nom, succès absent du schéma conservé"
        );
        let d = g.items.iter().find(|i| i.api == "D").unwrap();
        assert_eq!(d.name, "D", "sans fiche, l'identifiant interne sert de nom");
    }

    #[test]
    fn agregats_et_peremption_du_cache() {
        let c = base();
        assert_eq!(state(&c).unwrap(), AchState::default());
        c.execute(
            "INSERT INTO ach_game (appid, total, unlocked, synced_at, ok) VALUES ('1', 10, 4, 100, 1), ('2', 0, 0, 50, 1), ('3', 5, 5, 300, 1)",
            [],
        )
        .unwrap();
        let s = state(&c).unwrap();
        assert_eq!(s, AchState { games: 2, unlocked: 9, total: 15, synced_at: 300 });
        assert!(stale(0, 0, 1000), "aucune synchronisation complète");
        assert!(stale(300, 0, 300), "aucun jeu synchronisé");
        assert!(stale(300, 2, 300 + STALE_SECS + 1), "plus vieux que six heures");
        assert!(!stale(300, 2, 300 + STALE_SECS), "six heures tout juste : encore frais");
    }

    #[test]
    fn marqueur_de_synchronisation_complete() {
        let c = base();
        assert_eq!(last_full_sync(&c), 0, "jamais synchronisé");
        mark_full_sync(&c, 1234).unwrap();
        assert_eq!(last_full_sync(&c), 1234);
        mark_full_sync(&c, 5678).unwrap();
        assert_eq!(last_full_sync(&c), 5678, "le marqueur est remplacé, pas dupliqué");
        assert!(!stale(5678, 2, 5678), "vient d'aboutir");
        assert!(stale(5678, 2, 5678 + STALE_SECS + 1), "périmé après six heures");
    }

    #[test]
    fn candidats_intersection_avec_la_bibliotheque() {
        let owned = [10u32, 20, 30];
        let local = ["20".to_string(), "10".to_string(), "999".to_string(), "20".to_string(), "abc".to_string(), String::new()];
        assert_eq!(select_candidates(&owned, &local), vec!["10".to_string(), "20".to_string()]);
        assert!(select_candidates(&[], &local).is_empty());
        assert!(select_candidates(&owned, &[]).is_empty());
    }

    #[test]
    fn appids_numeriques_seulement() {
        assert!(valid_appid("440"));
        assert!(valid_appid("0"));
        assert!(!valid_appid(""));
        assert!(!valid_appid("steam:440"));
        assert!(!valid_appid(" 440"));
        assert!(!valid_appid("12345678901"));
    }

    #[test]
    fn identifiants_steam_locaux() {
        let c = base();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'TF2', 'tf2'), (2, 'Fortnite', 'fortnite'), (3, 'Autre', 'autre')", [])
            .unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions) VALUES
                (1, 'Steam', '440', 0, 0, 0), (2, 'Epic', 'abc', 0, 0, 0), (3, 'Steam', '620', 0, 0, 0), (1, 'Steam', 'led', 0, 0, 0)",
            [],
        )
        .unwrap();
        let mut ids = local_steam_ids(&c).unwrap();
        ids.sort();
        assert_eq!(ids, vec!["440".to_string(), "620".to_string()], "seuls les identifiants Steam numériques sont retenus");
    }
}
