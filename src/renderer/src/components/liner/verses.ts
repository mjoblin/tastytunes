import type { SyncedLine } from "@shared/lrc";

/**
 * A SONG'S WORDS IN THEIR VERSES (0.19.0), for the Track tab's lyrics. LRCLIB's timed words are one
 * line after another, a break in them a timed line with no words; its plain words, which come with
 * them, have the blank lines between the verses. Read together, they give six in seven songs their
 * verses. Nothing is guessed from the pauses: a longer one is the space between verses only two
 * times in three.
 */
export interface LyricRow {
  /** Its place among the lines as they came, which is what the sung line is counted in. */
  line: number;
  /** When it is sung, for timed words. */
  t: number | null;
  /** No words: the music alone, for long enough to say so. */
  text: string;
  /** It begins a verse. */
  verse: boolean;
}

/** A pause this long is the music's own row; a shorter one is only the space between two verses. */
const MUSIC_SECS = 8;
/** How far on a plain line is looked for among the timed ones, which now and then have one more. */
const LOOK_AHEAD = 4;

const bare = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** Which timed lines begin a verse in the plain words, both lists running the same way. */
function versesOf(plain: string, sung: { text: string }[]): Set<number> {
  const starts = new Set<number>();
  let from = 0;
  let after = false;
  for (const line of plain.trim().split(/\r?\n/)) {
    if (!line.trim()) {
      after = true;
      continue;
    }
    const words = bare(line);
    const at = sung.slice(from, from + LOOK_AHEAD).findIndex((s) => bare(s.text) === words);
    if (at >= 0) {
      if (after) starts.add(from + at);
      from += at + 1;
    }
    // a verse whose first line isn't among the timed ones is left unmarked, not marked a line late
    after = false;
  }
  return starts;
}

export function lyricRows(plain: string | null, synced: SyncedLine[] | null): LyricRow[] {
  const rows: LyricRow[] = [];
  let verse = true;
  if (!synced?.length) {
    (plain?.trim() ? plain.trim().split(/\r?\n/) : []).forEach((raw, line) => {
      const text = raw.trim();
      if (text) rows.push({ line, t: null, text, verse });
      verse = !text;
    });
    return rows;
  }
  const starts = versesOf(
    plain ?? "",
    synced.filter((l) => l.text),
  );
  let word = 0;
  synced.forEach(({ t, text }, line) => {
    if (text) {
      const begins = starts.has(word++);
      rows.push({ line, t, text, verse: verse || begins });
      verse = false;
      return;
    }
    const next = synced[line + 1];
    if (next && next.t - t >= MUSIC_SECS) rows.push({ line, t, text: "", verse: true });
    verse = true;
  });
  return rows;
}

/** The row the song has reached, for the line `useLyrics` counts, and whether it is still being
 *  sung: in the space after a verse, and after the last line, none is. */
export function sungRow(rows: LyricRow[], line: number): { at: number; sung: boolean } {
  const at = rows.findLastIndex((r) => r.line <= line);
  return { at, sung: at >= 0 && rows[at].line === line };
}

/** Where the second of two columns begins: at the verse that leaves them nearest in length, the
 *  first the longer where it is a tie; words with no verses marked are halved. The music's own row
 *  never heads a column, where it would sit alone over nothing. */
export function secondColumn(rows: LyricRow[]): number {
  let best = Math.ceil(rows.length / 2);
  let off = Number.POSITIVE_INFINITY;
  rows.forEach((r, i) => {
    if (i === 0 || !r.verse || !r.text) return;
    const by = Math.abs(rows.length - 2 * i);
    if (by <= off) [best, off] = [i, by];
  });
  return best;
}
