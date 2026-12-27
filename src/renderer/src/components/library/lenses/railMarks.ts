/**
 * THE MARKS A FINGER'S A-Z RAIL SHOWS WHERE IT IS SHORT (0.18.0, a phone on its side): every
 * letter where each has a finger's row, else as a phone's own lists do, the first and the last
 * letters and every other mark between a dot standing for the letters around it. Each mark keeps
 * the letter it lands on, so a tap on a dot still jumps, and a finger sliding down the rail is
 * read by where it is along the whole alphabet (AzRail), every letter in reach.
 */

export interface RailMark {
  /** The letter a tap on this mark jumps to. */
  letter: string;
  /** Shown as a dot, standing for the letters around it. */
  dot: boolean;
}

/** The marks for a rail with room for `fit` of them. */
export function railMarks(letters: readonly string[], fit: number): RailMark[] {
  const n = letters.length;
  // (three letters or fewer are always shown whole)
  if (n <= Math.max(fit, 3)) return letters.map((letter) => ({ letter, dot: false }));
  // an odd count, so the marks run letter, dot, letter … and end on the last letter; three at
  // the least (the first, a dot, the last)
  let m = Math.max(3, Math.min(fit, n));
  if (m % 2 === 0) m -= 1;
  return Array.from({ length: m }, (_, i) => ({
    letter: letters[Math.round((i * (n - 1)) / (m - 1))],
    dot: i % 2 === 1,
  }));
}

/** The letter a finger is over, by where it is along the marks (0 at the first's top, 1 at the
 *  last's foot), across the whole alphabet. */
export function letterAlong(letters: readonly string[], share: number): string | undefined {
  if (letters.length === 0) return undefined;
  const at = Math.floor(Math.min(Math.max(share, 0), 0.9999) * letters.length);
  return letters[at];
}

/** The mark to light for the letter the list's top is at: its own, else the last mark before it. */
export function litMark(
  marks: readonly RailMark[],
  letters: readonly string[],
  current: string | null,
): number {
  if (current == null) return -1;
  const at = letters.indexOf(current);
  if (at < 0) return -1;
  let lit = -1;
  marks.forEach((m, i) => {
    if (letters.indexOf(m.letter) <= at) lit = i;
  });
  return lit;
}

/** A letter pressed on the rail, and the card at the grid's top once its jump had landed. */
export interface PressedLetter {
  letter: string;
  top: number;
}

/** The letter to light for the card at the grid's top: the one pressed for as long as the grid
 *  stands where its press landed, else the top card's own. A letter begins partway along a row more
 *  often than not, so the row a press lands on opens with the letter before's last cards, and the
 *  letter above the finger lit; and the last letters' rows can't reach the top at all. */
export function letterAtTop(
  starts: ReadonlyMap<string, number>,
  top: number,
  pressed: PressedLetter | null,
): string | null {
  if (pressed?.top === top && starts.has(pressed.letter)) return pressed.letter;
  let letter: string | null = null;
  for (const [l, at] of starts) if (at <= top) letter = l;
  return letter;
}
