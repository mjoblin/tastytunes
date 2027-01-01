/**
 * A ROW MOVED BY ITS GRIP (0.20.0, display/useRowOrder): the sums of it, for rows of one height in a
 * list that scrolls. Where a finger has a row, how fast the list goes by under it at an end, and what
 * a move is to the app: the row, and the one it was let go beside.
 */
type RowId = number;
type Row = Readonly<{ id: RowId }>;

/** A row put just below another, or just above it. */
export interface RowMove {
  id: RowId;
  beside: RowId;
  below: boolean;
}

/** The place a row taken `dy` pixels from its own is over, of `count`: the next one's once it covers
 *  half of it. */
export const placeOver = (from: number, dy: number, step: number, count: number): number =>
  Math.max(0, Math.min(count - 1, from + Math.round(dy / step)));

/** How far a row steps aside for one from `from` held over `to`: one row up, one down, or not. */
export const stepsAside = (i: number, from: number, to: number): -1 | 0 | 1 =>
  i > from && i <= to ? -1 : i < from && i >= to ? 1 : 0;

/** How near an end of the list a finger brings it along, and the fastest it goes there, in px a
 *  second. */
export const EDGE_PX = 72;
export const EDGE_SPEED = 900;

/** How fast the list goes by under a finger at `y`, below zero for up: faster the nearer the end, and
 *  only the way the finger has gone, so a row taken up at an end doesn't set off by itself. */
export function edgeSpeed(y: number, top: number, bottom: number, gone: number): number {
  const into =
    gone < 0 ? (top + EDGE_PX - y) / EDGE_PX : gone > 0 ? (y - bottom + EDGE_PX) / EDGE_PX : 0;
  return Math.sign(gone) * Math.min(1, Math.max(0, into)) ** 2 * EDGE_SPEED;
}

/** How far past the list's side a finger puts its row back, how near the screen's own edge where
 *  there is no such room beside it, and how much further in it has to come to take the row again (so
 *  a finger at the line doesn't have it come and go). */
export const OUT_PX = 40;
export const RIM_PX = 6;
export const AGAIN_PX = 16;

/** Whether a finger at `x` is off the list's side, `was` it there already. */
export function offSide(
  x: number,
  left: number,
  right: number,
  screen: number,
  was: boolean,
): boolean {
  const more = was ? AGAIN_PX : 0;
  return (
    x < Math.max(left - OUT_PX, RIM_PX) + more ||
    x > Math.min(right + OUT_PX, screen - RIM_PX) - more
  );
}

/** The rows with the one at `from` in place `to`. */
export function movedTo<T>(rows: readonly T[], from: number, to: number): T[] {
  const next = [...rows];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** What the app is asked for a row let go at `to`: beside the nearest row over it there that the
 *  queue still has, else the nearest under it. Null for one not moved, or gone itself. */
export function moveFor(
  rows: readonly Row[],
  from: number,
  to: number,
  there: ReadonlySet<RowId>,
): RowMove | null {
  const { id } = rows[from];
  if (from === to || !there.has(id)) return null;
  const next = movedTo(rows, from, to);
  const over = next.slice(0, to).findLast((r) => there.has(r.id));
  if (over) return { id, beside: over.id, below: true };
  const under = next.slice(to + 1).find((r) => there.has(r.id));
  return under ? { id, beside: under.id, below: false } : null;
}

/** The rows as the moves asked for leave them, before the app says they are so. One whose row or
 *  neighbor has gone changes nothing. */
export function withMoves<T extends Row>(
  rows: readonly T[],
  moves: readonly RowMove[],
): readonly T[] {
  return moves.reduce<readonly T[]>((list, { id, beside, below }) => {
    const row = list.find((r) => r.id === id);
    const rest = list.filter((r) => r.id !== id);
    const at = rest.findIndex((r) => r.id === beside);
    if (!row || at < 0) return list;
    rest.splice(at + (below ? 1 : 0), 0, row);
    return rest;
  }, rows);
}

export const sameOrder = (a: readonly Row[], b: readonly Row[]): boolean =>
  a.length === b.length && a.every((r, i) => r.id === b[i].id);
