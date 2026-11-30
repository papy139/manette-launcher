/** Un jeu, tel que la commande Rust `get_games` le renvoie (miroir de `db::GameRow`). */
export interface Game {
  id: number;
  name: string;
  norm: string;
  tags: string;
  finished: boolean;
  /** Niveau manette 0-3 (notes perso), null si non annoté. */
  pad: number | null;
  genre: string | null;
  /** Modes : S solo, L coop canapé, O coop en ligne, P versus canapé, V versus en ligne. */
  modes: string | null;
  /** Durée : C < 10 h, M 10-30 h, L 30 h et +, I sans fin. */
  duration: "C" | "M" | "L" | "I" | null;
  /** Accroche perso (« Pourquoi y jouer »). */
  pitch: string | null;
  stores: string;
  installed: boolean;
  /** Temps de jeu cumulé, en secondes. */
  playtime: number;
  steamAppId: string | null;
  epicAppName: string | null;
  /** Dernière partie (secondes depuis 1970), null si inconnue. */
  lastPlayed: number | null;
}
