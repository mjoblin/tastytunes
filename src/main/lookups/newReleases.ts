import { join } from "node:path";
import { app } from "electron";
import { creditNames } from "@shared/credits";
import { dayOf } from "@shared/dates";
import { isRecord } from "@shared/guards";
import { plainKey } from "@shared/keys";
import { isMbid, mbidOf } from "@shared/mbid";
import {
  MOST_PLAYED_FROM,
  type ListeningEvent,
  type MediaIndexPools,
  type NewRelease,
  type NewReleases,
  type ReleasesBy,
  type ReleasesSpan,
} from "@shared/model";
import { albumCoreKey } from "@shared/songNotes";
import { copyOf, libraryCopies } from "./artistAlbums";
import { specialArtist } from "./creditIndex";
import { DiskCache, registerCache } from "./diskCache";
import { EntryStore } from "./entryStore";
import { LB } from "./listenbrainz";
import { getJson, type Fetched } from "./mb";
import { matchedGroupOf } from "./releaseAnswers";
import { CAA } from "./askService";

/**
 * NEW RELEASES (0.19.0, the Library's): the albums and EPs out lately (30 days, or as far back as a
 * year) and the ones on their way, by the artists someone plays. ListenBrainz publishes both as lists of everything
 * released, whoever it is by, so NOTHING ABOUT THE LISTENER IS SENT: the lists are the same for
 * everyone, and are compared with the plays and the library here. No key and no account.
 *
 * - Asked only when someone looks (the Library's front page, its New releases view, a second
 *   screen's), and kept: a day before it is asked again, a kept one shown at once while it is.
 * - PAST THE LAST 30 DAYS, A CALENDAR MONTH AT A TIME, each kept in a file of its own: a year is some
 *   70,000 albums and EPs (22 MB to fetch, measured), and a month over changes little, so a look at
 *   a year asks for the months it lacks and reads the rest.
 * - ALBUMS AND EPS ONLY, whole ones: no singles, and nothing MusicBrainz files as live, a
 *   compilation, a remix album or the like, nor anything by Various Artists.
 * - An artist is matched by name as the library's related artists are (ipc/lookups relatedTies):
 *   where the app already knows which MusicBrainz artist a name is, that one has to be on the
 *   release, so a namesake's album is never offered.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back the list asked every day reaches, and how far ahead the one of what is coming (the
 *  service's most is 90). */
const OUT_DAYS = 30;
const COMING_DAYS = 90;
/** How many of the older months are asked for at once, and how long one may take: the service makes
 *  each as it is asked, six to nine seconds with three going (measured). */
const MONTHS_AT_ONCE = 3;
const LIST_TIMEOUT_MS = 60_000;
/** How many days the two lists asked every day stand, and how old one may be to show while it is
 *  asked again. */
const LISTS_STAND = { fresh: 1, usable: 7 };
/** With this many by the artists played most, they are what an ask that left it open gets; with
 *  fewer (someone new here) the popular ones. */
const ENOUGH = 4;
/** How many of the most played artists everywhere count as popular: the most one answer holds. */
const POPULAR = 1000;

const listUrl = (days: number, coming: boolean): string =>
  `${LB}/1/explore/fresh-releases/?days=${days}&past=${!coming}&future=${coming}&sort=release_date`;
/** One calendar month's, by its last day and the days before it in the month. */
const monthUrl = (month: string): string => {
  const last = lastDay(month);
  return `${LB}/1/explore/fresh-releases/?release_date=${month}-${last}&days=${last - 1}&past=true&future=false&sort=release_date`;
};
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

/** The first day a span takes in, today at `now`. */
export function spanStart(span: ReleasesSpan, now: number): string {
  if (span === "month") return dayOf(now - OUT_DAYS * DAY_MS);
  const d = new Date(now);
  const back = span === "quarter" ? 3 : span === "half" ? 6 : 12;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - back);
  // the same day of that month, or its last (May 31 and a month of 28 days)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return dayOf(d.getTime());
}
const lastDay = (month: string): number =>
  new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();

/** The calendar months ("2026-11") that hold a span's days before the last 30, the newest first: every
 *  one of them is over, so its list is whole. */
export function monthsOf(span: ReleasesSpan, now: number): string[] {
  const from = spanStart(span, now).slice(0, 7);
  const recent = spanStart("month", now);
  const out: string[] = [];
  const d = new Date(Number(recent.slice(0, 4)), Number(recent.slice(5, 7)) - 1, 1);
  if (span === "month") return out;
  for (; dayOf(d.getTime()).slice(0, 7) >= from; d.setMonth(d.getMonth() - 1)) {
    const first = dayOf(d.getTime());
    // a month beginning with the last 30 days is all in their own list
    if (first < recent) out.push(first.slice(0, 7));
  }
  return out;
}

/** What is known of the listener, none of it sent. */
export interface Listener {
  /** Plays by artist (plainKey). */
  plays: ReadonlyMap<string, number>;
  /** The artists the library has albums by (plainKey). */
  library: ReadonlySet<string>;
  /** The MusicBrainz artist the app already knows a name for, asking nothing. */
  knownId(name: string): string | null;
  /** The library's name for the artist of a MusicBrainz id, whatever a release calls them. */
  nameOf(id: string): string | null;
}

/** An artist's plays, by name: the library's and what came another way (AirPlay, casting, another
 *  service). A song on the radio is the station's choice, and no play of its artist. */
export function playsByArtist(events: readonly ListeningEvent[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of events) {
    if (e.kind !== "play" && e.kind !== "external") continue;
    const key = plainKey(e.artist);
    if (key) out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

/** The plays behind a release `by` takes in, or null where it isn't one of theirs. A credit's every
 *  artist counts, the one played most speaking for it. */
function weightFor(row: ReleaseRow, by: "most" | "library", who: Listener): number | null {
  const names = new Set([
    row.artist,
    ...(row.artistIds.length > 1 ? creditNames(row.artist) : []),
    ...row.artistIds.flatMap((id) => who.nameOf(id) ?? []),
  ]);
  let most: number | null = null;
  for (const name of names) {
    const key = plainKey(name);
    const plays = who.plays.get(key) ?? 0;
    if (by === "most" ? plays < MOST_PLAYED_FROM : !who.library.has(key)) continue;
    const known = who.knownId(name);
    if (known && row.artistIds.length > 0 && !row.artistIds.includes(known)) continue;
    most = Math.max(most ?? 0, plays);
  }
  return most;
}

/** The releases of one kind of artist, out since `from` and coming, each in its order; `place`
 *  counts them together by their artist. */
export function pickReleases(
  rows: readonly ReleaseRow[],
  weigh: (row: ReleaseRow) => number | null,
  now: number,
  from: string,
): Array<ReleaseRow & { place: number; out: boolean }> {
  const today = dayOf(now);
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
/** The older months, a file each (a year's in one would be 16 MB, rewritten whole for every month
 *  that came): a year back touches twelve or thirteen. */
const months = new EntryStore<Kept<ReleaseRow>, null>({
  dir: () => join(app.getPath("userData"), "cache"),
  name: "releaseMonths",
  cap: 14,
  summarize: () => null,
  gzip: true,
});
registerCache(months);
const asking = new Map<string, Promise<unknown>>();

/** A list from what is kept while it is `fresh`; past that a kept one no older than `usable` is
 *  answered at once and asked again behind it, for the next look; else asked and waited for, a
 *  kept one standing where the service doesn't answer. Null with nothing. */
async function listed<T>(
  cache: {
    get(key: string): Kept<T> | null | undefined;
    set(key: string, value: Kept<T>): void;
  },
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

/** The older months a span takes in, a few at a time; null when one is missing, since a year with a
 *  month left out would say that month had nothing. The ones that came are kept, so the next ask
 *  is for the rest. */
async function olderMonths(
  span: ReleasesSpan,
  now: number,
  ask: (url: string) => Promise<Fetched>,
): Promise<ReleaseRow[] | null> {
  const left = monthsOf(span, now);
  // a release still gets its corrections for a while after its month
  const settled = spanStart("quarter", now).slice(0, 7);
  const rows: ReleaseRow[] = [];
  let whole = true;
  const next = async (): Promise<void> => {
    for (let month = left.shift(); month; month = left.shift()) {
      const days = { fresh: month < settled ? 30 : 7, usable: 90 };
      const got = await listed(months, month, monthUrl(month), releasesIn, days, ask);
      if (got) for (const r of got) rows.push(r);
      else whole = false;
      // a kept month is read and unpacked in one go: the window's other asks get their turn between
      await new Promise((done) => setImmediate(done));
    }
  };
  await Promise.all(Array.from({ length: MONTHS_AT_ONCE }, next));
  return whole ? rows : null;
}

export interface NewReleasesDeps {
  /** The listening record's lines; none where its switches are off. */
  events(): Promise<readonly ListeningEvent[]>;
  pools(): readonly MediaIndexPools[];
  knownId(name: string): string | null;
  /** The library's name for the artist of a MusicBrainz id (lookups/libraryById). */
  nameOf(id: string): string | null;
  /** Missing album art is on: a release the library lacks shows the Cover Art Archive's cover. */
  covers: boolean;
  /** How far back the ones already out reach; 30 days unsaid. */
  span?: ReleasesSpan;
  ask?: (url: string) => Promise<Fetched>;
  now?: number;
}

/** The new releases by the artists asked for, or with `by` null by the ones that suit: the most
 *  played where they have a few (the library's artists with no plays to go by), else the popular ones.
 *  Undefined when ListenBrainz didn't answer for all of it and nothing is kept in its place. */
export async function newReleases(
  by: ReleasesBy | null,
  deps: NewReleasesDeps,
): Promise<NewReleases | undefined> {
  const ask =
    deps.ask ?? ((url: string) => getJson("listenbrainz", url, undefined, LIST_TIMEOUT_MS));
  const now = deps.now ?? Date.now();
  const span = deps.span ?? "month";
  const [out, coming, older] = await Promise.all([
    listed(lists, "out", listUrl(OUT_DAYS, false), releasesIn, LISTS_STAND, ask),
    listed(lists, "coming", listUrl(COMING_DAYS, true), releasesIn, LISTS_STAND, ask),
    olderMonths(span, now, ask),
  ]);
  if (!out || !coming || !older) return undefined;
  const rows = [...out, ...coming, ...older];
  const from = spanStart(span, now);
  const pools = deps.pools();
  const events = by === "popular" ? [] : await deps.events();

  const theirs = (which: "most" | "library"): NewReleases => {
    const who: Listener = {
      plays: playsByArtist(events),
      // whoever an album is by: a server's list of artists also names every guest on a compilation
      library: new Set(pools.flatMap((p) => p.albums.map((a) => plainKey(a.artist)))),
      knownId: deps.knownId,
      nameOf: deps.nameOf,
    };
    return shown(
      which,
      pickReleases(rows, (r) => weightFor(r, which, who), now, from),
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
    return shown("popular", pickReleases(rows, weigh, now, from));
  };
  const shown = (which: ReleasesBy, picked: ReturnType<typeof pickReleases>): NewReleases => {
    const all = withCopies(picked, pools, deps);
    // by date in both, as the cards read: the newest out first, the soonest coming first (0.20.0; the
    // ones out had stood by their artist's plays, which read as no order at all)
    return {
      by: which,
      out: all
        .filter((r) => r.out)
        .sort((a, b) => b.date.localeCompare(a.date) || a.place - b.place),
      coming: all
        .filter((r) => !r.out)
        .sort((a, b) => a.date.localeCompare(b.date) || a.place - b.place),
    };
  };

  if (by === "popular") return byRank();
  if (by) return theirs(by);
  const mine = theirs(events.length > 0 ? "most" : "library");
  // by the last 30 days whatever the span, so another span never changes whose they are
  const lately = spanStart("month", now);
  if (mine.out.filter((r) => r.date >= lately).length + mine.coming.length >= ENOUGH) return mine;
  return (await byRank()) ?? mine;
}

/**
 * ONE ARTIST'S OWN (0.20.0, Liner Notes' Artist tab: "New album January 15"): what they have on its
 * way, and what came out in the last 30 days that the library doesn't have yet, from the same two
 * lists the Library's new releases are read from, so nothing is asked about the artist. By their
 * MusicBrainz id where it is known, a shared credit's too, else by the name. The ones out first, the
 * newest leading, then the ones coming, the soonest leading. Undefined when ListenBrainz didn't
 * answer and nothing is kept.
 */
export async function releasesOfArtist(
  name: string,
  id: string | null,
  deps: Pick<NewReleasesDeps, "pools" | "nameOf" | "covers" | "ask" | "now">,
): Promise<NewRelease[] | undefined> {
  const ask =
    deps.ask ?? ((url: string) => getJson("listenbrainz", url, undefined, LIST_TIMEOUT_MS));
  const now = deps.now ?? Date.now();
  const [out, coming] = await Promise.all([
    listed(lists, "out", listUrl(OUT_DAYS, false), releasesIn, LISTS_STAND, ask),
    listed(lists, "coming", listUrl(COMING_DAYS, true), releasesIn, LISTS_STAND, ask),
  ]);
  if (!out || !coming) return undefined;
  const want = plainKey(name);
  const theirs = (r: ReleaseRow): boolean =>
    id && r.artistIds.length > 0 ? r.artistIds.includes(id) : plainKey(r.artist) === want;
  const picked = pickReleases(
    [...out, ...coming],
    (r) => (theirs(r) ? 0 : null),
    now,
    spanStart("month", now),
  );
  // one artist's stand in pickReleases' own order: out before coming, the nearest day first
  return withCopies(picked, deps.pools(), deps).filter((r) => !(r.out && r.copy));
}

/** Each release as shown, in the archive's own small size ("<release>/<number>-250.jpg"), or the
 *  library's copy and its cover where it has one (by its matched release group, else by its
 *  title that same year: a band's new self-titled album is not its old one). */
function withCopies(
  picked: ReturnType<typeof pickReleases>,
  pools: readonly MediaIndexPools[],
  { covers, nameOf }: Pick<NewReleasesDeps, "covers" | "nameOf">,
): NewRelease[] {
  // whose albums to look among: the library's own name for them, where a release has another
  const owners = new Map(
    picked.map((r) => [r, (r.artistIds.length === 1 && nameOf(r.artistIds[0])) || r.artist]),
  );
  // each artist's copies found once, from their own albums: a year is several hundred releases, and
  // each looked for in the whole library held the window up
  const wanted = new Set([...owners.values()].map(plainKey));
  const theirs = new Map<string, MediaIndexPools[]>();
  for (const p of pools) {
    const byArtist = new Map<string, MediaIndexPools["albums"]>();
    for (const a of p.albums) {
      const key = plainKey(a.artist);
      if (!wanted.has(key)) continue;
      const had = byArtist.get(key);
      if (had) had.push(a);
      else byArtist.set(key, [a]);
    }
    for (const [key, albums] of byArtist)
      theirs.set(key, [...(theirs.get(key) ?? []), { ...p, albums }]);
  }
  return picked.map((r) => {
    const owner = owners.get(r) ?? r.artist;
    const { byGroup, byTitle } = libraryCopies(
      owner,
      theirs.get(plainKey(owner)) ?? [],
      matchedGroupOf,
    );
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
