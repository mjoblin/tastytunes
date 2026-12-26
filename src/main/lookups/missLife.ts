/**
 * HOW LONG A NAME-SEARCHED MISS STANDS (0.18.0-rc.4): a lookup that searched by name and found
 * nothing is asked again after this long. A new release reaches MusicBrainz, and its cover the
 * Cover Art Archive, days after it reaches the radio or a streaming service, so a single played on
 * its release day had kept a blank cover and no album notes for good. One life for every such
 * miss: a radio song's cover (radioCover), an album's notes (albumInfo) and its cover (coverArt),
 * and since 0.20.0 a track's credits (trackInfo), a song's words (lyrics) and an artist someone
 * looks up (artistInfo; the pass that fetches photos ahead goes by the nobodies it knows). An
 * answer found stands as before; a miss of an id (no such release group) is no name search and
 * stands too.
 */
export const MISS_LIFE_MS = 3 * 24 * 60 * 60 * 1000;

/** Whether a miss settled at `at` still stands: within its life. One kept before misses had a
 *  date (none, or 0) does not, so it is asked again. */
export function missStands(at: number | null | undefined, now = Date.now()): boolean {
  return at != null && at > 0 && now - at < MISS_LIFE_MS;
}

/** What a cache of name searches says under `key` without asking anyone: the answer; null for a
 *  miss within its life; undefined when nothing stands. */
export function standingIn<T>(
  cache: {
    get(key: string): T | null | undefined;
    missAt(key: string): number | undefined;
  },
  key: string,
): T | null | undefined {
  const hit = cache.get(key);
  if (hit !== null) return hit;
  return missStands(cache.missAt(key)) ? null : undefined;
}
