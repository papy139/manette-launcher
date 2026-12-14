//! Chemins de l'environnement Windows, avec un mode « bac à sable » pour vérifier les
//! magasins sans les installer : `MANETTE_SANDBOX` pointe vers un faux PC (AppData,
//! ProgramData, Program Files) et la base de données y est séparée de la vraie.

use std::path::PathBuf;

pub fn root() -> Option<PathBuf> {
    std::env::var_os("MANETTE_SANDBOX").filter(|v| !v.is_empty()).map(PathBuf::from)
}

pub fn active() -> bool {
    root().is_some()
}

fn env_dir(var: &str) -> Option<PathBuf> {
    std::env::var_os(var).filter(|v| !v.is_empty()).map(PathBuf::from)
}

fn appdata_in(root: &Option<PathBuf>) -> Option<PathBuf> {
    match root {
        Some(r) => Some(r.join(r"AppData\Roaming")),
        None => env_dir("APPDATA"),
    }
}

fn localappdata_in(root: &Option<PathBuf>) -> Option<PathBuf> {
    match root {
        Some(r) => Some(r.join(r"AppData\Local")),
        None => env_dir("LOCALAPPDATA"),
    }
}

fn programdata_in(root: &Option<PathBuf>) -> PathBuf {
    match root {
        Some(r) => r.join("ProgramData"),
        None => env_dir("PROGRAMDATA").unwrap_or_else(|| PathBuf::from(r"C:\ProgramData")),
    }
}

fn program_files_in(root: &Option<PathBuf>) -> Vec<PathBuf> {
    match root {
        Some(r) => vec![r.join("Program Files"), r.join("Program Files (x86)")],
        None => ["ProgramFiles", "ProgramFiles(x86)", "ProgramW6432"].iter().filter_map(|v| env_dir(v)).collect(),
    }
}

fn db_path_in(root: &Option<PathBuf>) -> Option<PathBuf> {
    root.as_ref().map(|r| r.join("library.db"))
}

pub fn appdata() -> Option<PathBuf> {
    appdata_in(&root())
}

pub fn localappdata() -> Option<PathBuf> {
    localappdata_in(&root())
}

pub fn programdata() -> PathBuf {
    programdata_in(&root())
}

pub fn program_files() -> Vec<PathBuf> {
    program_files_in(&root())
}

/// Base de données du bac à sable ; `None` = la base habituelle de l'application.
pub fn db_path() -> Option<PathBuf> {
    db_path_in(&root())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_bac_a_sable_isole_les_chemins() {
        let root = Some(PathBuf::from(r"C:\FauxPC"));
        let r = root.as_ref().unwrap();
        assert_eq!(appdata_in(&root), Some(r.join(r"AppData\Roaming")));
        assert_eq!(localappdata_in(&root), Some(r.join(r"AppData\Local")));
        assert_eq!(programdata_in(&root), r.join("ProgramData"));
        assert_eq!(program_files_in(&root), vec![r.join("Program Files"), r.join("Program Files (x86)")]);
        assert_eq!(db_path_in(&root), Some(r.join("library.db")));
        // Hors bac à sable : la base reste celle de l'application.
        assert_eq!(db_path_in(&None), None);
    }
}
