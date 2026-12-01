export function moveInRow(i: number, count: number, dir: -1 | 1): number | null {
  const n = i + dir;
  return n < 0 || n >= count ? null : n;
}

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

export function visibleRange(sel: number, cols: number, total: number, rowsVisible: number, fullRows = 2): { from: number; to: number; firstRow: number } {
  const firstRow = Math.max(0, Math.floor(sel / cols) - (fullRows >= 2 ? 1 : 0));
  return {
    from: Math.max(0, (firstRow - 1) * cols),
    to: Math.min(total, (firstRow + rowsVisible + 1) * cols),
    firstRow,
  };
}
