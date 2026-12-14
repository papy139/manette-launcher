use crate::*;

#[tauri::command(async)]
pub(crate) fn itch_key_status(db: State<Db>) -> Result<bool, String> {
    let conn = db.conn();
    Ok(itch::get_key(&conn).is_some())
}

#[tauri::command(async)]
pub(crate) async fn itch_key_set(db: State<'_, Db>, key: String) -> Result<usize, String> {
    let key = key.trim().to_string();
    if !itch::valid_key(&key) {
        return Err("Clé itch.io invalide".into());
    }
    let fetch = key.clone();
    let owned = tauri::async_runtime::spawn_blocking(move || itch::fetch_owned(&fetch)).await.map_err(|e| e.to_string())??;
    if owned.is_empty() {
        return Err("Aucun jeu possédé trouvé sur ce compte itch.io".into());
    }
    let mut conn = db.conn();
    let added = itch::store(&mut conn, &owned)?;
    itch::set_key(&conn, &key).map_err(|e| e.to_string())?;
    Ok(added)
}

#[tauri::command(async)]
pub(crate) fn itch_key_clear(db: State<Db>) -> Result<(), String> {
    let conn = db.conn();
    itch::clear_key(&conn).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub(crate) async fn itch_sync(db: State<'_, Db>) -> Result<usize, String> {
    let key = {
        let conn = db.conn();
        itch::get_key(&conn)
    };
    let Some(key) = key else { return Ok(0) };
    let owned = tauri::async_runtime::spawn_blocking(move || itch::fetch_owned(&key)).await.map_err(|e| e.to_string())??;
    let mut conn = db.conn();
    itch::store(&mut conn, &owned)
}

#[tauri::command]
pub(crate) fn open_itch_key_page(app: tauri::AppHandle) -> Result<(), String> {
    app.opener().open_url("https://itch.io/api-keys", None::<&str>).map_err(|e| e.to_string())
}
