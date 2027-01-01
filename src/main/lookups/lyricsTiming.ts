import { parseLrc } from "@shared/lrc";

/**
 * WHETHER A SONG'S LINE TIMES WERE MADE FOR ANOTHER RECORDING OF IT (0.20.0). LRCLIB takes a record
 * under whatever album and length it is sent with, so a live take can carry the studio one's times to
 * the tenth of a second, and the wrong line lights from its first bar. Nothing in one record says so.
 * Two things together do:
 *
 * - the track plays on a good while after its last line, which a longer take under a shorter one's
 *   times always does (and an ordinary song with a long ending does too);
 * - the very same times stand on shorter recordings of the song, all of about one length, on at least
 *   as many records as at this one's.
 *
 * More than one of those shorter ones: an album's take and its own radio edit share their opening, so
 * a lone edit says nothing. The words stay the song's own either way; only the times go.
 */

/** A length this far off is a different recording, whose times would drift. */
export const SYNC_TOLERANCE_SECS = 10;
const LONG_ENDING_SECS = 45;
/** Clearly shorter: past the tolerance, and past what two pressings of one recording differ by. */
const SHORTER_SECS = 15;
/** Records of one recording give its length to within a few seconds. */
const ONE_LENGTH_SECS = 5;
const SAME_TIME_SECS = 0.6;

export interface TimedRecord {
  duration?: number | null;
  syncedLyrics?: string | null;
}

const timesOf = (synced: string): number[] => parseLrc(synced).map((l) => l.t);
const sameTimes = (a: number[], b: number[]): boolean =>
  a.length === b.length && a.every((t, i) => Math.abs(t - b[i]) < SAME_TIME_SECS);

/** Whether a track of `secs` plays on long enough after its last line for its times to be asked
 *  about at all: most songs' don't, so most are never searched for a second time. */
export function endsEarly(synced: string, secs: number | null): boolean {
  const last = timesOf(synced).at(-1);
  return secs != null && last != null && secs - last > LONG_ENDING_SECS;
}

/** The note above, for a track of `secs`, by the song's other records. */
export function borrowedTimes(
  synced: string,
  secs: number | null,
  records: readonly TimedRecord[],
): boolean {
  if (secs == null || !endsEarly(synced, secs)) return false;
  const times = timesOf(synced);
  const lengths = records.flatMap((r) =>
    r.duration && r.syncedLyrics && sameTimes(timesOf(r.syncedLyrics), times) ? [r.duration] : [],
  );
  const here = lengths.filter((d) => Math.abs(d - secs) <= SYNC_TOLERANCE_SECS).length;
  const shorter = lengths.filter((d) => d < secs - SHORTER_SECS);
  const most = Math.max(
    0,
    ...shorter.map((d) => shorter.filter((e) => Math.abs(e - d) <= ONE_LENGTH_SECS).length),
  );
  return most > 1 && most >= here;
}

/**
 * A SONG'S LINE TIMES THAT RUN LATE OR EARLY THROUGHOUT (0.20.0). One record can be timed a couple of
 * seconds behind the song, every line by the same. Nothing in the record says so, but the song's
 * other records do: where more of them, each timed on its own, agree with one another than with it,
 * it is moved to where they put the same words. Its own lines are kept, since another record can
 * leave out the opening.
 *
 * - Only records of the same length count, and only ones a steady while apart from the first line to
 *   the last: another take's times drift.
 * - LRCLIB holds one timing under many albums. That is one voice, however many, and this record's own
 *   is one too.
 */
const OFF_FROM_SECS = 1;
/** Two timings of one line agree within this. */
const AGREE_SECS = 0.7;
/** Two records whose lines all stand this close are one timing uploaded twice. */
const ONE_TIMING_SECS = 0.25;
/** Fewer lines than this in common say nothing. */
const COMMON_LINES = 6;

const middle = (ns: readonly number[]): number => {
  const sorted = [...ns].sort((a, b) => a - b);
  const at = sorted.length >> 1;
  return sorted.length % 2 ? sorted[at] : (sorted[at - 1] + sorted[at]) / 2;
};

/** Each line's first time by its words, letters and digits alone. */
function linesBy(synced: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of parseLrc(synced)) {
    const words = l.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
    if (words && !out.has(words)) out.set(words, l.t);
  }
  return out;
}

/** Whether a record has lines enough for its times to be held to the others' at all. */
export const comparable = (synced: string): boolean => linesBy(synced).size >= COMMON_LINES;

/** How far to move the times of a track of `secs`, in seconds (before zero is earlier): 0 where its
 *  other records don't say, or say it is right. */
export function steadyShift(
  synced: string,
  secs: number | null,
  records: readonly TimedRecord[],
): number {
  if (secs == null) return 0;
  const mine = linesBy(synced);
  const voices: Array<{ gaps: Map<string, number>; off: number }> = [];
  for (const r of records) {
    if (!r.syncedLyrics || !r.duration || Math.abs(r.duration - secs) > ONE_LENGTH_SECS) continue;
    const theirs = linesBy(r.syncedLyrics);
    const gaps = new Map<string, number>();
    for (const [words, t] of mine) {
      const there = theirs.get(words);
      if (there != null) gaps.set(words, there - t);
    }
    if (gaps.size < COMMON_LINES) continue;
    const all = [...gaps.values()];
    // this very timing, under another album
    if (all.every((g) => Math.abs(g) <= ONE_TIMING_SECS)) continue;
    const off = middle(all);
    const near = all.filter((g) => Math.abs(g - off) <= AGREE_SECS).length;
    if (near < all.length * 0.7) continue;
    const end = Math.min(5, all.length >> 1);
    if (Math.abs(middle(all.slice(0, end)) - middle(all.slice(-end))) > AGREE_SECS) continue;
    const heard = voices.some((v) => {
      const both = [...gaps].filter(([words]) => v.gaps.has(words));
      return (
        both.length >= COMMON_LINES &&
        both.every(([words, g]) => Math.abs(g - (v.gaps.get(words) ?? 0)) <= ONE_TIMING_SECS)
      );
    });
    if (!heard) voices.push({ gaps, off });
  }
  if (voices.length < 2) return 0;
  const off = middle(voices.map((v) => v.off));
  const agree = voices.filter((v) => Math.abs(v.off - off) <= AGREE_SECS).length;
  // this record is a voice of its own, for the times it has: more must say otherwise than don't
  return Math.abs(off) >= OFF_FROM_SECS && agree >= 2 && agree > voices.length - agree + 1
    ? Math.round(off * 100) / 100
    : 0;
}

/** Synced lyrics with every line's time moved by `by` seconds, none before the song starts. */
export const movedBy = (synced: string, by: number): string =>
  by === 0
    ? synced
    : synced.replace(/\[(\d+):(\d+(?:\.\d+)?)\]/g, (_tag, m: string, s: string) => {
        const t = Math.max(0, Math.round((Number(m) * 60 + Number(s) + by) * 100));
        const whole = Math.floor(t / 6000);
        return `[${String(whole).padStart(2, "0")}:${((t % 6000) / 100).toFixed(2).padStart(5, "0")}]`;
      });
