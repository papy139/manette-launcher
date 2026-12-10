export function moveInRow(i: number, count: number, dir: -1 | 1, loop = false): number | null {
  const n = i + dir;
  if (n >= 0 && n < count) return n;
  return loop && count > 0 ? ((n % count) + count) % count : null;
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

export const lineMove = (selector: string, from: number, dir: 1 | -1): number | null => {
  const boxes = [...document.querySelectorAll(selector)].map((e) => e.getBoundingClientRect());
  const r = boxes[from];
  if (!r) return null;
  const next = boxes.map((b, i) => [b, i] as const).filter(([b]) => (dir > 0 ? b.top >= r.bottom - 2 : b.bottom <= r.top + 2));
  if (!next.length) return null;
  const line = dir > 0 ? Math.min(...next.map(([b]) => b.top)) : Math.max(...next.map(([b]) => b.top));
  const mid = (b: DOMRect) => b.left + b.width / 2;
  return next.filter(([b]) => Math.abs(b.top - line) < 4).reduce((a, c) => (Math.abs(mid(c[0]) - mid(r)) < Math.abs(mid(a[0]) - mid(r)) ? c : a))[1];
};
