/**
 * Navigation à la croix, en fonctions pures (testées dans nav.test.ts).
 * `null` veut dire « on bute contre un bord » : l'écran joue alors le son et le petit rebond.
 */

/** Déplacement dans une rangée horizontale de `count` éléments. */
export function moveInRow(i: number, count: number, dir: -1 | 1): number | null {
  const n = i + dir;
  return n < 0 || n >= count ? null : n;
}

/**
 * Déplacement dans une grille de `count` éléments sur `cols` colonnes.
 * Monter depuis la 1re rangée renvoie "out-up" (on passe aux filtres au-dessus).
 * Descendre vers une rangée incomplète mène au dernier élément.
 */
export function moveInGrid(i: number, count: number, cols: number, a: "up" | "down" | "left" | "right"): number | "out-up" | null {
  const last = count - 1;
  const row = Math.floor(i / cols);
  switch (a) {
    case "left":
      return i % cols === 0 ? null : i - 1;
    case "right":
      return i % cols === cols - 1 || i === last ? null : i + 1;
    case "up":
      return row === 0 ? "out-up" : i - cols;
    case "down":
      if (i + cols <= last) return i + cols;
      return row < Math.floor(last / cols) ? last : null;
  }
}

/**
 * Grille virtualisée : quels éléments créer pour afficher la sélection `sel`.
 * La rangée sélectionnée reste en 2e position à l'écran (firstRow = rangée du haut) s'il y a
 * la place d'afficher 2 rangées entières (`fullRows`), sinon en haut, pour ne jamais être coupée.
 * On crée les rangées visibles plus une au-dessus et une en dessous (pour les animations).
 */
export function visibleRange(sel: number, cols: number, total: number, rowsVisible: number, fullRows = 2): { from: number; to: number; firstRow: number } {
  const firstRow = Math.max(0, Math.floor(sel / cols) - (fullRows >= 2 ? 1 : 0));
  return {
    from: Math.max(0, (firstRow - 1) * cols),
    to: Math.min(total, (firstRow + rowsVisible + 1) * cols),
    firstRow,
  };
}
