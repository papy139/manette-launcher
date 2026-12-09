use crate::*;

pub(crate) fn steam_language() -> String {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .and_then(|k| k.get_value::<String, _>("Language"))
        .ok()
        .filter(|l| !l.is_empty())
        .unwrap_or_else(|| "english".into())
}

#[tauri::command]
pub(crate) async fn get_meta(
    db: State<'_, Db>,
    app_id: String,
    cached_only: Option<bool>,
    lang: Option<String>,
) -> Result<Option<meta::SteamMeta>, String> {
    let english = lang.as_deref() == Some("en");
    let (key, other) = (format!("{app_id}:en:3"), format!("{app_id}:3"));
    let (key, other) = if english { (key, other) } else { (other, key) };
    if !launch::valid_steam(&app_id) {
        return Err("appid invalide".into());
    }
    let now = scan::now();
    {
        let conn = db.conn();
        if let Some(m) = meta::cache_get(&conn, &key, now).or_else(|| meta::cache_get(&conn, &other, now)) {
            return Ok(Some(m));
        }
    }
    if cached_only == Some(true) {
        return Ok(None);
    }
    let id = app_id.clone();
    let fetched = tauri::async_runtime::spawn_blocking(move || meta::fetch(&id, if english { "english" } else { "french" }))
        .await
        .map_err(|e| e.to_string())??;
    if let Some(m) = &fetched {
        let conn = db.conn();
        meta::cache_put(&conn, &key, m, now);
    }
    Ok(fetched)
}

pub(crate) async fn steam_owned_sync(db: &State<'_, Db>, key: String) -> Result<usize, String> {
    let steamid = steamapi::steam_id().ok_or("Compte Steam introuvable sur ce PC")?;
    let (played, names) =
        tauri::async_runtime::spawn_blocking(move || steamapi::fetch_owned(&key, &steamid)).await.map_err(|e| e.to_string())??;
    let mut conn = db.conn();
    scan::sync_played(&mut conn, &played, &names).map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn steam_key_set(db: State<'_, Db>, key: String) -> Result<usize, String> {
    let key = key.trim().to_string();
    if !steamapi::valid_key(&key) {
        return Err("Une clé Steam fait 32 caractères (chiffres et lettres A à F)".into());
    }
    let since = scan::now();
    let added = steam_owned_sync(&db, key.clone()).await?;
    let conn = db.conn();
    conn.execute("UPDATE games SET added_at = NULL WHERE added_at >= ?1", [since]).map_err(|e| e.to_string())?;
    steamapi::set_key(&conn, &key).map_err(|e| e.to_string())?;
    Ok(added)
}

#[tauri::command(async)]
pub(crate) fn steam_key_clear(db: State<Db>) -> Result<(), String> {
    let conn = db.conn();
    steamapi::clear_key(&conn).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) fn steam_key_status(db: State<Db>) -> Result<bool, String> {
    let conn = db.conn();
    Ok(steamapi::get_key(&conn).is_some())
}

#[tauri::command]
pub(crate) async fn steam_sync(db: State<'_, Db>) -> Result<Option<usize>, String> {
    let key = { steamapi::get_key(&db.conn()) };
    match key {
        Some(k) => steam_owned_sync(&db, k).await.map(Some),
        None => Ok(None),
    }
}

#[tauri::command]
pub(crate) async fn steam_assets(
    appids: Vec<String>,
) -> Result<std::collections::HashMap<String, std::collections::HashMap<String, String>>, String> {
    if appids.len() > 100 || appids.iter().any(|a| !launch::valid_steam(a)) {
        return Err("appids invalides".into());
    }
    tauri::async_runtime::spawn_blocking(move || meta::fetch_assets(&appids)).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub(crate) async fn steam_info_batch(db: State<'_, Db>) -> Result<usize, String> {
    let todo = { db::steam_info_todo(&db.conn(), 100).map_err(|e| e.to_string())? };
    if todo.is_empty() {
        return Ok(0);
    }
    let ids = todo.clone();
    let info = tauri::async_runtime::spawn_blocking(move || meta::fetch_info(&ids))
        .await
        .map_err(|e| e.to_string())?
        .ok_or("magasin Steam injoignable")?;
    let mut conn = db.conn();
    db::set_steam_info(&mut conn, &todo, &info).map_err(|e| e.to_string())?;
    Ok(todo.len())
}

#[tauri::command]
pub(crate) async fn translate(db: State<'_, Db>, text: String, to: String) -> Result<String, String> {
    if to != "fr" && to != "en" {
        return Err("langue invalide".into());
    }
    let text: String = text.trim().chars().take(1500).collect();
    {
        let conn = db.conn();
        if let Ok(out) = conn
            .query_row("SELECT out FROM translations WHERE lang = ?1 AND src = ?2", rusqlite::params![to, text], |r| r.get::<_, String>(0))
        {
            return Ok(out);
        }
    }
    let (src, lang) = (text.clone(), to.clone());
    let out = tauri::async_runtime::spawn_blocking(move || meta::translate(&src, &lang))
        .await
        .map_err(|e| e.to_string())?
        .ok_or("traduction impossible")?;
    let conn = db.conn();
    let _ = conn.execute("INSERT OR REPLACE INTO translations (lang, src, out) VALUES (?1, ?2, ?3)", rusqlite::params![to, text, out]);
    Ok(out)
}

#[tauri::command(async)]
pub(crate) fn steam_persona() -> Option<String> {
    steamapi::persona()
}

#[tauri::command(async)]
pub(crate) fn open_steam_key_page(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://steamcommunity.com/dev/apikey", None::<&str>).map_err(|e| e.to_string())
}
