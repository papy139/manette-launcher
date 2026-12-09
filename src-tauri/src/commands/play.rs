use crate::*;

#[tauri::command(async)]
pub(crate) fn running_games(db: State<Db>) -> Vec<i64> {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let mut ids = track::RUNNING.lock().map(|r| r.clone()).unwrap_or_default();
    let steam = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .and_then(|k| k.get_value::<u32, _>("RunningAppID"))
        .unwrap_or(0);
    if steam != 0 {
        let conn = db.conn();
        ids.extend(conn.query_row("SELECT game_id FROM game_sources WHERE store = 'Steam' AND store_id = ?1", [steam.to_string()], |r| {
            r.get::<_, i64>(0)
        }));
    }
    ids
}

#[tauri::command(async)]
pub(crate) fn game_action(app: tauri::AppHandle, db: State<Db>, game_id: i64, store: String, install: bool) -> Result<(), String> {
    let id = {
        let conn = db.conn();
        db::game_sources(&conn, game_id)
            .map_err(|e| e.to_string())?
            .into_iter()
            .find(|s| s.0 == store)
            .map(|s| s.1)
            .ok_or("plateforme inconnue pour ce jeu")?
    };
    let epic = (store == "Epic").then(|| scan::epic_catalog().into_iter().find(|e| e.app == id)).flatten();
    let uri = match epic {
        Some(e) => launch::epic_uri(&e.namespace, &e.catalog, &e.app, install)?,
        None => match launch::action(&store, &id, install)? {
            launch::Action::Uri(uri) => uri,
            launch::Action::Xbox(id) => {
                return std::process::Command::new(crate::system_exe("explorer.exe"))
                    .arg(format!("shell:AppsFolder\\{id}"))
                    .spawn()
                    .map(|_| ())
                    .map_err(|e| e.to_string());
            }
            launch::Action::Exe(exe, args) => {
                let mut cmd = std::process::Command::new(&exe);
                cmd.args(args);
                if let Some(dir) = exe.parent() {
                    cmd.current_dir(dir);
                }
                return match cmd.spawn() {
                    Err(e) if e.raw_os_error() == Some(740) => {
                        app.opener().open_path(exe.display().to_string(), None::<&str>).map_err(|e| e.to_string())
                    }
                    r => r.map(|_| ()).map_err(|e| e.to_string()),
                };
            }
        },
    };
    if install && store == "Epic" && !epic_running() {
        open_epic_when_ready(app, uri, None);
        return Ok(());
    }
    open_uri(&app, &uri)
}

fn steam_exe() -> Option<std::path::PathBuf> {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
    use winreg::{
        RegKey,
        enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE},
    };
    let mut found: Vec<std::path::PathBuf> = vec![];
    if let Ok(mut sys) = System::new() {
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet));
        found.extend(
            sys.processes()
                .values()
                .filter(|p| p.name().eq_ignore_ascii_case("steam.exe"))
                .filter_map(|p| p.exe()?.parent().map(|d| d.to_path_buf())),
        );
    }
    let reg = |root, key: &str, val: &str| {
        RegKey::predef(root).open_subkey(key).and_then(|k| k.get_value::<String, _>(val)).ok().map(std::path::PathBuf::from)
    };
    found.extend(reg(HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"));
    found.extend(reg(HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"));
    found.extend(reg(HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"));
    found.extend(std::env::var_os("ProgramFiles(x86)").map(|p| std::path::PathBuf::from(p).join("Steam")));
    found.into_iter().map(|d| d.join("steam.exe")).find(|p| p.is_file())
}

fn open_uri(app: &tauri::AppHandle, uri: &str) -> Result<(), String> {
    if uri.starts_with("steam:")
        && let Some(exe) = steam_exe()
    {
        return std::process::Command::new(exe).args(["--", uri]).spawn().map(|_| ()).map_err(|e| e.to_string());
    }
    app.opener().open_url(uri, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn perf_usage(ms: u64) -> Result<(f32, u64), String> {
    use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System};
    let mut sys = System::new().map_err(|e| e.to_string())?;
    let kind = ProcessRefreshKind::nothing().with_cpu().with_memory();
    let me = Pid::from_u32(std::process::id());
    let mut sample = || {
        sys.refresh_processes_specifics(ProcessesToUpdate::All, true, kind);
        let ours = |p: &sysinfo::Process| {
            std::iter::successors(Some(p), |p| p.parent().and_then(|q| sys.process(q))).take(8).any(|p| p.pid() == me)
        };
        sys.processes().values().filter(|p| ours(p)).map(|p| (p.pid(), p.accumulated_cpu_time(), p.virtual_memory())).collect::<Vec<_>>()
    };
    let before = sample();
    let ms = ms.clamp(1000, 15_000);
    std::thread::sleep(std::time::Duration::from_millis(ms));
    let after = sample();
    let used: u64 = after.iter().map(|(pid, t, _)| t - before.iter().find(|b| b.0 == *pid).map_or(0, |b| b.1.min(*t))).sum();
    let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as f32;
    Ok((used as f32 / ms as f32 / cores * 100.0, after.iter().map(|a| a.2).sum()))
}

pub(crate) fn epic_running() -> bool {
    use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System};
    let Ok(mut sys) = System::new() else { return false };
    sys.refresh_processes_specifics(ProcessesToUpdate::All, true, ProcessRefreshKind::nothing());
    sys.processes().values().any(|p| p.name().eq_ignore_ascii_case("EpicGamesLauncher.exe"))
}

pub(crate) fn epic_log_head() -> Option<(String, usize)> {
    let path = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join(r"EpicGamesLauncher\Saved\Logs\EpicGamesLauncher.log");
    if std::fs::metadata(&path).ok()?.len() > 64 << 20 {
        return None;
    }
    let text = String::from_utf8_lossy(&std::fs::read(path).ok()?).into_owned();
    Some((text.lines().next().unwrap_or_default().to_string(), text.matches("entitled apps").count()))
}

static EPIC_WAIT: std::sync::Mutex<Vec<(String, Option<String>)>> = std::sync::Mutex::new(Vec::new());

pub(crate) fn open_epic_when_ready(app: tauri::AppHandle, uri: String, web: Option<String>) {
    use std::time::{Duration, Instant};
    if scan::epic_data_dir().is_some_and(|d| d.join(r"import-scan\v1-items").is_dir() || d.join(r"cache\prod").is_dir()) {
        let _ = app.opener().open_url(&uri, None::<&str>);
        return;
    }
    {
        let mut wait = EPIC_WAIT.lock().unwrap_or_else(|e| e.into_inner());
        let first = wait.is_empty();
        wait.push((uri, web));
        if !first {
            return;
        }
    }
    std::thread::spawn(move || {
        let before = epic_log_head().map(|h| h.0);
        let _ = app.opener().open_url("com.epicgames.launcher://store", None::<&str>);
        let start = Instant::now();
        let (mut seen, mut changed, mut ready) = (0, start, false);
        while start.elapsed() < Duration::from_secs(60) {
            std::thread::sleep(Duration::from_secs(1));
            let Some((head, count)) = epic_log_head() else { continue };
            if Some(&head) == before.as_ref() || count == 0 {
                continue;
            }
            if count != seen {
                (seen, changed) = (count, Instant::now());
            } else if changed.elapsed() >= Duration::from_secs(5) && start.elapsed() >= Duration::from_secs(10) {
                ready = true;
                break;
            }
        }
        let waiting = std::mem::take(&mut *EPIC_WAIT.lock().unwrap_or_else(|e| e.into_inner()));
        for (uri, web) in waiting {
            let _ = open_uri(&app, &if ready { uri } else { web.unwrap_or(uri) });
        }
    });
}

#[tauri::command(async)]
pub(crate) fn open_store(app: tauri::AppHandle, db: State<Db>, game_id: i64, store: Option<String>) -> Result<bool, String> {
    let (sources, name, art) = {
        let conn = db.conn();
        let sources: Vec<_> = db::game_sources(&conn, game_id)
            .map_err(|e| e.to_string())?
            .into_iter()
            .filter(|s| store.as_ref().is_none_or(|w| &s.0 == w))
            .collect();
        if sources.is_empty() {
            return Err("magasin inconnu pour ce jeu".into());
        }
        let (name, art): (String, Option<String>) = conn
            .query_row("SELECT name, art_appid FROM games WHERE id = ?1", [game_id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|e| e.to_string())?;
        (sources, name, art)
    };
    let gog = sources.iter().find(|s| s.0 == "GOG").and_then(|s| stores::gog_product(&s.1));
    open_first(app, launch::store_targets(&sources, &name, art.as_deref(), gog.as_deref()))
}

pub(crate) fn open_first(app: tauri::AppHandle, targets: Vec<String>) -> Result<bool, String> {
    let web = targets.iter().find(|u| u.starts_with("https://")).cloned();
    let uri = targets.into_iter().find(|u| stores::scheme_ok(u)).ok_or("aucune page")?;
    if uri.starts_with("com.epicgames.launcher:") && !epic_running() {
        open_epic_when_ready(app, uri, web);
        return Ok(true);
    }
    open_uri(&app, &uri).map(|_| false)
}

#[tauri::command]
pub(crate) async fn free_games() -> Result<Vec<meta::FreeGame>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut all = meta::epic_free().unwrap_or_default();
        all.extend(meta::steam_free().unwrap_or_default());
        let owned = scan::epic_owned();
        for g in &mut all {
            if g.store == "Epic" {
                g.owned = !g.items.is_empty() && g.items.iter().all(|i| owned.iter().any(|o| &o.0 == i));
                if let Some(b) = owned.iter().find(|o| g.dlc && o.3 && o.1 == g.ns) {
                    (g.base_owned, g.base) = (true, Some(b.2.clone()));
                }
                if !g.dlc {
                    g.appid = meta::search_appid(&g.title).flatten();
                }
            } else if g.dlc
                && let Some((id, name)) = meta::steam_base(&g.slug)
            {
                (g.base_id, g.base) = (Some(id), Some(name));
            }
        }
        all
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn open_free(app: tauri::AppHandle, store: String, id: String) -> Result<bool, String> {
    open_first(app, launch::free_page(&store, &id)?)
}

#[tauri::command(async)]
pub(crate) fn power(action: String) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let mut cmd = match action.as_str() {
        "off" => {
            let mut c = std::process::Command::new(crate::system_exe("shutdown.exe"));
            c.args(["/s", "/t", "0"]);
            c
        }
        "restart" => {
            let mut c = std::process::Command::new(crate::system_exe("shutdown.exe"));
            c.args(["/r", "/t", "0"]);
            c
        }
        "sleep" => {
            let mut c = std::process::Command::new(crate::system_exe(r"WindowsPowerShell\v1.0\powershell.exe"));
            c.args(["-NoProfile", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"]);
            c
        }
        _ => return Err("action inconnue".into()),
    };
    cmd.creation_flags(0x0800_0000).spawn().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn copy_text(text: String) -> Result<(), String> {
    use std::io::Write;
    use std::os::windows::process::CommandExt;
    let mut child = std::process::Command::new(crate::system_exe("clip.exe"))
        .creation_flags(0x08000000)
        .stdin(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    child
        .stdin
        .take()
        .ok_or("clip")?
        .write_all(&[0xFF, 0xFE].into_iter().chain(text.encode_utf16().flat_map(u16::to_le_bytes)).collect::<Vec<u8>>())
        .map_err(|e| e.to_string())?;
    child.wait().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn set_autostart(on: bool) -> Result<(), String> {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let (run, _) =
        RegKey::predef(HKEY_CURRENT_USER).create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run").map_err(|e| e.to_string())?;
    if on {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        run.set_value("Manette Launcher", &format!("\"{}\"", exe.display())).map_err(|e| e.to_string())
    } else {
        match run.delete_value("Manette Launcher") {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn perf_usage_measures_own_process() {
        let stop = std::sync::Arc::new(std::sync::atomic::AtomicBool::new(false));
        let s = stop.clone();
        let busy = std::thread::spawn(move || {
            let mut x = 0u64;
            while !s.load(std::sync::atomic::Ordering::Relaxed) {
                x = x.wrapping_add(1);
            }
            x
        });
        let (cpu, ram) = super::perf_usage(1000).unwrap();
        stop.store(true, std::sync::atomic::Ordering::Relaxed);
        busy.join().unwrap();
        assert!(cpu >= 0.0 && cpu.is_finite() && ram > 0, "{cpu} {ram}");
    }
}
