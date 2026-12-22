/**
 * A ROW OF COVERS THAT FITS ANY DISCOGRAPHY (0.18.0, components/liner/AlbumRun). One cover is open,
 * larger than the rest. While the others fit beside it they are whole; past that they keep their
 * height and narrow to spines, records on a shelf, the ones beside the open cover leaning out of
 * the shelf. Sharing the row evenly had made every cover of a long discography a dot.
 *
 * What is pointed at is what opens, and the open cover stays under the pointer: opening one moves
 * the others, so the spine under a pointer that has moved since isn't the one that was there. A
 * pointer's first spine is its anchor, and from there each side of the row is walked evenly to its
 * end (`walked`), the open cover laid where the pointer is (`under`).
 */

/** The open cover's side, and a whole or a closed one's height. */
export const OPEN_PX = 72;
export const REST_PX = 44;
/** The row's height over the covers' feet. */
export const ROW_PX = OPEN_PX;
const WHOLE_GAP = 6;
/** The covers beside the open one, nearest first: how wide and how tall each leans out. */
const LEAN = [
  { w: 40, h: 60 },
  { w: 26, h: 52 },
  { w: 16, h: 47 },
] as const;
/** How far inside the open cover's edge the pointer is kept. */
const EDGE_PX = 2;

export interface CoverBox {
  x: number;
  w: number;
  h: number;
}

export interface LaidCovers {
  /** Every cover drawn whole: nothing had to narrow. */
  whole: boolean;
  covers: CoverBox[];
  /** Where the last cover ends. */
  extent: number;
}

const between = (n: number, low: number, high: number): number => Math.max(low, Math.min(high, n));

/** The s from `low` to `high` at which `total`, rising with s, comes to `room`. */
function solve(total: (s: number) => number, room: number, low: number, high: number): number {
  let [a, b] = [low, high];
  for (let k = 0; k < 40; k++) {
    const mid = (a + b) / 2;
    if (total(mid) > room) b = mid;
    else a = mid;
  }
  return a;
}

/** What the covers leaning out on a side of `count` take beyond a spine of width s. */
const leaning = (count: number, s: number): number =>
  LEAN.slice(0, count).reduce((sum, l) => sum + Math.max(0, l.w - s), 0);

/** How `room` px (gaps not in it) is shared by covers on one side of the open one or on both, by
 *  each side's count: a spine's width `s`, never under `least`, and how far (`out`, 0 to 1) the
 *  nearest lean out, which gives way first where there isn't room for both. */
function shared(counts: readonly number[], room: number, least: number): Share {
  const count = counts.reduce((a, b) => a + b, 0);
  const lean = (w: number): number => counts.reduce((sum, c) => sum + leaning(c, w), 0);
  const even = room / count;
  const low = Math.min(even, least);
  const out = lean(low) > 0 ? Math.min(1, (room - count * low) / lean(low)) : 1;
  return { s: out < 1 ? low : solve((w) => count * w + lean(w), room, low, even), out };
}
type Share = { s: number; out: number };

/** One side of the open cover, nearest first. */
function side(count: number, room: number, least: number): Array<{ w: number; h: number }> {
  if (count === 0) return [];
  const { s, out } = shared([count], room, least);
  return Array.from({ length: count }, (_, d) => {
    const near = LEAN[d];
    if (!near) return { w: s, h: REST_PX };
    return { w: s + out * Math.max(0, near.w - s), h: REST_PX + out * (near.h - REST_PX) };
  });
}

/** `count` covers in a row `width` wide with the one at `open` open; `under`: where along the row a
 *  pointer is, kept on the open cover. */
export function layCovers(
  count: number,
  width: number,
  open: number,
  under: number | null = null,
): LaidCovers {
  const wholeWidth = count * REST_PX + (count - 1) * WHOLE_GAP + OPEN_PX - REST_PX;
  if (count < 2 || wholeWidth <= width) {
    let x = 0;
    const covers = Array.from({ length: count }, (_, i) => {
      const px = i === open ? OPEN_PX : REST_PX;
      const box = { x, w: px, h: px };
      x += px + WHOLE_GAP;
      return box;
    });
    return { whole: true, covers, extent: Math.max(0, x - WHOLE_GAP) };
  }
  const left = open;
  const right = count - 1 - open;
  const pitch = (width - OPEN_PX) / (count - 1);
  const gap = pitch >= 30 ? 5 : pitch >= 14 ? 3 : pitch >= 5 ? 2 : pitch >= 2 ? 1 : 0;
  const room = width - OPEN_PX - (count - 1) * gap;
  const least = room / (count - 1) / 2;
  // where the open cover stands with every spine alike, then moved to be under the pointer, each
  // side left at least a pixel a cover
  const { s, out } = shared([left, right], room, least);
  const alike = left * (s + gap) + out * leaning(left, s);
  const wanted =
    under == null ? alike : between(alike, under - OPEN_PX + EDGE_PX, Math.max(0, under - EDGE_PX));
  const slim = gap + Math.min(1, least);
  const start = between(wanted, left * slim, width - OPEN_PX - right * slim);
  const before = side(left, start - left * gap, least).reverse();
  const after = side(right, width - OPEN_PX - start - right * gap, least);
  let x = 0;
  const covers = [...before, { w: OPEN_PX, h: OPEN_PX }, ...after].map((c) => {
    const box = { x, ...c };
    x += c.w + gap;
    return box;
  });
  return { whole: false, covers, extent: width };
}

/** Where a pointer has walked to at `x`, having first pointed at the cover `from.i` at `from.x`:
 *  each side of there walked evenly, so both ends of the row are reached. */
export function walked(
  from: { x: number; i: number },
  x: number,
  count: number,
  width: number,
): number {
  const before = from.x > 0 ? (from.i + 0.5) * Math.min(0, x / from.x - 1) : 0;
  const after =
    from.x < width ? (count - 0.5 - from.i) * Math.max(0, (x - from.x) / (width - from.x)) : 0;
  return between(Math.round(from.i + before + after), 0, count - 1);
}

/** Whether a finger's tap on the cover at `i` goes to its album: any whole one, and among spines only
 *  the open one, whose title is the one shown. A tap on another only opens it in the row, so a
 *  slice is never gone to unseen. */
export const tapGoes = (whole: boolean, i: number | null, open: number): boolean =>
  i != null && (whole || i === open);

/** The cover at `x`, a gap going to the one before it, and past either end the one at that end: a
 *  finger slides on past the row, and a row it left behind would stop short of its last album. */
export function coverAt(laid: LaidCovers, x: number): number {
  const next = laid.covers.findIndex((c) => c.x > x);
  return next < 0 ? laid.covers.length - 1 : Math.max(0, next - 1);
}
