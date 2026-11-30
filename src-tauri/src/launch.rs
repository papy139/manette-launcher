//! Lancement des jeux : les URI sont construites ici, jamais côté front,
//! et seulement à partir d'identifiants validés (ils viennent de la base).

/// Steam : 1 à 10 chiffres.
fn valid_steam(id: &str) -> bool {
    (1..=10).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

/// Epic : 1 à 64 caractères parmi lettres, chiffres, `.`, `_`, `-`.
/// ".." est refusé en plus pour éviter toute remontée de chemin.
fn valid_epic(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && !id.contains("..")
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
}

/// URI de lancement d'un jeu.
pub fn launch_uri(store: &str, id: &str) -> Result<String, String> {
    match store {
        "Steam" if valid_steam(id) => Ok(format!("steam://rungameid/{id}")),
        "Epic" if valid_epic(id) => {
            Ok(format!("com.epicgames.launcher://apps/{id}?action=launch&silent=true"))
        }
        _ => Err(format!("lancement impossible ({store}, identifiant refusé)")),
    }
}

/// Page magasin (Steam seulement : Epic n'a pas d'URL fiable depuis l'AppName).
pub fn store_url(store: &str, id: &str) -> Result<String, String> {
    match store {
        "Steam" if valid_steam(id) => Ok(format!("https://store.steampowered.com/app/{id}")),
        _ => Err("pas de page magasin pour ce jeu".into()),
    }
}

/// Choisit la source à utiliser : (magasin, id, installé) -> (magasin, id).
/// Préfère une source installée, puis Steam, puis Epic.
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
