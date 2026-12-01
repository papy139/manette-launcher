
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

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

pub fn store_url(sources: &[(String, String, bool)], name: &str) -> String {
    if let Some((_, id, _)) = sources.iter().find(|s| s.0 == "Steam" && valid_steam(&s.1)) {
        return format!("https://store.steampowered.com/app/{id}");
    }
    if sources.iter().any(|s| s.0 == "Epic") {
        return format!("https://store.epicgames.com/fr/browse?q={}&sortBy=relevancy", enc(name));
    }
    format!("https://store.steampowered.com/search/?term={}", enc(name))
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
        let s = |a: &str, b: &str| (a.to_string(), b.to_string(), false);
        assert_eq!(store_url(&[s("Epic", "x"), s("Steam", "620")], "Portal 2"), "https://store.steampowered.com/app/620");
        assert_eq!(store_url(&[s("Epic", "Fortnite")], "Fortnite Été"), "https://store.epicgames.com/fr/browse?q=Fortnite%20%C3%89t%C3%A9&sortBy=relevancy");
        assert_eq!(store_url(&[s("Xbox", "abc")], "Halo"), "https://store.steampowered.com/search/?term=Halo");
    }
}
