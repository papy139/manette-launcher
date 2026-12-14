//! Bibliothèque possédée lue dans les caches locaux de Heroic Games Launcher
//! (`%APPDATA%\heroic\store_cache\*_library.json`). Aucune clé n'est nécessaire :
//! Heroic doit simplement avoir été connecté et avoir rafraîchi sa bibliothèque.

use serde_json::Value;
use std::path::Path;

/// Un jeu possédé d'après Heroic (Epic/legendary, GOG, Amazon/nile).
#[derive(Debug, PartialEq, Clone)]
pub struct Owned {
    pub store: &'static str,
    pub id: String,
    pub name: String,
    /// Clé de la table `epic_meta` utilisée par la requête des jeux pour la jaquette.
    pub art_key: String,
    pub cover_tall: Option<String>,
    pub cover_wide: Option<String>,
}

fn read_json(path: &Path) -> Option<Value> {
    if !path.is_file() || std::fs::metadata(path).ok()?.len() > 64 << 20 {
        return None;
    }
    serde_json::from_str(std::fs::read_to_string(path).ok()?.trim_start_matches('\u{feff}')).ok()
}

fn text(v: &Value) -> &str {
    v.as_str().map(str::trim).unwrap_or_default()
}

/// N'accepte qu'une image HTTPS d'un hôte autorisé par le CSP (aucune URL arbitraire en base).
fn cover(url: &str) -> Option<String> {
    let u = url.trim();
    let rest = u.strip_prefix("https://")?;
    let host = rest.split('/').next()?.to_ascii_lowercase();
    let ok = host == "cdn1.epicgames.com"
        || host == "cdn2.unrealengine.com"
        || host.ends_with(".gog-statics.com")
        || host == "m.media-amazon.com"
        || host.ends_with(".ssl-images-amazon.com");
    ok.then(|| u.to_string())
}

fn covers(g: &Value) -> (Option<String>, Option<String>) {
    let pick = |k: &str| cover(text(&g[k]));
    let square = pick("art_square");
    let art = pick("art_cover");
    let tall = square.clone().or_else(|| art.clone());
    let wide = art.or_else(|| square.clone());
    (tall, wide)
}

fn epic(base: &Path, out: &mut Vec<Owned>) {
    let Some(v) = read_json(&base.join(r"store_cache\legendary_library.json")) else { return };
    for g in v["library"].as_array().into_iter().flatten() {
        // Les DLC sont des entrées séparées ; on ne garde que les jeux de base.
        if g["install"]["is_dlc"].as_bool() == Some(true) {
            continue;
        }
        let (id, name) = (text(&g["app_name"]), text(&g["title"]));
        if id.is_empty() || name.is_empty() {
            continue;
        }
        let (cover_tall, cover_wide) = covers(g);
        out.push(Owned { store: "Epic", id: id.to_string(), name: name.to_string(), art_key: id.to_string(), cover_tall, cover_wide });
    }
}

fn gog(base: &Path, out: &mut Vec<Owned>) {
    let Some(v) = read_json(&base.join(r"store_cache\gog_library.json")) else { return };
    for g in v["games"].as_array().into_iter().flatten() {
        let (id, name) = (text(&g["app_name"]), text(&g["title"]));
        // Entrée technique des redistribuables GOG, jamais un jeu.
        if id.is_empty() || id == "gog-redist" || name.is_empty() {
            continue;
        }
        let (cover_tall, cover_wide) = covers(g);
        out.push(Owned { store: "GOG", id: id.to_string(), name: name.to_string(), art_key: format!("gog:{id}"), cover_tall, cover_wide });
    }
}

fn amazon(base: &Path, out: &mut Vec<Owned>) {
    let Some(v) = read_json(&base.join(r"store_cache\nile_library.json")) else { return };
    for g in v["library"].as_array().into_iter().flatten() {
        let (id, name) = (text(&g["app_name"]), text(&g["title"]));
        if id.is_empty() || name.is_empty() {
            continue;
        }
        let (cover_tall, cover_wide) = covers(g);
        out.push(Owned {
            store: "Amazon Games",
            id: id.to_string(),
            name: name.to_string(),
            art_key: format!("amazon:{id}"),
            cover_tall,
            cover_wide,
        });
    }
}

/// Lit les trois caches de Heroic (Epic, GOG, Amazon), sans doublons.
pub fn read_owned(base: &Path) -> Vec<Owned> {
    let mut out = vec![];
    epic(base, &mut out);
    gog(base, &mut out);
    amazon(base, &mut out);
    let mut seen = std::collections::HashSet::new();
    out.retain(|o| seen.insert((o.store, o.id.clone())));
    out
}

/// Bibliothèque possédée de Heroic sur cette machine.
pub fn owned() -> Vec<Owned> {
    crate::paths::appdata().map(|a| read_owned(&a.join("heroic"))).unwrap_or_default()
}

/// Range les jaquettes Heroic dans `epic_meta` sans écraser celles déjà connues.
pub fn save_covers(conn: &rusqlite::Connection, owned: &[Owned]) {
    for o in owned {
        if o.cover_tall.is_none() && o.cover_wide.is_none() {
            continue;
        }
        let _ = conn.execute("INSERT OR IGNORE INTO epic_meta (app) VALUES (?1)", [&o.art_key]);
        let _ = conn.execute(
            "UPDATE epic_meta SET tall = coalesce(tall, ?2), wide = coalesce(wide, ?3) WHERE app = ?1",
            rusqlite::params![o.art_key, o.cover_tall, o.cover_wide],
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(base: &Path, rel: &str, content: &str) {
        let p = base.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, content).unwrap();
    }

    fn tmp(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("manette-heroic-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn caches_heroic_lus() {
        let base = tmp("caches");
        write(
            &base,
            r"store_cache\legendary_library.json",
            r#"{"library":[
                {"app_name":"Quail","title":"20XX","art_square":"https://cdn1.epicgames.com/a/tall.jpg","art_cover":"https://cdn1.epicgames.com/a/cover.jpg","install":{"is_dlc":false}},
                {"app_name":"Dlc1","title":"Extension","install":{"is_dlc":true}},
                {"app_name":"","title":"Sans id"}
            ],"__timestamp.library":"Sun Dec 14 2026 15:00:00 GMT+0100"}"#,
        );
        write(
            &base,
            r"store_cache\gog_library.json",
            r#"{"games":[
                {"app_name":"1207658930","title":"The Witcher 3: Wild Hunt","art_square":"https://images.gog-statics.com/t.jpg","art_cover":"https://images-1.gog-statics.com/w.jpg","is_installed":false},
                {"app_name":"gog-redist","title":"Galaxy Common Redistributables"},
                {"app_name":"1207658924","title":"The Witcher: Enhanced Edition","art_square":"https://evil.example/x.jpg"}
            ]}"#,
        );
        write(
            &base,
            r"store_cache\nile_library.json",
            r#"{"library":[
                {"app_name":"amzn1.adg.product.abc-123","title":"Example Amazon Game","art_square":"https://m.media-amazon.com/images/I/a.jpg","art_cover":"https://images-na.ssl-images-amazon.com/images/I/b.jpg"}
            ]}"#,
        );
        let g = read_owned(&base);
        let got: Vec<(&str, &str, &str)> = g.iter().map(|o| (o.store, o.id.as_str(), o.name.as_str())).collect();
        assert_eq!(
            got,
            [
                ("Epic", "Quail", "20XX"),
                ("GOG", "1207658930", "The Witcher 3: Wild Hunt"),
                ("GOG", "1207658924", "The Witcher: Enhanced Edition"),
                ("Amazon Games", "amzn1.adg.product.abc-123", "Example Amazon Game"),
            ]
        );
        let witcher = g.iter().find(|o| o.id == "1207658930").unwrap();
        assert_eq!(witcher.art_key, "gog:1207658930");
        assert_eq!(witcher.cover_tall.as_deref(), Some("https://images.gog-statics.com/t.jpg"));
        assert_eq!(witcher.cover_wide.as_deref(), Some("https://images-1.gog-statics.com/w.jpg"));
        // Hôte inconnu : la jaquette est ignorée, le jeu reste importé.
        let enhanced = g.iter().find(|o| o.id == "1207658924").unwrap();
        assert_eq!((enhanced.cover_tall.as_deref(), enhanced.cover_wide.as_deref()), (None, None));
        // DLC Epic et redistribuables GOG : jamais importés comme jeux.
        assert!(!g.iter().any(|o| o.id == "Dlc1" || o.id == "gog-redist"));
    }

    #[test]
    fn sans_heroic_rien_ne_casse() {
        let base = tmp("vide");
        assert!(read_owned(&base).is_empty());
        let bad = tmp("abime");
        std::fs::create_dir_all(bad.join("store_cache")).unwrap();
        std::fs::write(bad.join(r"store_cache\gog_library.json"), "pas du json").unwrap();
        std::fs::write(bad.join(r"store_cache\nile_library.json"), "{}").unwrap();
        assert!(read_owned(&bad).is_empty());
    }
}
