// Album context: MusicBrainz release-group search -> release-group lookup
// (genres + Wikipedia via url-rels) -> its releases (label, and the earliest
// one's credits). Shares mb.ts's 1 rps MusicBrainz gate. Results
// cache per artist+album in a bounded disk-persisted LRU (diskCache.ts),
// including DEFINITIVE misses; transient failures return the best partial
// answer but are never cached, so the next request retries. `force` bypasses
// the cache read for the panel's refresh. A credit naming several artists that finds nothing is
// asked again by its lead artist (byLead).
import type { AlbumInfo } from "@shared/model";
import { nameKey } from "@shared/keys";
import { albumCoreKey } from "@shared/songNotes";
import { mbIdIn } from "@shared/mbid";
import { DiskCache } from "./diskCache";
import { withEntryLink } from "./entryLink";
import { creditsLead, joinedLead, leadArtist, looseKey, type MbCredit } from "./leadCredit";
import { standingIn } from "./missLife";
import { STANDING_INC, standingOf, type MbStanding } from "./albumStanding";
import { notesReport, troubleOf } from "./lookupReport";
import {
  MB,
  mbFetch,
  MIN_MATCH_SCORE,
  wikidataEntity,
  wikidataIdIn,
  wikipediaFromRels,
  type Fetched,
} from "./mb";
import { yearLabelsIn, type MbLabeled } from "./releaseLabels";
import { factsOfEntry, factsUnfilled, lookedAt, withFacts } from "./wikidata";
import { readAlbumFacts } from "./wikidataFacts";

/** Albums kept (0.18.0-rc.4: 500 were full inside a month of one listener's albums, some 700, so
 *  Liner Notes and the cover past the streamer asked MusicBrainz again; about 0.6 KB each). */
const CACHE_MAX = 2000;

/** The album as MusicBrainz names its release group: Apple's catalogue (and
 *  so AirPlay's metadata) suffixes singles and EPs — "White Keys - Single",
 *  "Don't Forget About Me, Demos - EP" — while MB titles the release group
 *  "White Keys" and types it. Searched with the suffix, nothing scored high
 *  enough and the miss was cached (found 2026-09-12 on the History screen's
 *  Elsewhere art). The key uses the same form, so a suffixed and a bare
 *  spelling are one entry, and the old suffixed misses are simply unread. */
export function albumSearchTitle(album: string): string {
  return album
    .trim()
    .replace(/\s+-\s+(?:single|ep)\s*$/i, "")
    .trim();
}
/** An album's title as two spellings of it are compared: what an edition adds left off, its letters
 *  and digits alone ("“Heroes”" is "Heroes", "[Led Zeppelin IV]" is "Led Zeppelin IV"); a title
 *  with neither ("( )") as it is. */
export function albumTitleKey(album: string | null | undefined): string {
  const core = albumCoreKey(albumSearchTitle(album ?? ""));
  return looseKey(core) || core;
}
/** A MusicBrainz search's words for an album by its title in a field: as the copy has it, or
 *  without what its edition adds ("OK Computer (Collector's Edition)"), which MusicBrainz leaves
 *  off a release group's title. */
export function albumTitleQuery(field: string, album: string): string {
  const title = albumSearchTitle(album);
  const core = albumCoreKey(title);
  const whole = `${field}:${JSON.stringify(title)}`;
  return looseKey(core) === looseKey(title) || !looseKey(core)
    ? whole
    : `(${whole} OR ${field}:${JSON.stringify(core)})`;
}
export function albumKey(artist: string, album: string): string {
  return `${artist.trim()}|${albumSearchTitle(album)}`.toLowerCase();
}
/** Whether the cache holds a verdict for this album, hit or definitive miss —
 *  for a reader that gets null from fetchAlbumInfo and must know whether that
 *  was an answer or a search that never happened (coverArt). */
export function albumInfoKnown(artist: string, album: string): boolean {
  return keptFor(artist, album) !== undefined;
}

/** The cache's answer without asking anyone: the notes, null for a settled none, or undefined
 *  when nothing is known, or no more than the release group a cover found (groupAlone). */
export function cachedAlbumInfo(artist: string, album: string): AlbumInfo | null | undefined {
  const kept = keptFor(artist, album);
  return kept && groupAlone(kept) ? undefined : kept;
}

/** The release group kept for an album, by its notes or by its cover alone, asking nothing; null with
 *  none. */
export const knownAlbumGroup = (artist: string, album: string): string | null =>
  mbIdIn(keptFor(artist, album)?.musicbrainzUrl, "release-group");

/**
 * A COVER NEEDS THE RELEASE GROUP ALONE (0.20.0): which album it is, for the archive to be asked by.
 * Reading that album's notes for it asked Wikidata and Wikipedia with Liner notes off, though
 * Missing album art sends nothing there, and cost each cover two requests more to MusicBrainz. The
 * group is kept, marked incomplete as no whole answer is, and the notes are read by its id when
 * someone looks (heldFor).
 */
const groupAlone = (a: AlbumInfo): boolean => a.incomplete === true;

/** What is kept for an album, the group a cover found included. A credit of several artists that found
 *  nothing is settled only with its lead artist's answer beside it (byLead); an album found by its
 *  edition's name (byEdition) is that one's. */
function keptFor(artist: string, album: string): AlbumInfo | null | undefined {
  const hit = standing(albumKey(artist, album));
  if (hit !== null) return hit;
  const edition = standing(editionKey(joinedLead(artist) ?? artist, album));
  if (edition) return edition;
  const lead = joinedLead(artist);
  return lead == null ? null : standing(leadKey(lead, album));
}

/** A name search's kept answer: the notes; null for a miss within its life (lookups/missLife: a
 *  release MusicBrainz lists days after it plays is asked again); undefined when nothing stands. */
const standing = (key: string): AlbumInfo | null | undefined => standingIn(cache, key);

/** Where the answer by a joined credit's lead artist is kept, beside the whole credit's miss. */
const leadKey = (lead: string, album: string): string => `lead:${albumKey(lead, album)}`;
/** Where the answer by an edition's own name is kept, beside the search's miss (byEdition). */
const editionKey = (artist: string, album: string): string => `edition:${albumKey(artist, album)}`;
/** Releases a search by an edition's name reads: one edition is often several (a country's, a
 *  format's), and another edition of the same album can stand among them. */
const EDITION_LIMIT = 25;
/** Release groups a lead artist's search reads: the lead's own records of a like title (its
 *  remixes, a deluxe edition) can outscore the one titled as the album. */
const LEAD_LIMIT = 10;
const MAX_GENRES = 4;
const MAX_CREDITS = 6;

const cache = new DiskCache<AlbumInfo>("album", CACHE_MAX);

export interface MbReleaseGroup {
  id: string;
  title: string;
  score?: number;
  "first-release-date"?: string;
  "primary-type"?: string;
  "secondary-types"?: string[];
  "artist-credit"?: MbCredit[];
}

// Same-titled release groups tie on search score, and the plain studio album
// is not always first: Iron Maiden's "The Number of the Beast" surfaces a
// SINGLE (typed Single) and a 2001 documentary DVD (typed Album, on a video
// label). MB has no "canonical album" flag, so rank by the studio album's
// signature: primary type Album beats EP beats Single, NO secondary types
// beats decorated ones (Compilation/Live/Interview/… — DVDs and comps carry
// them), earliest first-release-date breaks what's left. When the playing
// album genuinely IS live/compilation, every same-named candidate carries
// those secondary types, so the middle rule degrades to a no-op.
// (a radio song's cover puts the single before the EP, and says why: radioCover)
const TYPE_RANK: Record<string, number> = { Album: 0, EP: 1, Single: 2 };
export function rgRank(rg: MbReleaseGroup): [number, number, string] {
  return [
    TYPE_RANK[rg["primary-type"] ?? ""] ?? 3,
    (rg["secondary-types"]?.length ?? 0) > 0 ? 1 : 0,
    rg["first-release-date"] || "9999",
  ];
}
/**
 * HOW NEARLY A RELEASE GROUP IS THE ALBUM NAMED (0.20.0), 0 the nearest: titled as it is and credited
 * to its artist, then by the title without what an edition adds, then titled so by an artist of
 * another name (a pen name, another script), then anything else. A search by words brings an
 * artist's longer titles too ("Love Songs" for "Love"), and another artist whose name holds theirs,
 * and by type and date alone an earlier one of those stood for the album. It only puts the nearest
 * first: with none near, the search's best still stands.
 */
function apartFrom(rg: MbReleaseGroup, artist: string, album: string): number {
  const bare = (s: string): string => looseKey(s) || nameKey(s);
  const title =
    bare(rg.title) === bare(albumSearchTitle(album))
      ? 0
      : albumTitleKey(rg.title) === albumTitleKey(album)
        ? 1
        : null;
  if (title == null) return 6;
  const credit = rg["artist-credit"] ?? [];
  const lead = looseKey(leadArtist(artist));
  const names = credit.flatMap((a) => [a.name, a.artist?.name]).map((n) => looseKey(n ?? ""));
  if (names.some((n) => n !== "" && (n === lead || n === looseKey(artist)))) return 2 * title;
  return creditsLead(credit, lead) ? 2 * title + 1 : 4 + title;
}
function pickReleaseGroup(
  candidates: MbReleaseGroup[],
  artist: string,
  album: string,
): MbReleaseGroup | undefined {
  const rank = (rg: MbReleaseGroup) => [apartFrom(rg, artist, album), ...rgRank(rg)];
  return [...candidates].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] !== rb[i]) return ra[i] < rb[i] ? -1 : 1;
    }
    return 0;
  })[0];
}

interface MbTag {
  name?: string;
  count?: number;
}

interface MbRelease extends MbLabeled {
  relations?: MbCreditRel[];
}

interface MbCreditRel {
  type?: string;
  artist?: { name?: string };
}

/** Whether a held answer is behind what a look now shows (0.17.0-rc.5): saved before its secondary
 *  types, its Wikidata entry, where it stands (albumStanding) or its label (releaseLabels) were read
 *  as they are now. The one test the lookup and the export share. */
export function albumBehind(a: AlbumInfo): boolean {
  return (
    a.wikidata === undefined ||
    a.secondaryTypes === undefined ||
    a.genresCurated === undefined ||
    a.series === undefined ||
    a.yearLabels === undefined ||
    (a.wikidata === null && !a.entryAsked)
  );
}

/** An answer's genres: MusicBrainz's curated genres, most voted first, never its free tags (which
 *  carry anyone's words: "alternativealternative", "offizielle charts"). */
export function genresOf(body: { genres?: MbTag[] }): string[] {
  return (body.genres ?? [])
    .filter((t) => t.name && (t.count ?? 0) > 0)
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    .slice(0, MAX_GENRES)
    .map((t) => t.name as string);
}

/** Whether a held answer needs a look before it is a whole record (0.17.0-rc.5): it is behind, or
 *  its facts aren't read or named yet. The export asks again for one with fill, and says the gap
 *  without. */
export function albumNeedsLook(a: AlbumInfo): boolean {
  return albumBehind(a) || factsUnfilled(a.wikidata, a.wikidataFacts);
}

/**
 * A HELD ANSWER TOPPED UP (0.17.0-rc.5): asked again by its release group's id, for what is new
 * alone (its secondary types, where it stands, its label and its Wikidata link, then the entry and
 * the names, and the article's words where it had none).
 * Everything held
 * is kept, and no search is made, so an album once found is never saved as nothing found. A
 * request that fails keeps the held answer (asked again on the next look); an id MusicBrainz no
 * longer knows marks the new facts as none.
 */
async function toppedUp(
  key: string,
  held: AlbumInfo,
  ask: (url: string) => Promise<Fetched>,
): Promise<AlbumInfo> {
  const id = mbIdIn(held.musicbrainzUrl, "release-group");
  const got = id
    ? await ask(`${MB}/ws/2/release-group/${id}?inc=url-rels+genres+${STANDING_INC}&fmt=json`)
    : ({ kind: "missing" } as const);
  if (got.kind === "error") return held;
  let next: AlbumInfo;
  // an article that didn't answer is asked for again on the next look
  let whole = true;
  if (got.kind === "missing") {
    next = {
      ...held,
      secondaryTypes: [],
      wikidata: null,
      wikidataFacts: null,
      genresCurated: true,
      yearLabels: [],
      entryAsked: true,
      ...standingOf({}),
    };
  } else {
    const body = got.body as MbStanding & {
      "secondary-types"?: string[];
      genres?: MbTag[];
    };
    const releases = held.yearLabels ? null : await releasesOf(id, ask);
    if (releases === undefined) return held;
    const yearLabels = yearLabelsIn(releases ?? []);
    const links = await withEntryLink(body.relations ?? [], "release-group", id);
    const qid = wikidataIdIn(links.rels);
    // an article found now, where it had no words
    const wiki = held.summary ? null : await wikipediaFromRels(links.rels, { readEntity: true });
    whole = wiki?.definitive ?? true;
    const entity = wiki ? wiki.entity : qid ? await wikidataEntity(qid) : null;
    next = {
      ...held,
      ...(releases && {
        yearLabels,
        // none known to MusicBrainz: the one held stands
        label: releases.length ? (yearLabels[0]?.name ?? null) : held.label,
      }),
      ...(wiki?.summary && { summary: wiki.summary, wikipediaUrl: wiki.wikipediaUrl }),
      entryAsked: links.settled,
      secondaryTypes: body["secondary-types"] ?? [],
      genres: genresOf(body),
      genresCurated: true,
      ...standingOf(body),
      wikidata: qid,
      wikidataFacts: factsOfEntry(qid, entity, readAlbumFacts),
    };
  }
  next = await withFacts(next, readAlbumFacts);
  if (whole) cache.set(key, next);
  return next;
}

/** An album's releases, a page of them, with their labels and credits; undefined when MusicBrainz
 *  didn't answer. */
async function releasesOf(
  id: string | null,
  ask: (url: string) => Promise<Fetched>,
): Promise<MbRelease[] | undefined> {
  if (!id) return [];
  const got = await ask(
    `${MB}/ws/2/release?release-group=${encodeURIComponent(id)}&inc=labels+artist-rels&limit=100&fmt=json`,
  );
  if (got.kind === "error") return undefined;
  return got.kind === "ok" ? ((got.body as { releases?: MbRelease[] }).releases ?? []) : [];
}

/** A release group's own lookup: its links, its genres and where it stands. */
const groupLookupUrl = (id: string): string =>
  `${MB}/ws/2/release-group/${encodeURIComponent(id)}?inc=url-rels+genres+${STANDING_INC}&fmt=json`;

/** An answer's start from a release group as a search or its own lookup names it. */
function baseOf(g: MbReleaseGroup): AlbumInfo {
  return {
    title: g.title,
    year: g["first-release-date"]?.slice(0, 4) || null,
    type: g["primary-type"] ?? null,
    secondaryTypes: g["secondary-types"] ?? [],
    label: null,
    yearLabels: [],
    genres: [],
    genresCurated: true,
    credits: [],
    summary: null,
    wikipediaUrl: null,
    musicbrainzUrl: `https://musicbrainz.org/release-group/${g.id}`,
    wikidata: null,
    wikidataFacts: null,
  };
}

/**
 * Fills an answer from its group's lookup: its genres, its Wikipedia summary and Wikidata entry,
 * its label (releaseLabels) and the earliest dated release's credits (recording-level credits would
 * cost a query burst against MusicBrainz's one a second, so they stay out). Whether every answer
 * came (an unanswered one shows the partial, and is asked again later).
 */
async function filledFrom(
  result: AlbumInfo,
  lookupGot: Fetched,
  ask: (url: string) => Promise<Fetched>,
): Promise<boolean> {
  if (lookupGot.kind !== "ok") return false;
  let definitive = true;
  const body = lookupGot.body as Partial<MbReleaseGroup> &
    MbStanding & {
      genres?: MbTag[];
    };
  // a group found through one of its releases (byEdition) came without them
  result.year ??= body["first-release-date"]?.slice(0, 4) || null;
  result.type ??= body["primary-type"] ?? null;
  result.genres = genresOf(body);
  Object.assign(result, standingOf(body));

  const id = mbIdIn(result.musicbrainzUrl, "release-group");
  const links = await withEntryLink(body.relations ?? [], "release-group", id);
  result.entryAsked = links.settled;
  const wiki = await wikipediaFromRels(links.rels, { readEntity: true });
  result.summary = wiki.summary;
  result.wikipediaUrl = wiki.wikipediaUrl;
  result.wikidata = wiki.wikidata;
  result.wikidataFacts = factsOfEntry(wiki.wikidata, wiki.entity, readAlbumFacts);
  if (!wiki.definitive) definitive = false;

  const releases = await releasesOf(id, ask);
  if (!releases) return false;
  result.yearLabels = yearLabelsIn(releases);
  result.label = result.yearLabels[0]?.name ?? null;
  const first = [...releases].sort((a, b) => ((a.date || "9999") < (b.date || "9999") ? -1 : 1))[0];
  const seen = new Set<string>();
  for (const r of first?.relations ?? []) {
    const name = r.artist?.name;
    if (!r.type || !name) continue;
    const role = r.type[0].toUpperCase() + r.type.slice(1);
    const dedupe = `${role}|${name}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    result.credits.push({ role, name });
    if (result.credits.length >= MAX_CREDITS) break;
  }
  return definitive;
}

/**
 * A MATCHED ALBUM'S NOTES (0.18.0, Fable's second read 3): read by the release group of the
 * release its copy was matched to, not by a search on its names, so the screen's two leaves are
 * about one record and an album the match knows exactly is never "nothing found" for a missed
 * search. Kept under the group's id, beside the name-searched answers. For someone looking.
 */
export async function fetchAlbumInfoOfGroup(
  id: string,
  force = false,
): Promise<AlbumInfo | null | undefined> {
  // a refresh asks past the gate's last minute too, here and by the names (fetchAlbumInfo)
  const ask = (url: string): Promise<Fetched> => mbFetch(url, true, force);
  const key = `rg:${id}`;
  if (!force && cache.has(key)) {
    const hit = cache.get(key) ?? null;
    if (!hit) return null;
    return albumBehind(hit) ? toppedUp(key, hit, ask) : lookedAt(cache, key, hit, readAlbumFacts);
  }
  const got = await ask(groupLookupUrl(id));
  if (got.kind === "error") {
    notesReport(`release group ${id}: couldn't ask, ${troubleOf(got)}`);
    return undefined;
  }
  if (got.kind !== "ok") {
    cache.set(key, null);
    return null;
  }
  let result = baseOf({ ...(got.body as MbReleaseGroup), id });
  const definitive = await filledFrom(result, got, ask);
  result = await withFacts(result, readAlbumFacts);
  if (definitive) cache.set(key, result);
  else {
    result.incomplete = true;
    notesReport(`release group ${id}: shown without part of its notes, asked again`);
  }
  return result;
}

/** The notes of a release group found by its names, kept under the key when every request was
 *  answered. */
async function notesOf(
  key: string,
  group: AlbumInfo,
  ask: (url: string) => Promise<Fetched>,
  told: string,
): Promise<AlbumInfo> {
  let result: AlbumInfo = { ...group, incomplete: undefined };
  const id = mbIdIn(group.musicbrainzUrl, "release-group") ?? "";
  // Only a conclusion built purely from real answers goes into the cache.
  const definitive = await filledFrom(result, await ask(groupLookupUrl(id)), ask);
  result = await withFacts(result, readAlbumFacts);
  if (definitive) cache.set(key, result);
  else {
    // shown as far as it goes, never kept: the view asks again (components/notes/useNotes)
    result.incomplete = true;
    notesReport(`${told}: shown without part of its notes, asked again`);
  }
  return result;
}

/** A held answer as a reader takes it: for someone looking (0.17.0-rc.5) its Wikidata facts
 *  filled, one saved before they were read topped up by its release group's id (toppedUp), and one
 *  a cover found read whole by it (groupAlone), never searched for again; a cover takes the answer
 *  as it is. */
async function heldFor(
  key: string,
  hit: AlbumInfo | null,
  ask: (url: string) => Promise<Fetched>,
  urgent: boolean,
  told: string,
): Promise<AlbumInfo | null> {
  if (!hit || !urgent) return hit;
  if (groupAlone(hit)) return notesOf(key, hit, ask, told);
  return albumBehind(hit) ? toppedUp(key, hit, ask) : lookedAt(cache, key, hit, readAlbumFacts);
}

/**
 * One release-group search and, when a group passes, its notes for someone looking (notesOf), or the
 * group alone for a cover (groupAlone). A search that found nothing is an answer, and its null is
 * kept. Undefined when the search itself went unanswered: nothing to show, nothing to remember.
 */
async function searchedFor(
  key: string,
  query: string,
  limit: number,
  /** Whose album is asked for, and its name: the nearest to them is taken (apartFrom). */
  artist: string,
  album: string,
  passes: (rg: MbReleaseGroup) => boolean,
  ask: (url: string) => Promise<Fetched>,
  urgent: boolean,
  /** The album as the log names it ("Artist - Album"). */
  told: string,
): Promise<AlbumInfo | null | undefined> {
  const searchGot = await ask(
    `${MB}/ws/2/release-group?query=${encodeURIComponent(query)}&fmt=json&limit=${limit}`,
  );
  if (searchGot.kind !== "ok") {
    // told only for someone looking: cover art for a list scrolling past would fill the log
    if (urgent) notesReport(`${told}: couldn't ask, ${troubleOf(searchGot)}`);
    return undefined;
  }
  const candidates = (
    (searchGot.body as { "release-groups"?: MbReleaseGroup[] })["release-groups"] ?? []
  ).filter((rg) => (rg.score ?? 0) >= MIN_MATCH_SCORE && passes(rg));
  const match = pickReleaseGroup(candidates, artist, album);

  // no match / low score with an OK search: an answer — cache the null
  if (!match) {
    cache.set(key, null);
    return null;
  }
  const group: AlbumInfo = { ...baseOf(match), incomplete: true };
  if (urgent) return notesOf(key, group, ask, told);
  cache.set(key, group);
  return group;
}

/**
 * AN ALBUM CREDITED TO SEVERAL ARTISTS (0.18.0), when the whole credit found nothing. AirPlay
 * joins the names its own way ("NURKO & Dia Frampton") and MusicBrainz its own ("NURKO feat. Dia
 * Frampton"), so the whole credit can miss a record MusicBrainz has. Searched again by the lead
 * artist, a release group counts only when titled as the album (letters and digits compared) and
 * credited to the lead: "Faith (The Remixes)" never stands for "Faith", nor another artist's
 * record of the same name for this one. Kept under its own key beside the whole credit's miss,
 * so a miss kept before the lead was asked has none beside it, and is asked again.
 */
/**
 * WHETHER THE ALBUM IS THE LEAD ARTIST'S (0.18.0-rc.4): its release group, as MusicBrainz has it,
 * found by the lead's name and credited to them (byLead's strict rule), for Liner Notes' Artist tab
 * on a track a shared credit names (artistInfo creditArtist). Undefined when MusicBrainz didn't
 * answer; kept as byLead keeps it, so asking again costs nothing.
 */
export async function albumIsLeads(lead: string, album: string): Promise<boolean | undefined> {
  if (!lead.trim() || !albumSearchTitle(album)) return false;
  const ask = (url: string): Promise<Fetched> => mbFetch(url, true);
  const found = await byLead(lead, album, false, ask, true);
  return found === undefined ? undefined : found !== null;
}

async function byLead(
  lead: string,
  album: string,
  force: boolean,
  ask: (url: string) => Promise<Fetched>,
  urgent: boolean,
): Promise<AlbumInfo | null | undefined> {
  const key = leadKey(lead, album);
  const kept = force ? undefined : standing(key);
  const title = albumSearchTitle(album);
  const told = `"${lead} - ${title}"`;
  if (kept !== undefined) return heldFor(key, kept, ask, urgent, told);
  const named = looseKey(title);
  const who = looseKey(lead);
  const query = `releasegroup:${JSON.stringify(title)} AND artist:${JSON.stringify(lead)}`;
  const found = await searchedFor(
    key,
    query,
    LEAD_LIMIT,
    lead,
    album,
    (rg) => looseKey(rg.title) === named && creditsLead(rg["artist-credit"], who),
    ask,
    urgent,
    told,
  );
  return found;
}

/**
 * AN ALBUM NAMED AS ONE OF ITS EDITIONS (0.20.0), when no release group has its name: "My Soft
 * Machine (Deluxe)" is a release of "My Soft Machine", and some editions have a name all their own.
 * A search over release groups knows only the album's name, so an edition played from a streaming
 * service was nothing found. A release counts when it is titled as the album, its own edition's
 * words included, or else as the album without them, and credited to its artist. Asked only for
 * someone looking, one request after a miss, and kept under its own key beside it, so a miss kept
 * before editions were asked for has none beside it and is asked again.
 */
async function byEdition(
  artist: string,
  album: string,
  force: boolean,
  ask: (url: string) => Promise<Fetched>,
): Promise<AlbumInfo | null | undefined> {
  const key = editionKey(artist, album);
  const told = `"${artist} - ${album}"`;
  const kept = force ? undefined : standing(key);
  if (kept !== undefined) return heldFor(key, kept, ask, true, told);
  const query = `${albumTitleQuery("release", album)} AND artist:${JSON.stringify(artist)}`;
  const got = await ask(
    `${MB}/ws/2/release?query=${encodeURIComponent(query)}&fmt=json&limit=${EDITION_LIMIT}`,
  );
  if (got.kind !== "ok") {
    notesReport(`${told}: couldn't ask, ${troubleOf(got)}`);
    return undefined;
  }
  const group = editionGroup(
    (got.body as { releases?: MbEdition[] }).releases ?? [],
    artist,
    album,
  );
  if (!group) {
    cache.set(key, null);
    return null;
  }
  return notesOf(key, { ...baseOf(group), incomplete: true }, ask, told);
}

/** A release as a search lists it: its title, whose it is, and its release group. */
export interface MbEdition {
  title?: string;
  score?: number;
  "artist-credit"?: MbCredit[];
  "release-group"?: Partial<MbReleaseGroup>;
}

/** The release group of the edition named: a release titled as the album is before one titled as it
 *  is without its edition's words, then the likelier group (rgRank); null with none its artist's. */
export function editionGroup(
  releases: readonly MbEdition[],
  artist: string,
  album: string,
): MbReleaseGroup | null {
  const named = looseKey(albumSearchTitle(album));
  const who = looseKey(artist);
  const found: { rank: number; group: MbReleaseGroup }[] = [];
  for (const r of releases) {
    const g = r["release-group"];
    if (!g?.id || !r.title || (r.score ?? 0) < MIN_MATCH_SCORE) continue;
    if (!creditsLead(r["artist-credit"], who)) continue;
    const whole = named !== "" && looseKey(r.title) === named;
    if (!whole && albumTitleKey(r.title) !== albumTitleKey(album)) continue;
    const group = { ...g, id: g.id, title: g.title ?? r.title };
    const [type, decorated] = rgRank(group);
    found.push({ rank: (whole ? 0 : 100) + type * 10 + decorated, group });
  }
  // the search's own order stands between two as near
  return found.sort((a, b) => a.rank - b.rank)[0]?.group ?? null;
}

export async function fetchAlbumInfo(
  artist: string,
  album: string,
  force = false,
  /** Someone asked (the panel's Album tab, an agent): the gate's urgent lane, and the album's
   *  notes. Cover art for a list scrolling past waits its turn, and is told the release group
   *  alone (groupAlone). */
  urgent = false,
): Promise<AlbumInfo | null | undefined> {
  const ask = (url: string): Promise<Fetched> => mbFetch(url, urgent, force);
  if (!artist.trim() || !albumSearchTitle(album)) return null;
  const found = await byNames(artist, album, force, ask, urgent);
  if (found !== null) return found;
  const whose = joinedLead(artist) ?? artist;
  // a cover asks nothing more, and reads the group someone looking found
  return urgent
    ? byEdition(whose, album, force, ask)
    : (standing(editionKey(whose, album)) ?? null);
}

/** The album its release group's name finds: by the whole credit, then by its lead artist. */
async function byNames(
  artist: string,
  album: string,
  force: boolean,
  ask: (url: string) => Promise<Fetched>,
  urgent: boolean,
): Promise<AlbumInfo | null | undefined> {
  const key = albumKey(artist, album);
  const lead = joinedLead(artist);
  const told = `"${artist} - ${album}"`;
  const hit = force ? undefined : standing(key);
  if (hit !== undefined) {
    // a credit of several artists that found nothing is answered by its lead artist (byLead)
    if (hit == null && lead != null) return byLead(lead, album, false, ask, urgent);
    return heldFor(key, hit, ask, urgent, told);
  }

  const query = `releasegroup:${JSON.stringify(albumSearchTitle(album))} AND artist:${JSON.stringify(artist)}`;
  const whole = await searchedFor(key, query, 5, artist, album, () => true, ask, urgent, told);
  // unanswered, a shared credit stands on its lead artist's album where byLead already found it,
  // asking nothing more: an album whose every track names other guests is one record, and its
  // cover and notes come through while MusicBrainz is busy (the whole credit is asked next time)
  if (whole === undefined && lead != null && !force && cache.get(leadKey(lead, album)))
    return byLead(lead, album, false, ask, urgent);
  // a search that went unanswered asks nothing more and says so: MusicBrainz is busy or away
  if (whole !== null || lead == null) return whole;
  return byLead(lead, album, force, ask, urgent);
}
