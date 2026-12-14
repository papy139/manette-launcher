use crate::meta::enc;

pub fn valid_steam(id: &str) -> bool {
    (1..=10).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

fn valid_epic(id: &str) -> bool {
    (1..=64).contains(&id.len()) && !id.contains("..") && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

pub fn xbox_ok(id: &str) -> bool {
    let mut parts = id.split('!');
    let (family, app) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let ok = |s: &str| !s.is_empty() && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-' || b == b'_');
    parts.next().is_none() && ok(family) && ok(app) && family.contains('_') && id.len() < 200
}

pub const EXE_STORES: [&str; 10] =
    ["GOG", "EA app", "Battle.net", "Rockstar", "Riot", "Manuel", "itch.io", "Humble", "Legacy Games", "Dossier"];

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
    if !exe.to_ascii_lowercase().ends_with(".exe") || exe.starts_with(r"\\") || !path.is_absolute() || !path.is_file() {
        return Err("programme du jeu introuvable".into());
    }
    if crate::owner::owned_by_other(&path) {
        return Err("programme modifié par un autre compte Windows : lancement bloqué par sécurité".into());
    }
    Ok((path, args))
}

pub fn launch_uri(store: &str, id: &str) -> Result<String, String> {
    match store {
        "Steam" if valid_steam(id) => Ok(format!("steam://rungameid/{id}")),
        "Ubisoft Connect" if valid_steam(id) => Ok(format!("uplay://launch/{id}/0")),
        "Amazon Games" if valid_epic(id) => Ok(format!("amazon-games://play/{id}")),
        "Heroic" => match id.split_once('|') {
            Some((runner @ ("legendary" | "gog" | "nile" | "sideload"), app)) if valid_epic(app) => {
                Ok(format!("heroic://launch?appName={app}&runner={runner}"))
            }
            _ => Err("identifiant Heroic refusé".into()),
        },
        "Epic" if valid_epic(id) => Ok(format!("com.epicgames.launcher://apps/{id}?action=launch&silent=true")),
        _ => Err(format!("lancement impossible ({store}, identifiant refusé)")),
    }
}

#[derive(Debug, PartialEq)]
pub enum Action {
    Uri(String),
    Exe(std::path::PathBuf, Vec<String>),
    Xbox(String),
}

pub fn action(store: &str, id: &str, install: bool) -> Result<Action, String> {
    if store == "Xbox" {
        return if install || !xbox_ok(id) { Err("lancement impossible".into()) } else { Ok(Action::Xbox(id.to_string())) };
    }
    // GOG possédé non installé : on ouvre sa fiche dans Galaxy, qui propose l'installation.
    if install && store == "GOG" {
        return if valid_steam(id) {
            Ok(Action::Uri(format!("goggalaxy://openGameView/{id}")))
        } else {
            Err("installation impossible depuis l'app (GOG)".into())
        };
    }
    if EXE_STORES.contains(&store) {
        if install && store != "Riot" {
            return Err("installation impossible depuis l'app".into());
        }
        return exe_command(store, id).map(|(exe, args)| Action::Exe(exe, args));
    }
    if install { install_uri(store, id) } else { launch_uri(store, id) }.map(Action::Uri)
}

fn steam_page(id: &str) -> Vec<String> {
    vec![format!("steam://store/{id}"), format!("https://store.steampowered.com/app/{id}")]
}

pub fn free_page(store: &str, slug: &str) -> Result<Vec<String>, String> {
    let epic_ok = !slug.is_empty()
        && slug.len() <= 120
        && slug.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'/')
        && !slug.contains("//");
    match store {
        "Steam" if valid_steam(slug) => Ok(steam_page(slug)),
        "Epic" if epic_ok => {
            Ok(vec![format!("com.epicgames.launcher://store/p/{slug}"), format!("https://store.epicgames.com/fr/p/{slug}")])
        }
        _ => Err("page refusée".into()),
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

pub fn store_targets(sources: &[(String, String, bool)], name: &str, art: Option<&str>, gog: Option<&str>) -> Vec<String> {
    let q = enc(name);
    let has = |store: &str| sources.iter().find(|s| s.0 == store).map(|s| s.1.as_str());
    let web = |url: String| vec![url];
    let search = |store: &str| web(format!("https://www.google.com/search?q={q}%20{}", enc(store)));
    if let Some(id) = has("Steam") {
        return if valid_steam(id) { steam_page(id) } else { web(format!("https://store.steampowered.com/search/?term={q}")) };
    }
    if let Some(id) = has("Xbox").or(has("Microsoft Store")) {
        let search = format!("https://apps.microsoft.com/search?query={q}");
        return if xbox_ok(id) {
            vec![format!("ms-windows-store://pdp/?PFN={}", id.split('!').next().unwrap_or_default()), search]
        } else {
            web(search)
        };
    }
    if has("Epic").is_some() {
        return vec![
            format!("com.epicgames.launcher://store/browse?q={q}&sortBy=relevancy"),
            format!("https://store.epicgames.com/fr/browse?q={q}&sortBy=relevancy"),
        ];
    }
    if has("GOG").is_some() {
        let search = format!("https://www.gog.com/fr/games?query={q}");
        return match gog.filter(|id| valid_steam(id)) {
            Some(id) => vec![format!("goggalaxy://openGameView/{id}"), search],
            None => web(search),
        };
    }
    if let Some(id) = has("Ubisoft Connect") {
        let search = format!("https://store.ubisoft.com/fr/search?q={q}");
        return if valid_steam(id) { vec![format!("uplay://open/game/{id}"), search] } else { web(search) };
    }
    if has("EA app").is_some() {
        let mut out = vec!["origin2://library/open".to_string()];
        out.extend(search("EA app"));
        return out;
    }
    if has("Rockstar").is_some() {
        return web(format!("https://store.rockstargames.com/fr/search?q={q}"));
    }
    if has("itch.io").is_some() {
        return web(format!("https://itch.io/search?q={q}"));
    }
    if has("Humble").is_some() {
        return web(format!("https://www.humblebundle.com/store/search?search={q}"));
    }
    for store in ["Battle.net", "Amazon Games", "Riot"] {
        if has(store).is_some() {
            return search(if store == "Riot" { "Riot Games" } else { store });
        }
    }
    match art.filter(|id| valid_steam(id)) {
        Some(id) => steam_page(id),
        None => web(format!("https://store.steampowered.com/search/?term={q}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launch_uris() {
        assert_eq!(launch_uri("Steam", "1174180"), Ok("steam://rungameid/1174180".to_string()));
        assert_eq!(launch_uri("Epic", "Fortnite"), Ok("com.epicgames.launcher://apps/Fortnite?action=launch&silent=true".to_string()));
        assert!(launch_uri("Steam", "1;calc").is_err());
        assert!(launch_uri("Epic", "../x").is_err());
        assert!(launch_uri("Steam", "").is_err());
        assert!(launch_uri("Ubisoft", "11899").is_err());
    }

    #[test]
    fn epic_full_uris() {
        assert_eq!(epic_uri("ns1", "cat2", "App3", true), Ok("com.epicgames.launcher://apps/ns1%3Acat2%3AApp3?action=install".to_string()));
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
        assert_eq!(
            exe_command("Riot", &format!("{sys}|valorant|live")).map(|c| c.1),
            Ok(vec!["--launch-product=valorant".to_string(), "--launch-patchline=live".to_string()])
        );
    }

    #[test]
    fn actions_per_store() {
        let sys = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".into()) + r"\System32\notepad.exe";
        let uri = |s: &str| Ok(Action::Uri(s.to_string()));
        assert_eq!(action("Steam", "620", false), uri("steam://rungameid/620"));
        assert_eq!(action("Steam", "620", true), uri("steam://install/620"));
        assert_eq!(action("Epic", "Fortnite", true), uri("com.epicgames.launcher://apps/Fortnite?action=install"));
        assert_eq!(action("Ubisoft Connect", "635", true), uri("uplay://install/635"));
        assert_eq!(action("Heroic", "gog|abc", false), uri("heroic://launch?appName=abc&runner=gog"));
        assert_eq!(
            action("Heroic", "nile|amzn1.adg.product.abc-123", false),
            uri("heroic://launch?appName=amzn1.adg.product.abc-123&runner=nile")
        );
        assert!(action("Heroic", "gog|abc", true).is_err());
        assert!(action("Amazon Games", "amzn1.x", true).is_err());
        assert_eq!(
            action("Xbox", "Microsoft.Halo_8wekyb3d8bbwe!Game", false),
            Ok(Action::Xbox("Microsoft.Halo_8wekyb3d8bbwe!Game".to_string()))
        );
        assert!(action("Xbox", "Microsoft.Halo_8wekyb3d8bbwe!Game", true).is_err());
        assert!(action("Xbox", "bad id", false).is_err());
        assert_eq!(action("Manuel", &sys, false), Ok(Action::Exe(sys.clone().into(), vec![])));
        assert!(action("GOG", &sys, true).is_err());
        assert!(action("GOG", r"C:\nope\game.exe", false).is_err());
        // GOG possédé non installé : la fiche s'ouvre dans Galaxy pour l'installer.
        assert_eq!(action("GOG", "1207658930", true), uri("goggalaxy://openGameView/1207658930"));
        let riot = format!("{sys}|valorant|live");
        assert_eq!(action("Riot", &riot, true), action("Riot", &riot, false));
        assert!(matches!(action("Riot", &riot, true), Ok(Action::Exe(_, a)) if a.len() == 2));
        assert!(action("Inconnu", "1", false).is_err());
    }

    #[test]
    fn free_pages() {
        assert_eq!(
            free_page("Steam", "620"),
            Ok(vec!["steam://store/620".to_string(), "https://store.steampowered.com/app/620".to_string()])
        );
        assert_eq!(
            free_page("Epic", "p/hades"),
            Ok(vec!["com.epicgames.launcher://store/p/p/hades".to_string(), "https://store.epicgames.com/fr/p/p/hades".to_string()])
        );
        assert!(free_page("Epic", "a//b").is_err());
        assert!(free_page("Epic", "a?b").is_err());
        assert!(free_page("Steam", "62a").is_err());
        assert!(free_page("GOG", "1").is_err());
    }

    #[test]
    fn store_links() {
        let s = |a: &str, b: &str| (a.to_string(), b.to_string(), false);
        let one = |v: Vec<String>| v.into_iter().next().unwrap();
        assert_eq!(one(store_targets(&[s("Epic", "x"), s("Steam", "620")], "Portal 2", None, None)), "steam://store/620");
        assert_eq!(
            store_targets(&[s("Epic", "Fortnite")], "Fortnite Été", Some("1"), None),
            vec![
                "com.epicgames.launcher://store/browse?q=Fortnite%20%C3%89t%C3%A9&sortBy=relevancy",
                "https://store.epicgames.com/fr/browse?q=Fortnite%20%C3%89t%C3%A9&sortBy=relevancy"
            ]
        );
        assert_eq!(
            one(store_targets(&[s("Xbox", "Microsoft.Halo_8wekyb3d8bbwe!Game")], "Halo", None, None)),
            "ms-windows-store://pdp/?PFN=Microsoft.Halo_8wekyb3d8bbwe"
        );
        assert_eq!(store_targets(&[s("Xbox", "bad id")], "Halo", Some("1"), None), vec!["https://apps.microsoft.com/search?query=Halo"]);
        assert_eq!(
            store_targets(&[s("Microsoft Store", "9NBLGGH4R2R6")], "Halo", Some("1"), None),
            vec!["https://apps.microsoft.com/search?query=Halo"]
        );
        assert_eq!(
            one(store_targets(&[s("GOG", r"C:\g\w.exe")], "Witcher", Some("292030"), Some("1207664643"))),
            "goggalaxy://openGameView/1207664643"
        );
        assert_eq!(
            store_targets(&[s("GOG", r"C:\g\w.exe")], "Witcher", Some("292030"), None),
            vec!["https://www.gog.com/fr/games?query=Witcher"]
        );
        assert_eq!(
            store_targets(&[s("Ubisoft Connect", "5595")], "The Crew Motorfest", Some("2698940"), None),
            vec!["uplay://open/game/5595", "https://store.ubisoft.com/fr/search?q=The%20Crew%20Motorfest"]
        );
        assert_eq!(
            store_targets(&[s("Riot", "x")], "Valorant", Some("292030"), None),
            vec!["https://www.google.com/search?q=Valorant%20Riot%20Games"]
        );
        assert_eq!(
            store_targets(&[s("EA app", "x")], "FC 25", None, None),
            vec!["origin2://library/open", "https://www.google.com/search?q=FC%2025%20EA%20app"]
        );
        assert_eq!(one(store_targets(&[s("Manuel", "x")], "Moonsweeper", Some("2165400"), None)), "steam://store/2165400");
        assert_eq!(store_targets(&[s("Manuel", "x")], "Jeu", Some(""), None), vec!["https://store.steampowered.com/search/?term=Jeu"]);
    }
}
