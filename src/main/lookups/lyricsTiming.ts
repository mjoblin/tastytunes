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
