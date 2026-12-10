use crate::*;
use serde::Serialize;

#[derive(Serialize, Debug, Default, PartialEq)]
pub(crate) struct Stats {
    /// Temps de jeu cumulé, en secondes.
    playtime: i64,
    /// Jeux ayant au moins une seconde de jeu.
    played: i64,
    /// Nombre de lancements comptés.
    launches: i64,
    installed: i64,
    library: i64,
    /// Jeux touchés ces sept derniers jours.
    week: i64,
    /// Temps par magasin, décroissant.
    stores: Vec<(String, i64)>,
    /// Les jeux les plus joués : (id, nom, secondes).
    top: Vec<(i64, String, i64)>,
    /// Sessions enregistrées (début/fin de jeu).
    plays: i64,
    /// Durée moyenne d'une session, en secondes.
    avg_play: i64,
    /// Plus longue session, en secondes.
    longest_play: i64,
    /// Temps des sept derniers jours, puis des sept précédents.
    week_seconds: i64,
    prev_week_seconds: i64,
    /// Activité des 365 derniers jours : (jour local AAAA-MM-JJ, secondes).
    days: Vec<(String, i64)>,
}

fn collect(conn: &rusqlite::Connection) -> rusqlite::Result<Stats> {
    let (playtime, played, launches): (i64, i64, i64) = conn.query_row(
        "SELECT coalesce(sum(playtime), 0), coalesce(sum(playtime > 0), 0), coalesce(sum(sessions), 0) FROM game_sources",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let installed: i64 = conn.query_row("SELECT count(DISTINCT game_id) FROM game_sources WHERE installed = 1", [], |r| r.get(0))?;
    let library: i64 = conn.query_row("SELECT count(*) FROM games", [], |r| r.get(0))?;
    let week: i64 = conn.query_row(
        "SELECT count(DISTINCT game_id) FROM game_sources WHERE coalesce(last_played, 0) >= strftime('%s', 'now') - 604800",
        [],
        |r| r.get(0),
    )?;
    let stores: Vec<(String, i64)> = conn
        .prepare(
            "SELECT store, sum(playtime) FROM game_sources GROUP BY store HAVING sum(playtime) > 0 ORDER BY sum(playtime) DESC LIMIT 8",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .filter_map(Result::ok)
        .collect();
    let top: Vec<(i64, String, i64)> = conn
        .prepare(
            "SELECT s.game_id, g.name, sum(s.playtime) AS t FROM game_sources s JOIN games g ON g.id = s.game_id
             GROUP BY s.game_id HAVING t > 0 ORDER BY t DESC LIMIT 10",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
        .filter_map(Result::ok)
        .collect();
    let (played_seconds, plays, longest_play): (i64, i64, i64) = conn.query_row(
        "SELECT coalesce(sum(seconds), 0), count(*), coalesce(max(seconds), 0) FROM play_sessions WHERE seconds IS NOT NULL",
        [],
        |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
    )?;
    let week_seconds: i64 = conn.query_row(
        "SELECT coalesce(sum(seconds), 0) FROM play_sessions WHERE seconds IS NOT NULL AND started_at >= strftime('%s', 'now') - 604800",
        [],
        |r| r.get(0),
    )?;
    let prev_week_seconds: i64 = conn.query_row(
        "SELECT coalesce(sum(seconds), 0) FROM play_sessions WHERE seconds IS NOT NULL
         AND started_at >= strftime('%s', 'now') - 1209600 AND started_at < strftime('%s', 'now') - 604800",
        [],
        |r| r.get(0),
    )?;
    let days: Vec<(String, i64)> = conn
        .prepare(
            "SELECT strftime('%Y-%m-%d', started_at, 'unixepoch', 'localtime') AS d, sum(seconds) FROM play_sessions
             WHERE seconds IS NOT NULL AND started_at >= strftime('%s', 'now') - 31536000 GROUP BY d ORDER BY d",
        )?
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
        .filter_map(Result::ok)
        .collect();
    let avg_play = if plays > 0 { played_seconds / plays } else { 0 };
    Ok(Stats {
        playtime,
        played,
        launches,
        installed,
        library,
        week,
        stores,
        top,
        plays,
        avg_play,
        longest_play,
        week_seconds,
        prev_week_seconds,
        days,
    })
}

#[tauri::command(async)]
pub(crate) fn stats(db: State<Db>) -> Result<Stats, String> {
    collect(&db.conn()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use rusqlite::Connection;

    fn stats_of(conn: &Connection) -> Stats {
        collect(conn).unwrap()
    }

    #[test]
    fn totaux_et_classements() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(db::SCHEMA).unwrap();
        c.execute("INSERT INTO games (id, name, norm) VALUES (1, 'Hades', 'hades'), (2, 'Balatro', 'balatro'), (3, 'Pif', 'pif')", [])
            .unwrap();
        c.execute(
            "INSERT INTO game_sources (game_id, store, store_id, installed, playtime, sessions, last_played) VALUES
                (1, 'Steam', '1145360', 1, 9000, 12, strftime('%s','now') - 3600),
                (2, 'Epic', 'balatro', 0, 3600, 3, strftime('%s','now') - 40 * 86400),
                (3, 'Dossier', 'pif', 0, 0, 0, NULL)",
            [],
        )
        .unwrap();
        let s = stats_of(&c);
        assert_eq!(s.playtime, 12600);
        assert_eq!(s.played, 2);
        assert_eq!(s.launches, 15);
        assert_eq!(s.installed, 1);
        assert_eq!(s.library, 3);
        assert_eq!(s.week, 1, "seul Hades a été lancé cette semaine");
        assert_eq!(s.stores, vec![("Steam".to_string(), 9000), ("Epic".to_string(), 3600)]);
        assert_eq!(s.top.iter().map(|x| x.1.as_str()).collect::<Vec<_>>(), vec!["Hades", "Balatro"]);
    }

    #[test]
    fn sessions_et_jours() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(db::SCHEMA).unwrap();
        let now = crate::scan::now();
        c.execute(
            "INSERT INTO play_sessions (game_id, store, started_at, seconds) VALUES
                (1, 'Steam', ?1 - 100, 1800),
                (1, 'Steam', ?1 - 60, 600),
                (2, 'Epic', ?1 - 8 * 86400, 3600),
                (2, 'Epic', ?1 - 500, NULL)",
            [now],
        )
        .unwrap();
        let s = stats_of(&c);
        assert_eq!(s.plays, 3, "une session encore ouverte n'est pas comptée");
        assert_eq!(s.avg_play, 2000);
        assert_eq!(s.longest_play, 3600);
        assert_eq!(s.week_seconds, 2400);
        assert_eq!(s.prev_week_seconds, 3600);
        assert_eq!(s.days.len(), 2, "deux jours distincts");
    }

    #[test]
    fn base_vide_ne_casse_rien() {
        let c = Connection::open_in_memory().unwrap();
        c.execute_batch(db::SCHEMA).unwrap();
        assert_eq!(stats_of(&c), Stats::default());
    }
}
