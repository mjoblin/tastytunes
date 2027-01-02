// LRCLIB lyrics lookup (lrclib.net) — keyless; they ask for an identifying
// User-Agent (which is why this lives in the main process: renderer fetch can't
// set one) and a gentle pace (lookups/askService). Results are cached per track in a bounded
// disk-persisted LRU (diskCache.ts) — including DEFINITIVE misses ("LRCLIB
// answered: no lyrics"), which stand a few days (missLife.ts: LRCLIB gains a
// new song's words after its release) — but transient failures (unreachable, timeout, 5xx)
// are never cached, so the next request retries cleanly. Such a failure is said
// as "unreachable", never as "no lyrics": the window asks again, where a null
// read as a miss left "No lyrics found" on a track until the line was toggled
// off and on. `force` bypasses the cache read for a
// user-driven refresh; its fresh answer overwrites the entry.
import type { LyricsQuery, LyricsResult } from "@shared/model";
import { askService } from "./askService";
import { DiskCache } from "./diskCache";
import { filedTitle } from "@shared/versionNotes";
import { songVerdict, type SongVerdict } from "./lyricsMatch";
import {
  borrowedTimes,
  comparable,
  endsEarly,
  movedBy,
  steadyShift,
  SYNC_TOLERANCE_SECS,
} from "./lyricsTiming";
import { standingIn } from "./missLife";

// TASTYTUNES_LYRICS_URL lets test harnesses point lookups at a local server.
const BASE = process.env["TASTYTUNES_LYRICS_URL"] ?? "https://lrclib.net/api";
const CACHE_MAX = 500;

// Generation 2: v1 predates the plain-only-/get synced upgrade below, so its
// entries can hold plain-only results for tracks whose synced record was one
// search away. A cache is a cache — start clean rather than serve those
// until LRU turnover (the v1 file goes with the other retired ones, retiredFiles).
// Its version 2 (0.20.0): the ones before can hold another song's words, taken from the search by
// their length alone, and nothing in them says which. Each is asked for again when its song plays.
// Version 3 (0.20.0): the ones before can hold another recording's line times (lyricsTiming).
// Version 4 (0.20.0): the ones before can run a couple of seconds late all through (lyricsTiming).
const cache = new DiskCache<LyricsResult>("lyrics2", CACHE_MAX, 4);
/** The longest a song's found lyrics wait for the search that checks their times. */
const CHECK_WAIT_MS = 5_000;
// One request per track at a time: the lyric line, the panel, display mode and a scene's feed
// each ask for the playing track, and each retries a failure, so they share one answer.
const asking = new Map<string, Promise<LyricsResult | null | "unreachable">>();

interface ApiRecord {
  trackName?: string;
  artistName?: string;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  instrumental: boolean;
  duration?: number;
}

/** ok = an answer; missing = authoritative 404; error = we never really asked. */
type Fetched = { kind: "ok"; body: unknown } | { kind: "missing" } | { kind: "error" };

async function getJson(url: string, waitMs = 10_000): Promise<Fetched> {
  try {
    const got = await askService<Fetched>(
      "lrclib",
      url,
      () => ({ headers: { accept: "application/json" }, signal: AbortSignal.timeout(waitMs) }),
      async (res) => {
        if (res.status === 404) return { kind: "missing" };
        if (!res.ok) return { kind: "error" };
        return { kind: "ok", body: await res.json() };
      },
    );
    return got ?? { kind: "error" };
  } catch {
    return { kind: "error" };
  }
}

const lyricsKey = (q: LyricsQuery): string =>
  [q.artist, q.title, q.album ?? "", q.duration ?? ""].join("|").toLowerCase();

/** The cache's answer without asking anyone: the lyrics, null for LRCLIB's settled none, or
 *  undefined when nothing is known (an export without fill reads only this). */
export function cachedLyrics(q: LyricsQuery): LyricsResult | null | undefined {
  return standingIn(cache, lyricsKey(q));
}

export function fetchLyrics(
  q: LyricsQuery,
  force = false,
): Promise<LyricsResult | null | "unreachable"> {
  const key = lyricsKey(q);
  const pending = force ? undefined : asking.get(key);
  if (pending) return pending;
  const run = lookUp(key, q, force).finally(() => {
    if (asking.get(key) === run) asking.delete(key);
  });
  asking.set(key, run);
  return run;
}

async function lookUp(
  key: string,
  q: LyricsQuery,
  force: boolean,
): Promise<LyricsResult | null | "unreachable"> {
  const kept = force ? undefined : standingIn(cache, key);
  if (kept !== undefined) return kept;

  let result: LyricsResult | null = null;
  // Only a conclusion built purely from real answers goes into the cache.
  let definitive = true;

  const exact = new URLSearchParams({ artist_name: q.artist, track_name: q.title });
  if (q.album) exact.set("album_name", q.album);
  if (q.duration != null) exact.set("duration", String(Math.round(q.duration)));
  const got = await getJson(`${BASE}/get?${exact.toString()}`);

  let rec: ApiRecord | null = got.kind === "ok" ? (got.body as ApiRecord) : null;
  if (got.kind === "error") definitive = false;

  let syncTrusted = true;
  // The exact hit only SEEDS the answer: LRCLIB's /get fuzzy-matches, and a
  // plain-only exact record can sit one search away from synced records of
  // the same recording (live-hit 2026-07-21: Keane's "On A Day Like Today" —
  // plain-only /get answer, six synced candidates within tolerance). A
  // plain-only, non-instrumental /get result therefore still runs the
  // search, looking for a duration-plausible SYNCED record to upgrade to —
  // the record swaps wholesale (its plain + timestamps come from the same
  // edit; never mix lines from one record with timing from another).
  const wantUpgrade = rec != null && !rec.syncedLyrics && !rec.instrumental;
  // whether the search that would better an exact answer, or check its times, never answered
  let searchFailed = false;
  const search = (title: string, waitMs?: number): ReturnType<typeof getJson> => {
    const asked = new URLSearchParams({ artist_name: q.artist, track_name: title });
    return getJson(`${BASE}/search?${asked.toString()}`, waitMs);
  };
  // the search matches words, so its list holds other songs too: only the song asked for
  // counts, and one the names can't settle only where no length says otherwise (lyricsMatch)
  const verdict = (c: ApiRecord): SongVerdict =>
    songVerdict(q, { title: c.trackName, artist: c.artistName });
  /** The song's records, once a search has been made for them. */
  let records: ApiRecord[] | null = null;
  if (!rec || wantUpgrade) {
    let listGot = await search(q.title);
    // every word has to be there, so a title with a remaster's note can find nothing for a song
    // that is on record by its name alone
    const filed = filedTitle(q.title);
    if (
      filed !== q.title &&
      rec == null &&
      listGot.kind === "ok" &&
      !(listGot.body as ApiRecord[]).some((c) => verdict(c) != null)
    )
      listGot = await search(filed);
    if (listGot.kind !== "ok") {
      // search has no 404 shape — anything non-ok is a failure to ask
      if (rec) searchFailed = true;
      else definitive = false;
    } else {
      const list = listGot.body as ApiRecord[];
      records = list;
      const named = (as: "same" | "perhaps"): ApiRecord[] => list.filter((c) => verdict(c) === as);
      const delta = (c: ApiRecord): number =>
        q.duration == null ? 0 : Math.abs((c.duration ?? Infinity) - q.duration);
      const near = (from: ApiRecord[]): ApiRecord[] =>
        from.filter((c) => delta(c) <= SYNC_TOLERANCE_SECS).sort((a, b) => delta(a) - delta(b));
      const same = named("same");
      // Among duration-plausible candidates, PREFER synced, closest first —
      // search order is arbitrary and a plain-only record can tie a synced
      // one on duration (Rein Me In taught us this).
      const nearSame = near(same);
      const within = nearSame.length > 0 || rec ? nearSame : near(named("perhaps"));
      const synced = within.find((c) => c.syncedLyrics) ?? null;
      if (wantUpgrade) {
        // only a synced record improves on the exact answer we already hold
        if (synced) rec = synced;
      } else if (within.length > 0) {
        rec = synced ?? within[0];
        syncTrusted = true;
      } else if (same.length > 0) {
        // Only fall back to the globally closest record (plain text only)
        // when nothing is close.
        rec = same.reduce((best, c) => (delta(c) < delta(best) ? c : best));
        syncTrusted = false;
      }
      // an OK search without the song IS an answer: no lyrics exist -> cacheable miss
    }
  }

  // The times it came with can be another recording's, or run late all through (lyricsTiming), an
  // exact answer's too: they are held to the song's other records, searched for unless they were
  // already.
  let shift = 0;
  if (
    rec?.syncedLyrics &&
    syncTrusted &&
    q.duration != null &&
    (endsEarly(rec.syncedLyrics, q.duration) || comparable(rec.syncedLyrics))
  ) {
    if (!records) {
      const listGot = await search(q.title, CHECK_WAIT_MS);
      if (listGot.kind === "ok") records = listGot.body as ApiRecord[];
      else searchFailed = true;
    }
    const song = (records ?? []).filter((c) => verdict(c) != null);
    if (borrowedTimes(rec.syncedLyrics, q.duration, song)) syncTrusted = false;
    else shift = steadyShift(rec.syncedLyrics, q.duration, song);
  }

  if (rec) {
    result = {
      plain: rec.plainLyrics ?? null,
      synced: !syncTrusted || !rec.syncedLyrics ? null : movedBy(rec.syncedLyrics, shift),
      instrumental: !!rec.instrumental,
    };
    // a found record is an answer — unless the search that would better or
    // check it never really ran, in which case the next request gets to retry it
    definitive = !searchFailed;
  }

  if (definitive) cache.set(key, result);
  return result ?? (definitive ? null : "unreachable");
}
