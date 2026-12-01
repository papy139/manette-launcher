use rusqlite::{params, Connection};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::{Emitter, Manager};

const TICK: u64 = 20;

#[derive(Debug, Clone, PartialEq)]
pub struct Target {
    pub game: i64,
    pub store: String,
    pub needle: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct Manifest {
    app_name: String,
    #[serde(default)]
    install_location: String,
}

fn epic_dirs(manifests: &Path) -> HashMap<String, String> {
    std::fs::read_dir(manifests)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|e| e.path().extension().is_some_and(|x| x == "item"))
        .filter_map(|e| serde_json::from_str::<Manifest>(&std::fs::read_to_string(e.path()).ok()?).ok())
        .filter(|m| !m.install_location.trim().is_empty())
        .map(|m| (m.app_name, format!("{}\\", m.install_location.trim_end_matches(['\\', '/']).to_lowercase())))
        .collect()
}

pub fn targets(conn: &Connection, manifests: &Path) -> Vec<Target> {
    let dirs = epic_dirs(manifests);
    let Ok(mut stmt) = conn.prepare(
        "SELECT s.game_id, s.store, s.store_id, coalesce(s.dir, '') FROM game_sources s
         WHERE s.store IN ('Epic', 'Microsoft Store', 'Xbox') AND s.installed = 1
         AND NOT EXISTS (SELECT 1 FROM game_sources t WHERE t.game_id = s.game_id AND t.store = 'Steam')",
    ) else { return vec![] };
    let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)));
    rows.into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter_map(|(game, store, id, dir)| {
            let needle = match store.as_str() {
                "Epic" => dirs.get(&id)?.clone(),
                "Xbox" if dir.to_lowercase().contains("\\xboxgames\\") => format!("{}\\", dir.trim_end_matches('\\').to_lowercase()),
                _ => format!("\\windowsapps\\{}_", id.split('_').next()?.to_lowercase()),
            };
            Some(Target { game, store, needle })
        })
        .collect()
}

pub fn running(targets: &[Target], exes: &[String]) -> HashSet<(i64, String)> {
    targets
        .iter()
        .filter(|t| exes.iter().any(|e| if t.needle.ends_with('\\') && !t.needle.starts_with('\\') { e.starts_with(&t.needle) } else { e.contains(&t.needle) }))
        .map(|t| (t.game, t.store.clone()))
        .collect()
}

pub fn start(app: tauri::AppHandle, manifests: PathBuf) {
    std::thread::spawn(move || {
        let Ok(mut sys) = System::new() else { return };
        let mut list: Vec<Target> = vec![];
        let mut refreshed: Option<Instant> = None;
        let mut active: HashSet<(i64, String)> = HashSet::new();
        loop {
            let db = app.state::<crate::Db>();
            if refreshed.is_none_or(|t| t.elapsed() > Duration::from_secs(600)) {
                if let Ok(conn) = db.0.lock() { list = targets(&conn, &manifests); }
                refreshed = Some(Instant::now());
            }
            if !list.is_empty() {
                sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet));
                let exes: Vec<String> = sys.processes().values().filter_map(|p| p.exe()).map(|e| e.to_string_lossy().to_lowercase()).collect();
                let now_running = running(&list, &exes);
                if !now_running.is_empty() {
                    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
                    if let Ok(conn) = db.0.lock() {
                        for (game, store) in &now_running {
                            let _ = conn.execute(
                                "UPDATE game_sources SET playtime = playtime + ?1, last_played = ?2, sessions = sessions + ?3 WHERE game_id = ?4 AND store = ?5",
                                params![TICK as i64, now, !active.contains(&(*game, store.clone())) as i64, game, store],
                            );
                        }
                    }
                }
                if now_running != active {
                    let _ = app.emit("games-changed", ());
                }
                active = now_running;
            }
            std::thread::sleep(Duration::from_secs(TICK));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn running_games_are_matched_by_folder() {
        let t = vec![
            Target { game: 1, store: "Epic".into(), needle: "d:\\jeux epic games\\fortnite\\".into() },
            Target { game: 2, store: "Microsoft Store".into(), needle: "\\windowsapps\\microsoft.4297127d64ec6_".into() },
        ];
        let exes = vec![
            "d:\\jeux epic games\\fortnite\\fortnitegame\\binaries\\win64\\fortniteclient.exe".to_string(),
            "c:\\program files\\windowsapps\\microsoft.4297127d64ec6_1.0_x64__8wekyb3d8bbwe\\minecraft.exe".to_string(),
            "d:\\jeux epic games\\fortnite2\\x.exe".to_string(),
        ];
        assert_eq!(running(&t, &exes), HashSet::from([(1, "Epic".to_string()), (2, "Microsoft Store".to_string())]));
        assert!(running(&t, &["d:\\jeux epic games\\fortnite2\\x.exe".to_string()]).is_empty());
    }
}
