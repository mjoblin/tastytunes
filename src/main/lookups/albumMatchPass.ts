import {
  albumCopyOf,
  albumsWithOwnTracks,
  type AlbumCopy,
  type MediaIndexPools,
  type MediaNode,
} from "@shared/model";
import { nameKey } from "@shared/keys";
import { getSettings } from "../data/persist";
import { listeningRecord } from "../data/listeningRecord";
import { heldByLater, matchOf, type AlbumMatch } from "../data/albumMatches";
import * as mediaIndex from "../media/mediaIndex";
import { matchAlbum, matchDeps } from "./albumMatch";
import { registerCache } from "./diskCache";
import {
  keepRelease,
  matchedGroupOf,
  releaseAnswer,
  releaseKept,
  releasesHaveRoom,
} from "./releaseAnswers";
import { genrePassDeps, runGenrePass } from "./groupGenres";
import { followRetags } from "./choiceFollows";

/**
 * EVERY ALBUM MATCHED, QUIETLY (0.18.0, Liner Notes step 1): a pass over the ready
 * indexes matches each album copy not yet matched to its release (lookups/albumMatch), one album
 * at a time with a pause between, on the MusicBrainz gate's background lane, behind anything a person
 * is waiting on (one to five requests an album). The most-played albums first (the listening
 * record's plays), then the rest in the indexes' order. Resumable by what it keeps: every
 * verdict is kept (a release, or none), so a pass skips what an earlier one or a look settled,
 * and an album whose requests went unanswered is asked about again by the next pass. It reads the
 * files' tags through the connected streamer, so it runs only while one is connected (never the
 * built-in demo's library): a match made without the tags is kept for good, and could be a
 * weaker one. Only with Liner notes on, checked before every album, and short of the release
 * answers' cap, so a very large library never pushes out its own answers. Answers missing in a
 * row (MusicBrainz down, or the waiting lanes crowded by covers on screen, which drops its oldest
 * waiting requests) double the pause, up to five minutes, and end the pass after eight, for
 * another in an hour (AGAIN_MS): a service down for a quarter of an hour once ended the matching
 * until the next launch. A pass runs a while after launch and a minute after the indexes change,
 * as the artist pass does (lookups/artistPrefetch). Nothing on screen changes: a matched album's
 * tracks are then read from its release when someone looks.
 *
 * AN ALBUM MATCHED WHOSE RELEASE ISN'T KEPT is asked about last, one request each: the lookups
 * cleared in Settings take the releases with them and leave the matches, and who else is on an
 * album (lookups/creditIndex) stayed empty until each album was opened. Clearing them brings a
 * pass too.
 */

/** The wait after launch before the first pass: after the artist pass's (they share the gate). */
const DELAY_MS = Number(process.env["TASTYTUNES_MATCH_PASS_DELAY_MS"] ?? 120_000);
/** The pause between albums. */
const GAP_MS = Number(process.env["TASTYTUNES_MATCH_PASS_GAP_MS"] ?? 2_000);
/** The first pause after an album went unanswered, doubled for each more in a row. */
const UNANSWERED_GAP_MS = 10_000;
const UNANSWERED_GAP_MAX_MS = 5 * 60_000;
/** Unanswered albums in a row that end the pass. */
const UNANSWERED_MAX = 8;
/** The wait for another pass once one ended with the service unanswering. */
const AGAIN_MS = 60 * 60_000;
/** The wait after the indexes last changed before another pass looks for new albums. */
const SETTLE_MS = 60_000;

/** An album copy to match: the album and its own tracks, in running order. */
export interface ToMatch {
  album: MediaNode;
  tracks: MediaNode[];
  key: string;
  copy: AlbumCopy;
}

/**
 * The album copies a pass matches, in its order: every album with tracks of its own in the ready
 * indexes not yet matched, each copy once; the most played first (play events by artist and
 * album), then the rest in the indexes' order.
 */
export function matchOrder(
  events: ReadonlyArray<{ kind: string; artist?: unknown; album?: unknown }>,
  pools: readonly MediaIndexPools[],
  matched: (copy: AlbumCopy) => boolean,
): ToMatch[] {
  const plays = new Map<string, number>();
  for (const e of events) {
    if (e.kind !== "play" || typeof e.album !== "string" || typeof e.artist !== "string") continue;
    const k = `${nameKey(e.artist)}|${nameKey(e.album)}`;
    plays.set(k, (plays.get(k) ?? 0) + 1);
  }
  const seen = new Set<string>();
  const out: Array<ToMatch & { plays: number }> = [];
  for (const pool of pools)
    for (const { album, own } of albumsWithOwnTracks(pool)) {
      if (own.length === 0) continue;
      const copy = album.copy ?? albumCopyOf(album, own);
      // a copy by its key and length: two albums may share a key
      const id = `${copy.key}|${copy.secs ?? ""}`;
      if (seen.has(id) || matched(copy)) continue;
      seen.add(id);
      const k = `${nameKey(album.artist)}|${nameKey(album.title)}`;
      out.push({ album, tracks: own, key: copy.key, copy, plays: plays.get(k) ?? 0 });
    }
  // a stable sort: the unplayed keep the indexes' order
  return out.sort((a, b) => b.plays - a.plays).map(({ plays: _plays, ...m }) => m);
}

/** What a pass leans on, so a test can stand in for the indexes, the network and the clock. */
export interface MatchPassDeps {
  pools(): readonly MediaIndexPools[];
  events(): Promise<ReadonlyArray<{ kind: string; artist?: unknown; album?: unknown }>>;
  /** Liner notes is on. */
  on(): boolean;
  /** The connected streamer's host; null with none connected, or the demo's. */
  host(): string | null;
  /** The release answers' store has room for more. */
  room(): boolean;
  /** The copy needs no match from the pass: matched (with its tags read), settled, or kept by a
   *  later version. */
  matched(copy: AlbumCopy): boolean;
  match(m: ToMatch, host: string): Promise<AlbumMatch | null>;
  /** The releases the library's albums are matched to whose answers aren't kept. */
  unread(): string[];
  /** Asks for a release's answer and keeps it; false when it went unanswered. */
  read(release: string): Promise<boolean>;
  sleep(ms: number): Promise<void>;
}

/** What a pass did, and why it ended early, if it did. */
export interface MatchPassResult {
  matched: number;
  none: number;
  /** Left for a later session: a share of the asks ran out first (lookups/albumMatch). */
  unfinished: number;
  /** Matched before, their release's answer asked for again. */
  read: number;
  unanswered: number;
  ended: "off" | "no streamer" | "full" | "unanswered" | null;
}

/** One pass over the albums not yet matched, then the releases not kept (see the note above). */
export async function runMatchPass(deps: MatchPassDeps): Promise<MatchPassResult> {
  const result: MatchPassResult = {
    matched: 0,
    none: 0,
    unfinished: 0,
    read: 0,
    unanswered: 0,
    ended: null,
  };
  type Ended = Exclude<MatchPassResult["ended"], null>;
  /** Why the pass can't go on, or the streamer to read the next album's files through. */
  const next = (): { ended: Ended } | { host: string } => {
    if (!deps.on()) return { ended: "off" };
    const host = deps.host();
    if (!host) return { ended: "no streamer" };
    return deps.room() ? { host } : { ended: "full" };
  };
  let inRow = 0;
  /** The pause after an ask; false once enough in a row went unanswered to end the pass. */
  const rest = async (answered: boolean): Promise<boolean> => {
    inRow = answered ? 0 : inRow + 1;
    if (!answered) result.unanswered++;
    if (inRow >= UNANSWERED_MAX) return false;
    await deps.sleep(
      answered ? GAP_MS : Math.min(UNANSWERED_GAP_MS * 2 ** (inRow - 1), UNANSWERED_GAP_MAX_MS),
    );
    return true;
  };
  if (!deps.on()) return { ...result, ended: "off" };
  if (!deps.host()) return { ...result, ended: "no streamer" };
  for (const m of matchOrder(await deps.events(), deps.pools(), deps.matched)) {
    const go = next();
    if ("ended" in go) return { ...result, ended: go.ended };
    // a look may have matched it since the pass began
    if (deps.matched(m.copy)) continue;
    const got = await deps.match(m, go.host).catch(() => null);
    if (got?.release) result.matched++;
    else if (got?.unfinished) result.unfinished++;
    else if (got) result.none++;
    if (!(await rest(got != null))) return { ...result, ended: "unanswered" };
  }
  for (const release of deps.unread()) {
    const go = next();
    if ("ended" in go) return { ...result, ended: go.ended };
    const got = await deps.read(release).catch(() => false);
    if (got) result.read++;
    if (!(await rest(got))) return { ...result, ended: "unanswered" };
  }
  return result;
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms).unref?.());

let started = false;
let running = false;
let again = false;
let settle: ReturnType<typeof setTimeout> | null = null;
let hostOf: () => string | null = () => null;
let report: (text: string) => void = () => undefined;

const deps: MatchPassDeps = {
  pools: () => mediaIndex.pools(),
  events: async () => (await listeningRecord.readAll()).events,
  on: () => getSettings().artistInfo,
  host: () => hostOf(),
  room: releasesHaveRoom,
  // a match made without its files' tags is made again here, where they are read
  matched: (copy) => {
    if (heldByLater(copy)) return true;
    const m = matchOf(copy);
    return m !== undefined && !(m.untagged && !m.chosen);
  },
  match: (m, host) =>
    matchAlbum(
      m.album,
      m.tracks,
      { urgent: false, retag: true },
      matchDeps(host, { background: true }),
    ),
  unread: () => {
    const out = new Set<string>();
    for (const pool of mediaIndex.pools())
      for (const { copy } of pool.albums) {
        const release = copy && matchOf(copy)?.release;
        if (release && !releaseKept(release)) out.add(release);
      }
    return [...out];
  },
  read: async (release) => {
    const got = await releaseAnswer(release, false, matchDeps(null, { background: true }).ask);
    if (got) keepRelease(got);
    // one MusicBrainz no longer has answered too
    return got !== undefined;
  },
  sleep,
};

/** Called once from whenReady with the host to read the files through (null with no streamer,
 *  or the demo's) and where to say what a pass did; the first pass starts after DELAY_MS. */
export function startAlbumMatchPass(host: () => string | null, say: (text: string) => void): void {
  if (started) return;
  started = true;
  hostOf = host;
  report = say;
  setTimeout(() => void pass(), DELAY_MS).unref?.();
}

/** The indexes as choices last followed their albums over them. */
let followed: readonly MediaIndexPools[] | null = null;

/** The indexes changed (main/index.ts hears every status): the releases a person chose follow
 *  their albums' new names at once, before anything matches those again (lookups/choiceFollows; only
 *  with no index being built), and a pass a minute after they settle, for the albums a rebuild
 *  brought and those that went unanswered. */
export function albumMatchPassAfterIndex(): void {
  passIn(SETTLE_MS);
  if (mediaIndex.status().some((s) => s.state !== "ready")) return;
  const pools = mediaIndex.pools();
  if (pools === followed) return;
  followed = pools;
  const moved = followRetags(pools);
  if (moved > 0)
    report(`album matches: ${moved} chosen by hand kept for albums whose tags changed`);
}

/** What ended the last pass early that only a change from outside puts right. */
let waitingFor: "lookups" | "streamer" | null = null;

/** The lookups turned on, or a streamer connected: a pass that ended for the want of it starts
 *  again a minute later, where it waited for the indexes to change or the next launch. */
export function albumMatchPassResume(now: "lookups" | "streamer"): void {
  if (waitingFor === now) passIn(SETTLE_MS);
}

/** Another pass in `ms`, in place of one already waiting. */
function passIn(ms: number): void {
  if (!started) return;
  if (settle) clearTimeout(settle);
  settle = setTimeout(() => {
    settle = null;
    void pass();
  }, ms);
  settle.unref?.();
}

// the lookups cleared in Settings took the matched releases' answers: asked for again
registerCache({
  stats: () => ({ entries: 0, bytes: 0 }),
  clear: () => passIn(SETTLE_MS),
  flush: () => undefined,
});

/** The release groups the library's albums are matched to, each once, in the indexes' order: the
 *  genres pass's (lookups/groupGenres). */
function matchedGroups(): string[] {
  const out = new Set<string>();
  for (const pool of mediaIndex.pools())
    for (const { album, own } of albumsWithOwnTracks(pool)) {
      if (own.length === 0) continue;
      const group = matchedGroupOf(album.copy ?? albumCopyOf(album, own));
      if (group) out.add(group);
    }
  return [...out];
}

async function pass(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    const r = await runMatchPass(deps);
    waitingFor = r.ended === "off" ? "lookups" : r.ended === "no streamer" ? "streamer" : null;
    if (r.ended === "unanswered" && !settle) passIn(AGAIN_MS);
    if (r.matched || r.none || r.unfinished || r.read || r.unanswered)
      report(
        `album matches: ${r.matched} matched, ${r.none} with no release agreeing, ${r.unfinished} left for a later session, ${r.read} read again, ${r.unanswered} unanswered${r.ended ? ` (ended: ${r.ended})` : ""}`,
      );
    // and the genres of each matched album's release group, for Sounds like (lookups/groupGenres)
    const g = await runGenrePass(genrePassDeps(matchedGroups, deps.on, sleep));
    if (g.asked || g.unanswered)
      report(`album genres: ${g.asked} release groups asked, ${g.unanswered} unanswered`);
    // as the albums' own: those unanswered had waited for the next launch
    if (g.unanswered && !settle) passIn(AGAIN_MS);
  } catch {
    // the next pass asks again
  } finally {
    running = false;
    if (again) {
      again = false;
      void pass();
    }
  }
}
