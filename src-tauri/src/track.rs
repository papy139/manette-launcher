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
         WHERE s.store NOT IN ('Steam', 'Steam Shortcuts') AND s.installed = 1
         AND NOT EXISTS (SELECT 1 FROM game_sources t WHERE t.game_id = s.game_id AND t.store = 'Steam')",
    ) else { return vec![] };
    let rows = stmt.query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, String>(2)?, r.get::<_, String>(3)?)));
    rows.into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter_map(|(game, store, id, dir)| {
            let exe_dir = Path::new(&id).parent().filter(|_| id.to_lowercase().ends_with(".exe")).map(|p| p.display().to_string()).unwrap_or_default();
            let needle = match store.as_str() {
                "Microsoft Store" => format!("\\windowsapps\\{}_", id.split('_').next()?.to_lowercase()),
                "Xbox" if !dir.to_lowercase().contains("\\xboxgames\\") => format!("\\windowsapps\\{}_", id.split('_').next()?.to_lowercase()),
                "Epic" if dir.is_empty() => dirs.get(&id)?.clone(),
                _ => [&dir, &exe_dir].into_iter().find_map(|d| folder(d))?,
            };
            Some(Target { game, store, needle })
        })
        .collect()
}

pub fn folder(dir: &str) -> Option<String> {
    let d = dir.trim().trim_end_matches(['\\', '/']).replace('/', "\\").to_lowercase();
    let parts: Vec<&str> = d.split('\\').filter(|p| !p.is_empty()).collect();
    const BROAD: [&str; 15] = ["program files", "program files (x86)", "programdata", "windows", "users", "windowsapps", "games", "jeux", "steamapps", "desktop", "bureau", "downloads", "téléchargements", "documents", "onedrive"];
    let last = *parts.last()?;
    (parts.len() >= 2 && parts[0].ends_with(':') && !BROAD.contains(&last) && !(parts.len() == 3 && parts[1] == "users")).then(|| format!("{d}\\"))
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
    fn folders_too_broad_are_refused() {
        assert_eq!(folder(r"D:\Jeux Crack\Moon Sweepers\"), Some(r"d:\jeux crack\moon sweepers\".into()));
        assert_eq!(folder("C:/Riot Games/VALORANT/live"), Some(r"c:\riot games\valorant\live\".into()));
        for bad in [r"C:\Users\Bob\Desktop", r"C:\Users\Bob\Downloads", r"C:\",r"C:\Program Files", r"D:\Games", r"C:\Users\Bob", r"\\server\share", ""] {
            assert_eq!(folder(bad), None, "{bad}");
        }
    }

    #[test]
    fn targets_cover_every_store_with_a_folder() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(
            r"CREATE TABLE game_sources (game_id INTEGER, store TEXT, store_id TEXT, installed INTEGER, dir TEXT);
              INSERT INTO game_sources VALUES
                (1, 'Ubisoft Connect', '{U}', 1, 'D:\Ubisoft\Far Cry 6'),
                (2, 'Manuel', 'D:\Jeux\Moon\Moon.exe', 1, NULL),
                (3, 'Dossier', 'D:\Jeux\Potato\bin\Potato.exe', 1, 'D:\Jeux\Potato'),
                (4, 'Steam', '10', 1, NULL),
                (5, 'GOG', 'C:\Program Files\x.exe', 1, 'C:\Program Files'),
                (9, 'GOG', 'D:\GOG\Hades\Hades.exe', 1, 'C:\Program Files'),
                (6, 'EA app', '{E}', 0, 'D:\EA\FIFA'),
                (7, 'Riot', 'x', 1, 'C:\Riot Games\VALORANT\live'),
                (7, 'Steam', '20', 1, NULL),
                (8, 'Microsoft Store', 'Microsoft.Foo_8we', 1, NULL);",
        )
        .unwrap();
        let mut t: Vec<(i64, String)> = targets(&c, Path::new("nothing")).into_iter().map(|t| (t.game, t.needle)).collect();
        t.sort();
        assert_eq!(
            t,
            [
                (1, r"d:\ubisoft\far cry 6\".to_string()),
                (2, r"d:\jeux\moon\".to_string()),
                (3, r"d:\jeux\potato\".to_string()),
                (8, r"\windowsapps\microsoft.foo_".to_string()),
                (9, r"d:\gog\hades\".to_string()),
            ]
        );
    }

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
