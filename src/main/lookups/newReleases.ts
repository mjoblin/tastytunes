import { creditNames } from "@shared/credits";
import { isRecord } from "@shared/guards";
import { nameKey } from "@shared/keys";
import { isMbid, mbidOf } from "@shared/mbid";
import {
  MOST_PLAYED_FROM,
  type ListeningEvent,
  type MediaIndexPools,
  type NewRelease,
  type NewReleases,
  type ReleasesBy,
} from "@shared/model";
import { albumCoreKey } from "@shared/songNotes";
import { copyOf, libraryCopies } from "./artistAlbums";
import { specialArtist } from "./creditIndex";
import { DiskCache } from "./diskCache";
import { LB } from "./listenbrainz";
import { getJson, type Fetched } from "./mb";
import { matchedGroupOf } from "./releaseAnswers";
import { CAA } from "./servicePause";

/**
 * NEW RELEASES (0.19.0, the Library's): the albums and EPs out in the last 30 days and the ones on
 * their way, by the artists someone plays. ListenBrainz publishes both as lists of everything
 * released, whoever it is by, so NOTHING ABOUT THE LISTENER IS SENT: the lists are the same for
 * everyone, and are compared with the plays and the library here. No key and no account.
 *
 * - Asked only when someone looks (the Library's front page, its New releases view, a second
 *   screen's), and kept: a day before it is asked again, a kept one shown at once while it is.
 * - ALBUMS AND EPS ONLY, whole ones: no singles, and nothing MusicBrainz files as live, a
 *   compilation, a remix album or the like, nor anything by Various Artists.
 * - An artist is matched by name as the library's related artists are (ipc/lookups relatedTies):
 *   where the app already knows which MusicBrainz artist a name is, that one has to be on the
 *   release, so a namesake's album is never offered.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back "out now" reaches, and how far ahead the ones coming (the service's most is 90). */
export const OUT_DAYS = 30;
const COMING_DAYS = 90;
/** With this many by the artists played most, they are what an ask that left it open gets; with
 *  fewer (someone new here) the popular ones. */
const ENOUGH = 4;
/** How many of the most played artists everywhere count as popular: the most one answer holds. */
const POPULAR = 1000;

const listUrl = (days: number, coming: boolean): string =>
  `${LB}/1/explore/fresh-releases/?days=${days}&past=${!coming}&future=${coming}&sort=release_date`;
const popularUrl = `${LB}/1/stats/sitewide/artists?range=month&count=${POPULAR}`;

/** One release as kept: what the app shows and matches by, a fifth of the answer. */
export interface ReleaseRow {
  id: string;
  title: string;
  artist: string;
  artistIds: string[];
  date: string;
  ep?: true;
  /** Its picture in the Cover Art Archive: the release it is filed under, and its number there. */
  art?: string;
}

/** The answer's albums and EPs, each release group once (the edition with a picture wins). */
export function releasesIn(body: unknown): ReleaseRow[] {
  const payload = isRecord(body) && isRecord(body.payload) ? body.payload : null;
  const rows = payload && Array.isArray(payload.releases) ? payload.releases : [];
  const out = new Map<string, ReleaseRow>();
  for (const r of rows) {
    if (!isRecord(r)) continue;
    const kind = r.release_group_primary_type;
    if ((kind !== "Album" && kind !== "EP") || r.release_group_secondary_type) continue;
    const id = mbidOf(r.release_group_mbid);
    const title = String(r.release_name ?? "").trim();
    const artist = String(r.artist_credit_name ?? "").trim();
    const date = String(r.release_date ?? "");
    if (!id || !title || !artist || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const artistIds = (Array.isArray(r.artist_mbids) ? r.artist_mbids : []).filter(isMbid);
    if (specialArtist({ name: artist }) || artistIds.some((x) => specialArtist({ id: x })))
      continue;
    const release = mbidOf(r.caa_release_mbid);
    const art = release && typeof r.caa_id === "number" ? `${release}/${r.caa_id}` : null;
    const had = out.get(id);
    if (had && (had.art || !art)) continue;
    out.set(id, {
      id,
      title,
      artist,
      artistIds,
      date: had && had.date < date ? had.date : date,
      ...(kind === "EP" ? { ep: true as const } : {}),
      ...(art ? { art } : {}),
    });
  }
  return [...out.values()];
}

/** The answer's artists, the most played first. */
export function popularIn(body: unknown): string[] {
  const payload = isRecord(body) && isRecord(body.payload) ? body.payload : null;
  const rows = payload && Array.isArray(payload.artists) ? payload.artists : [];
  return rows.flatMap((r) => {
    const id = isRecord(r) ? mbidOf(r.artist_mbid) : null;
    return id ? [id] : [];
  });
}

/** A day as the lists name it, on this computer's calendar. */
export function dayOf(at: number): string {
  const d = new Date(at);
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

/** What is known of the listener, none of it sent. */
export interface Listener {
  /** Plays by artist (nameKey). */
  plays: ReadonlyMap<string, number>;
  /** The library's artists (nameKey). */
  library: ReadonlySet<string>;
  /** The MusicBrainz artist the app already knows a name for, asking nothing. */
  knownId(name: string): string | null;
}

/** An artist's plays, by name: the library's and what came another way (AirPlay, casting, another
 *  service). A song on the radio is the station's choice, and no play of its artist. */
export function playsByArtist(events: readonly ListeningEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    if (e.kind !== "play" && e.kind !== "external") continue;
    const key = nameKey(e.artist);
    if (key) out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/** The plays that bring a release in for `by`, or null where it isn't one of theirs. A credit's
 *  every artist counts, the one played most speaking for it. */
function weightFor(row: ReleaseRow, by: "most" | "all", who: Listener): number | null {
  const names = new Set([row.artist, ...(row.artistIds.length > 1 ? creditNames(row.artist) : [])]);
  let most: number | null = null;
  for (const name of names) {
    const key = nameKey(name);
    const plays = who.plays.get(key) ?? 0;
    if (by === "most" ? plays < MOST_PLAYED_FROM : plays === 0 && !who.library.has(key)) continue;
    const known = who.knownId(name);
    if (known && row.artistIds.length > 0 && !row.artistIds.includes(known)) continue;
    most = Math.max(most ?? 0, plays);
  }
  return most;
}

/** The releases of one kind of artist, out and coming, each in its order; `place` counts them
 *  together by their artist. */
export function pickReleases(
  rows: readonly ReleaseRow[],
  weigh: (row: ReleaseRow) => number | null,
  now: number,
): Array<ReleaseRow & { place: number; out: boolean }> {
  const today = dayOf(now);
  const from = dayOf(now - OUT_DAYS * DAY_MS);
  const seen = new Set<string>();
  return rows
    .flatMap((row) => {
      if (row.date < from || seen.has(row.id)) return [];
      const weight = weigh(row);
      if (weight == null) return [];
      seen.add(row.id);
      return [{ row, weight }];
    })
    .sort(
      (a, b) =>
        b.weight - a.weight ||
        // one artist's (or two played the same): what is out before what is coming, the newest first
        Number(a.row.date > today) - Number(b.row.date > today) ||
        (a.row.date > today
          ? a.row.date.localeCompare(b.row.date)
          : b.row.date.localeCompare(a.row.date)) ||
        a.row.title.localeCompare(b.row.title),
    )
    .map(({ row }, place) => ({ ...row, place, out: row.date <= today }));
}

interface Kept<T> {
  rows: T[];
  at: number;
}
const lists = new DiskCache<Kept<ReleaseRow>>("newReleases", 4);
const popular = new DiskCache<Kept<string>>("popularArtists", 2);
const asking = new Map<string, Promise<unknown>>();

/** A list from what is kept while it is `fresh`; past that a kept one no older than `usable` is
 *  answered at once and asked again behind it, for the next look; else asked and waited for, a
 *  kept one standing where the service doesn't answer. Null with nothing. */
async function listed<T>(
  cache: DiskCache<Kept<T>>,
  key: string,
  url: string,
  read: (body: unknown) => T[],
  days: { fresh: number; usable: number },
  ask: (url: string) => Promise<Fetched>,
): Promise<T[] | null> {
  const kept = cache.get(key) ?? null;
  const age = kept ? Date.now() - kept.at : Infinity;
  if (kept && age < days.fresh * DAY_MS) return kept.rows;
  let asked = asking.get(key) as Promise<T[] | null> | undefined;
  if (!asked) {
    asked = ask(url)
      .then((got) => {
        if (got.kind !== "ok") return null;
        const rows = read(got.body);
        // an answer with nothing in it is a service having a bad day, never the world with no
        // new music: it is not kept over one that had some
        if (rows.length === 0) return null;
        cache.set(key, { rows, at: Date.now() });
        return rows;
      })
      .finally(() => asking.delete(key));
    asking.set(key, asked);
  }
  if (kept && age < days.usable * DAY_MS) return kept.rows;
  return (await asked) ?? kept?.rows ?? null;
}

export interface NewReleasesDeps {
  /** The listening record's lines; none where its switches are off. */
  events(): Promise<readonly ListeningEvent[]>;
  pools(): readonly MediaIndexPools[];
  knownId(name: string): string | null;
  /** Missing album art is on: a release the library lacks shows the Cover Art Archive's cover. */
  covers: boolean;
  ask?: (url: string) => Promise<Fetched>;
  now?: number;
}

/** The new releases by the artists asked for, or with `by` null by the ones that suit: the most
 *  played where they have a few (every artist's with no plays to go by), else the popular ones.
 *  Undefined when ListenBrainz didn't answer and nothing is kept. */
export async function newReleases(
  by: ReleasesBy | null,
  deps: NewReleasesDeps,
): Promise<NewReleases | undefined> {
  const ask = deps.ask ?? ((url: string) => getJson("listenbrainz", url));
  const now = deps.now ?? Date.now();
  const days = { fresh: 1, usable: 7 };
  const [out, coming] = await Promise.all([
    listed(lists, "out", listUrl(OUT_DAYS, false), releasesIn, days, ask),
    listed(lists, "coming", listUrl(COMING_DAYS, true), releasesIn, days, ask),
  ]);
  if (!out && !coming) return undefined;
  const rows = [...(out ?? []), ...(coming ?? [])];
  const pools = deps.pools();
  const events = by === "popular" ? [] : await deps.events();

  const theirs = (which: "most" | "all"): NewReleases => {
    const who: Listener = {
      plays: playsByArtist(events),
      library: new Set(
        pools.flatMap((p) => [
          ...p.artists.map((a) => nameKey(a.title)),
          ...p.albums.map((a) => nameKey(a.artist)),
        ]),
      ),
      knownId: deps.knownId,
    };
    return shown(
      which,
      pickReleases(rows, (r) => weightFor(r, which, who), now),
    );
  };
  const byRank = async (): Promise<NewReleases | undefined> => {
    const ids = await listed(
      popular,
      "month",
      popularUrl,
      popularIn,
      { fresh: 7, usable: 30 },
      ask,
    );
    if (!ids) return undefined;
    const rank = new Map(ids.map((id, i) => [id, i]));
    const weigh = (r: ReleaseRow): number | null => {
      const places = r.artistIds.flatMap((id) => rank.get(id) ?? []);
      return places.length > 0 ? -Math.min(...places) : null;
    };
    return shown("popular", pickReleases(rows, weigh, now));
  };
  const shown = (which: ReleasesBy, picked: ReturnType<typeof pickReleases>): NewReleases => {
    const all = withCopies(picked, pools, deps.covers);
    return {
      by: which,
      out: all.filter((r) => r.out),
      coming: all
        .filter((r) => !r.out)
        .sort((a, b) => a.date.localeCompare(b.date) || a.place - b.place),
    };
  };

  if (by === "popular") return byRank();
  if (by) return theirs(by);
  const mine = theirs(events.length > 0 ? "most" : "all");
  if (mine.out.length + mine.coming.length >= ENOUGH) return mine;
  return (await byRank()) ?? mine;
}

/** Each release as shown, in the archive's own small size ("<release>/<number>-250.jpg"), or the
 *  library's copy and its cover where it has one (by its matched release group, else by its
 *  title that same year: a band's new self-titled album is not its old one). */
function withCopies(
  picked: ReturnType<typeof pickReleases>,
  pools: readonly MediaIndexPools[],
  covers: boolean,
): NewRelease[] {
  const wanted = new Set(picked.map((r) => nameKey(r.artist)));
  // only the albums by these artists, so each release isn't looked for in the whole library
  const theirs = pools.map((p) => ({
    ...p,
    albums: p.albums.filter((a) => wanted.has(nameKey(a.artist))),
  }));
  return picked.map((r) => {
    const { byGroup, byTitle } = libraryCopies(r.artist, theirs, matchedGroupOf);
    const held =
      byGroup.get(r.id) ??
      byTitle.get(albumCoreKey(r.title))?.find((a) => a.year?.slice(0, 4) === r.date.slice(0, 4));
    const copy = held ? copyOf(held) : null;
    return {
      id: r.id,
      title: r.title,
      artist: r.artist,
      artistId: r.artistIds.length === 1 ? r.artistIds[0] : null,
      date: r.date,
      out: r.out,
      ep: r.ep === true,
      cover: copy?.artUrl ?? (covers && r.art ? `${CAA}/release/${r.art}-250.jpg` : null),
      copy,
      place: r.place,
    };
  });
}
