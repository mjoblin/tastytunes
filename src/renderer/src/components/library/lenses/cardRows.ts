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
