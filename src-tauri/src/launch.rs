
fn valid_steam(id: &str) -> bool {
    (1..=10).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

fn valid_epic(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && !id.contains("..")
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub fn launch_uri(store: &str, id: &str) -> Result<String, String> {
    match store {
        "Steam" if valid_steam(id) => Ok(format!("steam://rungameid/{id}")),
        "Epic" if valid_epic(id) => {
            Ok(format!("com.epicgames.launcher://apps/{id}?action=launch&silent=true"))
        }
        _ => Err(format!("lancement impossible ({store}, identifiant refusé)")),
    }
}

pub fn epic_uri(namespace: &str, catalog: &str, app: &str, install: bool) -> Result<String, String> {
    if ![namespace, catalog, app].iter().all(|p| valid_epic(p)) {
        return Err("identifiant Epic refusé".into());
    }
    let action = if install { "install" } else { "launch&silent=true" };
    Ok(format!("com.epicgames.launcher://apps/{namespace}%3A{catalog}%3A{app}?action={action}"))
}

pub fn install_uri(store: &str, id: &str) -> Result<String, String> {
    match store {
        "Steam" if valid_steam(id) => Ok(format!("steam://install/{id}")),
        "Epic" if valid_epic(id) => Ok(format!("com.epicgames.launcher://apps/{id}?action=install")),
        _ => Err(format!("installation impossible depuis l'app ({store})")),
    }
}

pub fn store_url(store: &str, id: &str) -> Result<String, String> {
    match store {
        "Steam" if valid_steam(id) => Ok(format!("https://store.steampowered.com/app/{id}")),
        _ => Err("pas de page magasin pour ce jeu".into()),
    }
}

pub fn pick_source(sources: &[(String, String, bool)]) -> Option<(String, String)> {
    let installed: Vec<_> = sources.iter().filter(|s| s.2).collect();
    let pool: Vec<_> = if installed.is_empty() { sources.iter().collect() } else { installed };
    let best = ["Steam", "Epic"]
        .iter()
        .find_map(|name| pool.iter().find(|s| s.0 == *name))
        .or(pool.first())?;
    Some((best.0.clone(), best.1.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_uris() {
        assert_eq!(launch_uri("Steam", "1174180"), Ok("steam://rungameid/1174180".to_string()));
        assert_eq!(
            launch_uri("Epic", "Fortnite"),
            Ok("com.epicgames.launcher://apps/Fortnite?action=launch&silent=true".to_string())
        );
        assert!(launch_uri("Steam", "1;calc").is_err());
        assert!(launch_uri("Epic", "../x").is_err());
        assert!(launch_uri("Steam", "").is_err());
        assert!(launch_uri("Ubisoft", "11899").is_err());
    }

    #[test]
    fn epic_full_uris() {
        assert_eq!(
            epic_uri("ns1", "cat2", "App3", true),
            Ok("com.epicgames.launcher://apps/ns1%3Acat2%3AApp3?action=install".to_string())
        );
        assert!(epic_uri("ns/x", "cat", "App", false).is_err());
        assert!(epic_uri("ns", "cat", "a?b", true).is_err());
    }

    #[test]
    fn install_uris() {
        assert_eq!(install_uri("Steam", "620"), Ok("steam://install/620".to_string()));
        assert_eq!(install_uri("Epic", "Fortnite"), Ok("com.epicgames.launcher://apps/Fortnite?action=install".to_string()));
        assert!(install_uri("Steam", "620&x").is_err());
        assert!(install_uri("Epic", "a/b").is_err());
        assert!(install_uri("Ubisoft Connect", "1").is_err());
    }

    #[test]
    fn store_urls() {
        assert_eq!(store_url("Steam", "620"), Ok("https://store.steampowered.com/app/620".to_string()));
        assert!(store_url("Epic", "Fortnite").is_err());
    }

    #[test]
    fn pick() {
        let s = |a: &str, b: &str, c: bool| (a.to_string(), b.to_string(), c);
        assert_eq!(
            pick_source(&[s("Steam", "1", false), s("Epic", "abc", true)]),
            Some(("Epic".to_string(), "abc".to_string()))
        );
        assert_eq!(
            pick_source(&[s("Epic", "abc", false), s("Steam", "1", false)]),
            Some(("Steam".to_string(), "1".to_string()))
        );
        assert_eq!(pick_source(&[]), None);
    }
}
