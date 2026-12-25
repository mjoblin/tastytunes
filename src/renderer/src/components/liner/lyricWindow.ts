/** A line of lyrics on the Track tab, and the space before a verse, in pixels
 *  (components/liner/TrackLyrics). */
export const LINE_PX = 26;
export const VERSE_GAP = 17;
/** The following lyrics' window in lines, and how many of them stand over the sung one. */
export const SHOWN = 6;
const SUNG_AT = 2;

/** Its height, and the most that stands over the sung line in it: its lines over, a verse's space
 *  among them. */
export const WINDOW_PX = SHOWN * LINE_PX;
const OVER_PX = SUNG_AT * LINE_PX + VERSE_GAP;

/**
 * How far the lines have moved up under the window while row `at` is sung, and which of its edges
 * fade: an edge fades only where lines go on past it, so the first line is never faded at the top
 * nor the last at the foot (the song's start and its end need no hint of more). `tops` are where the
 * rows' words begin and `foot` where the last one's end, as drawn: a long line takes two rows. The
 * window opens on a whole line, and at the song's end stays full.
 */
export function lyricWindow(
  tops: number[],
  foot: number,
  at: number,
): { offset: number; fadeTop: boolean; fadeFoot: boolean } {
  const sung = tops[Math.max(at, 0)] ?? 0;
  const first = tops.find((top) => top >= sung - OVER_PX) ?? 0;
  const offset = Math.max(0, Math.min(first, foot - WINDOW_PX));
  return { offset, fadeTop: offset > 0, fadeFoot: offset + WINDOW_PX < foot };
}
