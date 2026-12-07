use crate::*;

#[tauri::command]
pub(crate) async fn check_update(app: tauri::AppHandle) -> Result<Option<serde_json::Value>, String> {
    use tauri_plugin_updater::UpdaterExt;
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| serde_json::json!({ "version": u.version, "notes": u.body })))
}

pub(crate) fn release_url(version: &str) -> Option<String> {
    let ok = !version.is_empty() && version.len() <= 20 && version.bytes().all(|b| b.is_ascii_digit() || b == b'.');
    ok.then(|| format!("https://github.com/papy139/manette-launcher/releases/tag/v{version}"))
}

#[tauri::command(async)]
pub(crate) fn open_release(app: tauri::AppHandle, version: String) -> Result<(), String> {
    let url = release_url(&version).ok_or("version refusée")?;
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn install_update(app: tauri::AppHandle) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;
    let Some(update) = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())? else {
        return Ok(());
    };
    let (h, mut got, mut last) = (app.clone(), 0u64, 0u64);
    update
        .download_and_install(
            move |n, total| {
                got += n as u64;
                let pct = total.filter(|&t| t > 0).map_or(0, |t| got * 100 / t);
                if pct != last {
                    last = pct;
                    let _ = h.emit("update-progress", pct);
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;
    app.restart()
}
