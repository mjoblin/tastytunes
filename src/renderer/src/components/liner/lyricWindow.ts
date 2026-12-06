/** The following lyrics' window in lines, and where the sung line sits in it (a third of the way
 *  down): components/liner/LyricsFollowing. */
export const SHOWN = 6;
export const SUNG_AT = 2;

/**
 * Which line heads the window while line `at` is sung, and which of its edges fade: an edge fades
 * only where lines go on past it, so the first line is never faded at the top nor the last at the
 * foot (the song's start and its end need no hint of more).
 */
export function lyricWindow(
  at: number,
  count: number,
): { top: number; fadeTop: boolean; fadeFoot: boolean } {
  const top = Math.max(0, at - SUNG_AT);
  return { top, fadeTop: top > 0, fadeFoot: top + SHOWN < count };
}
