
fn valid_steam(id: &str) -> bool {
    (1..=10).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

fn valid_epic(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && !id.contains("..")
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub fn xbox_ok(id: &str) -> bool {
    let mut parts = id.split('!');
    let (family, app) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let ok = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b'_');
    parts.next().is_none() && ok(family) && ok(app) && family.contains('_') && id.len() < 200
}

pub const EXE_STORES: [&str; 6] = ["GOG", "EA app", "Battle.net", "Rockstar", "Riot", "Manuel"];

pub fn exe_command(store: &str, id: &str) -> Result<(std::path::PathBuf, Vec<String>), String> {
    let ok = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-');
    let (exe, args) = match store {
        "Riot" => {
            let mut p = id.split('|');
            let (exe, product, patch) = (p.next().unwrap_or(""), p.next().unwrap_or(""), p.next().unwrap_or(""));
            if !ok(product) || !ok(patch) {
                return Err("identifiant Riot refusé".into());
            }
            (exe, vec![format!("--launch-product={product}"), format!("--launch-patchline={patch}")])
        }
        s if EXE_STORES.contains(&s) => (id, vec![]),
        _ => return Err(format!("lancement impossible ({store})")),
    };
    let path = std::path::PathBuf::from(exe);
    if !exe.to_ascii_lowercase().ends_with(".exe") || !path.is_absolute() || !path.is_file() {
        return Err("programme du jeu introuvable".into());
    }
    Ok((path, args))
}

pub fn launch_uri(store: &str, id: &str) -> Result<String, String> {
    match store {
        "Steam" if valid_steam(id) => Ok(format!("steam://rungameid/{id}")),
        "Ubisoft Connect" if valid_steam(id) => Ok(format!("uplay://launch/{id}/0")),
        "Amazon Games" if valid_epic(id) => Ok(format!("amazon-games://play/{id}")),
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
        "Ubisoft Connect" if valid_steam(id) => Ok(format!("uplay://install/{id}")),
        _ => Err(format!("installation impossible depuis l'app ({store})")),
    }
}

fn enc(s: &str) -> String {
    s.bytes().map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

pub fn store_targets(sources: &[(String, String, bool)], name: &str, art: Option<&str>, gog: Option<&str>) -> Vec<String> {
    let has = |store: &str| sources.iter().find(|s| s.0 == store).map(|s| s.1.as_str());
    let steam = |id: &str| vec![format!("steam://store/{id}"), format!("https://store.steampowered.com/app/{id}")];
    if let Some(id) = has("Steam").filter(|id| valid_steam(id)) {
        return steam(id);
    }
    if let Some(id) = has("Xbox").filter(|id| xbox_ok(id)) {
        let family = id.split('!').next().unwrap_or_default();
        return vec![format!("ms-windows-store://pdp/?PFN={family}"), format!("https://apps.microsoft.com/search?query={}", enc(name))];
    }
    if has("Epic").is_some() {
        let q = enc(name);
        return vec![format!("com.epicgames.launcher://store/browse?q={q}&sortBy=relevancy"), format!("https://store.epicgames.com/fr/browse?q={q}&sortBy=relevancy")];
    }
    if let Some(id) = gog.filter(|id| valid_steam(id)) {
        return vec![format!("goggalaxy://openGameView/{id}"), format!("https://www.gog.com/fr/games?query={}", enc(name))];
    }
    if let Some(id) = art.filter(|id| valid_steam(id)) {
        return steam(id);
    }
    vec![format!("https://store.steampowered.com/search/?term={}", enc(name))]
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
        assert_eq!(install_uri("Ubisoft Connect", "635"), Ok("uplay://install/635".to_string()));
        assert!(install_uri("Ubisoft Connect", "6;35").is_err());
        assert!(install_uri("GOG", r"C:\g\g.exe").is_err());
    }

    #[test]
    fn other_stores() {
        assert_eq!(launch_uri("Ubisoft Connect", "635"), Ok("uplay://launch/635/0".to_string()));
        assert_eq!(launch_uri("Amazon Games", "amzn1.adg.product.abc"), Ok("amazon-games://play/amzn1.adg.product.abc".to_string()));
        assert!(launch_uri("Ubisoft Connect", "6;35").is_err());
        assert!(exe_command("GOG", r"C:\nope\game.exe").is_err());
        assert!(exe_command("GOG", r"C:\Windows\notepad.txt").is_err());
        assert!(exe_command("Riot", r"C:\R\RiotClientServices.exe|a&b|live").is_err());
        assert!(exe_command("Steam", "620").is_err());
        let sys = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into()) + r"\System32\notepad.exe";
        assert_eq!(exe_command("Manuel", &sys).map(|c| c.1.len()), Ok(0));
        assert_eq!(exe_command("Riot", &format!("{sys}|valorant|live")).map(|c| c.1), Ok(vec!["--launch-product=valorant".to_string(), "--launch-patchline=live".to_string()]));
    }

    #[test]
    fn store_links() {
        let s = |a: &str, b: &str| (a.to_string(), b.to_string(), false);
        assert_eq!(store_targets(&[s("Epic", "x"), s("Steam", "620")], "Portal 2", None, None)[0], "steam://store/620");
        assert_eq!(store_targets(&[s("Epic", "Fortnite")], "Fortnite Été", Some("1"), None)[0], "com.epicgames.launcher://store/browse?q=Fortnite%20%C3%89t%C3%A9&sortBy=relevancy");
        assert_eq!(store_targets(&[s("Xbox", "Microsoft.Halo_8wekyb3d8bbwe!Game")], "Halo", None, None)[0], "ms-windows-store://pdp/?PFN=Microsoft.Halo_8wekyb3d8bbwe");
        assert_eq!(store_targets(&[s("GOG", r"C:\g\w.exe")], "Witcher", Some("292030"), Some("1207664643"))[0], "goggalaxy://openGameView/1207664643");
        assert_eq!(store_targets(&[s("Riot", "x")], "Valorant", Some("292030"), None), vec!["steam://store/292030", "https://store.steampowered.com/app/292030"]);
        assert_eq!(store_targets(&[s("Manuel", "x")], "Jeu", Some(""), None), vec!["https://store.steampowered.com/search/?term=Jeu"]);
        assert_eq!(store_targets(&[s("Xbox", "bad id")], "Halo", None, None).len(), 1);
    }
}
