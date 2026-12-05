/**
 * A CARD GRID'S ROWS WITH A BREAK (0.18.0, lenses/SortBreak): `count` cards, `cols` to a row, and
 * where an order's known part ends (`breakAt`) the card there starts a fresh row, the row a heading
 * sits over. Without a break, rows of `cols` from the first card, as the grid always had.
 */
export interface CardRows {
  /** How many rows. */
  rows: number;
  /** The first card of row `r`, and one past its last. */
  rowStart(r: number): number;
  rowEnd(r: number): number;
  /** The row card `i` is in. */
  rowOf(i: number): number;
  /** The row the break heads, or null. */
  headedRow: number | null;
}

export function cardRows(count: number, cols: number, breakAt: number | null): CardRows {
  const before = breakAt != null && breakAt > 0 && breakAt < count ? breakAt : null;
  const headRows = before != null ? Math.ceil(before / cols) : 0;
  return {
    rows: before != null ? headRows + Math.ceil((count - before) / cols) : Math.ceil(count / cols),
    rowStart: (r) => (before == null || r < headRows ? r * cols : before + (r - headRows) * cols),
    rowEnd: (r) =>
      before == null
        ? Math.min((r + 1) * cols, count)
        : r < headRows
          ? Math.min((r + 1) * cols, before)
          : Math.min(before + (r - headRows + 1) * cols, count),
    rowOf: (i) =>
      before == null || i < before
        ? Math.floor(i / cols)
        : headRows + Math.floor((i - before) / cols),
    headedRow: before != null ? headRows : null,
  };
}

/**
 * AN ARROW'S STEP THROUGH A GRID WITH A BREAK (0.18.0): Up and Down to the card in the same column
 * of the row above or below (or that row's last, where it is shorter), Left and Right to the
 * neighbouring card, Home and End to the ends; null for any other key. Stepping by the column count
 * crossed the break a column off (the row before it ends early): down from the second card it
 * landed on the first under the heading.
 */
export function stepInRows(key: string, at: number, count: number, g: CardRows): number | null {
  if (count === 0) return null;
  const i = Math.max(0, Math.min(count - 1, at));
  const r = g.rowOf(i);
  const column = i - g.rowStart(r);
  const into = (row: number): number => Math.min(g.rowStart(row) + column, g.rowEnd(row) - 1);
  switch (key) {
    case "ArrowDown":
      return r + 1 < g.rows ? into(r + 1) : count - 1;
    case "ArrowUp":
      return r > 0 ? into(r - 1) : 0;
    case "ArrowRight":
      return Math.min(count - 1, i + 1);
    case "ArrowLeft":
      return Math.max(0, i - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
