import { trackArtists, type MediaIndexPools } from "@shared/model";
import { getSettings } from "../data/persist";
import { listeningRecord } from "../data/listeningRecord";
import { artistIndex } from "../media/artistIndex";
import * as mediaIndex from "../media/mediaIndex";
import {
  artistCacheHasRoom,
  artistMatchUnchecked,
  fetchArtistInfo,
  knowsArtist,
} from "./artistInfo";
import { summariesRead } from "./releaseAnswers";
import { nameKey } from "@shared/keys";

/**
 * PHOTOS FETCHED AHEAD (0.13.0: a photo loaded only on an artist page's first visit). Round 7
 * fetched the 50 most-played; round 8 every artist in the libraries, the most-played first (the
 * listening record's library plays), then the rest by how much of the
 * library is theirs. One at a time, an artist page's own lookup but on the MusicBrainz gate's
 * background lane (0.18.0; the speculative one before), behind anything a person is waiting on
 * and the covers on screen, with a pause between artists: a
 * first pass over 500 artists takes about 40 minutes, once. Only with the artist lookups on,
 * checked before every artist; an artist already asked about is skipped (a settled answer, a
 * photo or none, is never asked again, unless the library's albums say the name is someone else's:
 * lookups/libraryArtist); and the pass stops short of the cache's
 * cap, so a very large library never pushes out its own photos. MusicBrainz or the internet away ends
 * it (0.20.0): it had gone on through every artist left, failing at each, and asked none of them again
 * before the next launch; now it starts over in an hour, as the albums' matching does. A pass runs a while after launch
 * and again a minute after the indexes change, so an artist added later is fetched too. Nothing
 * on screen changes: a row keeps the picture it drew for the session, and the photo is there the
 * next time it, or the artist's page, asks.
 */

/** The wait after launch before the first pass, so startup's own work goes first. */
const DELAY_MS = Number(process.env["TASTYTUNES_PREFETCH_DELAY_MS"] ?? 90_000);
/** The pause between artists (each lookup is two MusicBrainz requests a second apart). */
const GAP_MS = Number(process.env["TASTYTUNES_PREFETCH_GAP_MS"] ?? 2_000);
/** The wait after the indexes last changed before another pass looks for new artists. */
const SETTLE_MS = 60_000;
/** This many artists in a row unanswered end a pass, and the wait before the next. */
export const UNANSWERED_MAX = 8;
const AGAIN_MS = 60 * 60_000;

/**
 * The order the artists are fetched in: the most-played by library plays first (each as spelled
 * most), then every other artist in the libraries by their albums and tracks there, most first,
 * then by name; each once.
 */
export function prefetchOrder(
  events: ReadonlyArray<{ kind: string; artist?: unknown }>,
  pools: MediaIndexPools[],
): string[] {
  const played = new Map<string, { plays: number; spellings: Map<string, number> }>();
  for (const e of events) {
    if (e.kind !== "play" || typeof e.artist !== "string") continue;
    const name = e.artist.trim();
    if (!name) continue;
    const t = played.get(nameKey(name)) ?? { plays: 0, spellings: new Map<string, number>() };
    t.plays++;
    t.spellings.set(name, (t.spellings.get(name) ?? 0) + 1);
    played.set(nameKey(name), t);
  }
  const out = [...played.values()]
    .sort((a, b) => b.plays - a.plays)
    .map((t) => [...t.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  const seen = new Set(out.map(nameKey));
  // the libraries' artists as the Artists lens has them, each spelled as first met
  const spelled = new Map<string, string>();
  const meet = (name: string | null | undefined): void => {
    const n = name?.trim();
    if (n && !spelled.has(nameKey(n))) spelled.set(nameKey(n), n);
  };
  for (const p of pools) {
    for (const a of p.artists) meet(a.title);
    for (const a of p.albums) meet(a.artist);
    for (const t of p.tracks) for (const n of trackArtists(t)) meet(n);
  }
  const counts = artistIndex(pools);
  const weight = (k: string): number => {
    const e = counts.get(k);
    return e ? e.albums * 10 + e.tracks : 0;
  };
  const rest = [...spelled.entries()]
    .filter(([k]) => !seen.has(k))
    .sort(([a, an], [b, bn]) => weight(b) - weight(a) || an.localeCompare(bn))
    .map(([, n]) => n);
  return [...out, ...rest];
}

let started = false;
let running = false;
let again = false;
let settle: ReturnType<typeof setTimeout> | null = null;

/** Called once from whenReady; the first pass starts after DELAY_MS. */
export function startArtistPrefetch(): void {
  if (started) return;
  started = true;
  setTimeout(() => void pass(), DELAY_MS).unref?.();
}

/** The indexes changed (main/index.ts hears every status): a pass a minute after they settle,
 *  for the artists a rebuild brought. */
export function artistPrefetchAfterIndex(): void {
  passSoon();
}

/** The last pass ended because the lookups were off. */
let wasOff = false;

/** The lookups turned on: a pass that ended for the want of them starts again. */
export function artistPrefetchResume(): void {
  if (wasOff) passSoon();
}

function passSoon(ms = SETTLE_MS): void {
  if (!started) return;
  if (settle) clearTimeout(settle);
  settle = setTimeout(() => {
    settle = null;
    void pass();
  }, ms);
  settle.unref?.();
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms).unref?.());

/** Each name asked in turn, passing by the known ones; how many went unanswered, and what ended it
 *  before the last, if anything. */
export async function fetchAhead(
  names: readonly string[],
  deps: {
    on: () => boolean;
    room: () => boolean;
    known: (name: string) => boolean;
    /** Undefined when it went unanswered, as main's own lookup says it. */
    fetch: (name: string) => Promise<unknown>;
    gap: () => Promise<void>;
  },
): Promise<{ ended: "off" | "full" | "unanswered" | null; unanswered: number }> {
  let unanswered = 0;
  let inRow = 0;
  for (const name of names) {
    if (!deps.on()) return { ended: "off", unanswered };
    if (!deps.room()) return { ended: "full", unanswered };
    if (deps.known(name)) continue;
    const got = await deps.fetch(name).catch(() => undefined);
    inRow = got === undefined ? inRow + 1 : 0;
    if (got === undefined) unanswered++;
    if (inRow >= UNANSWERED_MAX) return { ended: "unanswered", unanswered };
    await deps.gap();
  }
  return { ended: null, unanswered };
}

async function pass(): Promise<void> {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    wasOff = !getSettings().artistInfo;
    if (wasOff) return;
    // whose each matched album is, read before any name is measured by it (lookups/libraryArtist)
    await summariesRead();
    let names: string[];
    try {
      names = prefetchOrder((await listeningRecord.readAll()).events, mediaIndex.pools());
    } catch {
      return;
    }
    const { ended, unanswered } = await fetchAhead(names, {
      on: () => getSettings().artistInfo,
      room: artistCacheHasRoom,
      // an artist known and their match checked (lookups/artistInfo MATCH_RULE) is passed by
      known: (name) => knowsArtist(name) && !artistMatchUnchecked(name),
      fetch: (name) => fetchArtistInfo(name, false, "background"),
      gap: () => sleep(GAP_MS),
    });
    wasOff = ended === "off";
    // full or off, another pass would find nothing to do; else the ones unanswered are asked again
    if (unanswered > 0 && (ended === null || ended === "unanswered") && !settle) passSoon(AGAIN_MS);
  } finally {
    running = false;
    if (again) {
      again = false;
      void pass();
    }
  }
}
