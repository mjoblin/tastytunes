// Track context: who is actually ON the playing recording. A track the library holds on an album
// copy matched to its release (0.18.0, lookups/releaseTrack) is read from the release's kept
// answer, which holds every track's recording, credits and song: no MusicBrainz call (the first
// track of a copy not yet matched makes its match). Any other track: MusicBrainz
// recording search -> recording lookup (performer + production relationships)
// -> linked work lookup (composer/lyricist). Three calls through mb.ts's
// 1 rps gate, so a lookup takes a few seconds cold; results cache per
// artist+album+title in a bounded disk-persisted LRU, including DEFINITIVE
// misses. Transient failures return the best partial answer but are never
// cached, so the next request retries. `force` bypasses the cache read for
// the panel's refresh.
//
// This is deliberately a PER-TRACK fetch — the album tab keeps skipping
// recording-level credits because fetching them for a whole album is a
// request burst against the same budget; one playing track is not.
import { readoutDisc } from "@shared/model";
import type { MediaNode, TrackCredit, TrackInfo, TrackInfoQuery } from "@shared/model";
import { DiskCache } from "./diskCache";
import { MB, hitsWithoutVideos, mbFetch, wikipediaFromRels, type Fetched } from "./mb";
import { factsOfEntry, factsUnfilled, lookedAt, withFacts } from "./wikidata";
import { readSongFacts } from "./wikidataFacts";
import { nameKey, plainKey } from "@shared/keys";
import { yearOf } from "@shared/dates";
import { albumCoreKey } from "@shared/songNotes";
import { matchedTrackOf, type MatchedTrack } from "./releaseTrack";
import { onMatchKept } from "./albumMatch";
import { filedTitle } from "@shared/versionNotes";
import { albumSearchTitle, albumTitleKey, albumTitleQuery } from "./albumInfo";
import { creditsLead, joinedLead, looseKey, type MbCredit } from "./leadCredit";
import { notesReport, troubleOf } from "./lookupReport";
import { missStands, standingIn } from "./missLife";

/** The playing track's credits are asked for by the panel's tab: the urgent lane. */
/** `force` (the refresh) asks past the gate's last minute too, which would hand back what is being
 *  refreshed. */
const asker =
  (force: boolean) =>
  (url: string): Promise<Fetched> =>
    mbFetch(url, true, force);

const CACHE_MAX = 1000;

// version 2 (0.17.0): the saved answers from before were wrong where a music video topped the
// search (saved as nothing found) and carry no song summary, so they are set aside once.
// version 3 (0.17.0-rc.5): the search saw five hits and exact titles only, so a song MusicBrainz
// titles by its movements was matched to a later mix of it (its date, its credits, no video);
// those answers are set aside once and looked up again on their next look
// version 4 (0.18.0): a credit carries its person's MusicBrainz id, so a name leads to them and
// not a namesake; the answers kept before carry none
const cache = new DiskCache<TrackInfo>("track", CACHE_MAX, 4);
/** The hits the search answers with, MusicBrainz's most: a song's most released recording comes
 *  last (A Day in the Life's 47th of 55), past its later mixes, editions, live takes and copies;
 *  still one request (under 700 KB for most songs, 1.5 MB at the most measured). */
const SEARCH_HITS = 100;
/** Lengths this close are the same recording's (a mix, a remaster), as far as length can tell. */
const SAME_LENGTH_MS = 2000;

export interface MbRecording {
  id: string;
  title: string;
  score?: number;
  /** Recording length in ms. */
  length?: number;
  video?: boolean;
  /** When the recording first came out ("1997-01-29", or a year alone). */
  "first-release-date"?: string;
  releases?: Array<{ title?: string; date?: string }>;
  "artist-credit"?: MbCredit[];
}

/** Whether a recording's title is the playing one's: the same, or the playing one followed by
 *  ": …", MusicBrainz's way of titling a suite by its movements ("Jesus of Suburbia: I. Jesus of
 *  Suburbia / II. City of the Damned / …"); by the playing title as it stands or as MusicBrainz
 *  files it (filedTitle: "Come Together - Remastered 2009" is "Come Together"). Anything else is
 *  another title. */
export const sameSongTitle = (recording: string, playing: string): boolean =>
  titledAs(recording, playing) || titledAs(recording, filedTitle(playing));

function titledAs(recording: string, title: string): boolean {
  const want = plainKey(title);
  if (plainKey(recording) === want) return true;
  const colon = recording.indexOf(": ");
  return colon > 0 && plainKey(recording.slice(0, colon)) === want;
}

/** The search's hits that may be the playing track: the videos out before the score is judged
 *  (mb's hitsWithoutVideos: a video of the song topping the search had left the recording itself
 *  under the bar, saved as nothing found), and a hit titled as the song (sameSongTitle) whatever
 *  its score. MusicBrainz scores a song's well-known recording lowest: a long title scores low,
 *  and so does a recording on many releases, so the one on hundreds of releases comes last while
 *  a copy added on one scores 100 ("Song 2" from Blur: 65 on 242 releases, 100 on one). The query
 *  already holds the artist and the album. A hit with another title still needs the bar, so a
 *  file titled with a suffix no hit has ("Song (Remastered)") is still answered. */
export function trackCandidates(hits: readonly MbRecording[], title: string): MbRecording[] {
  const sameTitle = (r: MbRecording): boolean => sameSongTitle(r.title, title);
  const titled = hits.filter((r) => !r.video && sameTitle(r));
  return [...hitsWithoutVideos(hits, sameTitle), ...titled].filter(
    (r, i, all) => all.findIndex((o) => o.id === r.id) === i,
  );
}

// Same-titled recordings tie on search score (studio take, live takes, edits, re-recordings,
// later mixes, copies added on one release), and the score itself favors the strays (above).
// What decides, in order: whether the named album is among the recording's releases; whether
// it is titled as the song, before another title ("So What (5.0 mix)"); among those within
// SAME_LENGTH_MS of what is playing (any, with no length to go by), the earliest year, the
// original before a later mix, remaster or copy (by year, so "1982" alone is no earlier than
// 1982-11-30), then the one on the most releases, the well-known one; then the nearest length
// (studio vs live vs single edit usually differ by seconds). Missing length ranks last.
export function pickRecording(
  candidates: MbRecording[],
  title: string,
  album: string | null,
  durationSecs: number | null,
): MbRecording | undefined {
  const albumKey = album != null ? plainKey(album) : null;
  // the same album in another edition counts next ("Abbey Road (Remastered)" is "Abbey Road")
  const anyEdition = album != null ? albumTitleKey(album) : null;
  const rank = (
    r: MbRecording,
  ): {
    onAlbum: number;
    titled: number;
    delta: number;
    near: boolean;
    year: number;
    on: number;
  } => {
    const on = (r.releases ?? []).flatMap((rel) => (rel.title != null ? [rel.title] : []));
    const onAlbum = albumKey != null && on.some((t) => plainKey(t) === albumKey);
    const onEdition = anyEdition != null && on.some((t) => albumTitleKey(t) === anyEdition);
    const delta =
      durationSecs != null && r.length != null
        ? Math.abs(r.length - durationSecs * 1000)
        : Number.MAX_SAFE_INTEGER;
    return {
      onAlbum: onAlbum ? 0 : onEdition ? 1 : 2,
      // as it plays before as it is filed: a radio edit MusicBrainz lists as one is that one
      titled: titledAs(r.title, title) ? 0 : sameSongTitle(r.title, title) ? 1 : 2,
      delta,
      near: durationSecs == null || delta <= SAME_LENGTH_MS,
      year: yearOf(r["first-release-date"]) ?? Number.MAX_SAFE_INTEGER,
      on: (r.releases ?? []).length,
    };
  };
  return [...candidates]
    .filter((r) => !r.video)
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      if (ra.onAlbum !== rb.onAlbum) return ra.onAlbum - rb.onAlbum;
      if (ra.titled !== rb.titled) return ra.titled - rb.titled;
      if (ra.near && rb.near) {
        if (ra.year !== rb.year) return ra.year - rb.year;
        if (ra.on !== rb.on) return rb.on - ra.on;
      }
      return ra.delta - rb.delta;
    })[0];
}

/** The year the playing album first came out, among the recording's releases of that title
 *  (any edition: "Blur (Remastered)" is Blur), the earliest dated one; null with none. */
function albumYearOf(r: MbRecording, album: string | null): number | null {
  if (album == null) return null;
  const want = albumCoreKey(album);
  const years = (r.releases ?? [])
    .filter((rel) => rel.title != null && albumCoreKey(rel.title) === want)
    .map((rel) => yearOf(rel.date))
    .filter((y): y is number => y != null);
  return years.length ? Math.min(...years) : null;
}

interface MbArtistRel {
  type?: string;
  url?: { resource?: string };
  "target-type"?: string;
  attributes?: string[];
  artist?: { id?: string; name?: string };
  /** The song; a release's answer carries the song's own links with it. */
  work?: { id?: string; relations?: MbArtistRel[] };
}

// MB relationship types -> the drawer's three groups. Instruments and vocal
// types arrive as relationship ATTRIBUTES ("guitar", "lead vocals") — those
// beat the bare type as the shown role. Anything unrecognised lands in
// production with its type capitalised, so new MB vocabulary degrades to
// "shown under a plain name", never to "silently dropped".
const PERFORMER_TYPES = new Set([
  "instrument",
  "vocal",
  "performer",
  "conductor",
  "orchestra",
  "performing orchestra",
  "chorus master",
  "concertmaster",
]);
const WRITING_TYPES = new Set([
  "composer",
  "lyricist",
  "writer",
  "librettist",
  "translator",
  "arranger",
  "instrument arranger",
  "vocal arranger",
  "orchestrator",
]);
const PRODUCTION_LABELS: Record<string, string> = {
  producer: "Producer",
  mix: "Mixing",
  recording: "Recording",
  mastering: "Mastering",
  engineer: "Engineering",
  programming: "Programming",
  editor: "Editing",
  "sound effects": "Sound effects",
  sound: "Sound",
  audio: "Audio",
  balance: "Balance",
  remixer: "Remixing",
};

function labelOf(rel: MbArtistRel): string {
  const attr = rel.attributes?.filter((a) => a.trim()).join(", ");
  const base = attr || rel.type || "";
  return base ? base[0].toUpperCase() + base.slice(1) : "";
}

/** A credit's kind and its shown role, from MusicBrainz's link to an artist (one home: the Track
 *  tab's credits and the library's index of who is on what, lookups/creditIndex); null for a link
 *  that names no role, or one that is not about making the music (a sleeve's design or photography,
 *  "samples from artist", a booking). */
export function creditRole(
  rel: Pick<MbArtistRel, "type" | "attributes">,
): { kind: "performers" | "production" | "writing"; role: string } | null {
  const type = rel.type?.toLowerCase();
  if (!type) return null;
  let kind: "performers" | "production" | "writing";
  let role: string;
  if (PERFORMER_TYPES.has(type)) {
    kind = "performers";
    role = type === "vocal" || type === "instrument" ? labelOf(rel) : labelOf({ type });
  } else if (WRITING_TYPES.has(type)) {
    kind = "writing";
    role = labelOf({ type });
  } else if (type in PRODUCTION_LABELS) {
    kind = "production";
    role = PRODUCTION_LABELS[type];
  } else return null;
  return role ? { kind, role } : null;
}

function collect(
  rels: MbArtistRel[],
  into: { performers: TrackCredit[]; production: TrackCredit[]; writing: TrackCredit[] },
  seen: Set<string>,
): void {
  for (const rel of rels) {
    const name = rel.artist?.name;
    const credit = name ? creditRole(rel) : null;
    if (!name || !credit) continue;
    const key = `${credit.role}|${name}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    into[credit.kind].push({ role: credit.role, name, id: rel.artist?.id ?? null });
  }
}

/** The cache's key for a recording, or null when the query names none. The album as MusicBrainz
 *  names it (albumSearchTitle: Apple's " - Single" and " - EP" off), so a suffixed and a bare
 *  spelling are one entry, and the misses kept under the suffix (every one: the search with it
 *  found nothing) are simply unread and asked again. */
function trackKey(query: TrackInfoQuery): string | null {
  const artist = query.artist.trim();
  const title = query.title.trim();
  if (!artist || !title) return null;
  return `${artist}|${albumSearchTitle(query.album ?? "")}|${title}`.toLowerCase();
}
/** Where the answer by a joined credit's lead artist is kept, beside the whole credit's miss. */
const leadKey = (query: TrackInfoQuery, lead: string): string | null => {
  const key = trackKey({ ...query, artist: lead });
  return key == null ? null : `lead:${key}`;
};

/** Forgets the held answers for an album copy's tracks: its release changed, or it was matched to
 *  one after its tracks were looked up by name, so each is read from the release next. By every
 *  spelling a look could have asked with and still been read from this copy (shared/model
 *  copiesOfTrack: names alike by nameKey, a disc's marker on the album's), so an answer kept under
 *  the streamer's own spelling goes with the files'. */
export function forgetAlbumTracks(album: MediaNode, tracks: readonly MediaNode[]): void {
  const named = (names: ReadonlyArray<string | null | undefined>): string[] =>
    names.filter((n): n is string => !!n?.trim());
  const albums = named([album.title, ...tracks.map((t) => t.album)]);
  const artists = named([album.artist, ...tracks.flatMap((t) => [t.artist, t.albumArtist])]);
  const isAlbum = new Set(albums.map((n) => nameKey(albumSearchTitle(n))));
  const isArtist = new Set(
    named([...artists, ...artists.map((n) => joinedLead(n.trim()))]).map(nameKey),
  );
  const isTitle = new Set(tracks.map((t) => nameKey(t.title)));
  for (const key of cache.keys()) {
    const [artist, on, ...title] = key.replace(/^lead:/, "").split("|");
    if (!isTitle.has(nameKey(title.join("|"))) || !isArtist.has(nameKey(artist))) continue;
    if (isAlbum.has(nameKey(on)) || isAlbum.has(nameKey(readoutDisc(on)?.base ?? on)))
      cache.delete(key);
  }
}
// every match made, by the pass or a look, lets the album's name-read answers go
onMatchKept(forgetAlbumTracks);

/** The cache's verdict without asking anyone: the credits, null for a settled none within its life
 *  (lookups/missLife), or undefined when nothing is known. A credit of several artists that found
 *  nothing is answered by its lead artist's answer beside it (byLead). */
export function cachedTrackInfo(query: TrackInfoQuery): TrackInfo | null | undefined {
  const key = trackKey(query);
  const hit = key != null ? cache.get(key) : undefined;
  if (key == null || hit !== null) return hit;
  const whole = standingIn(cache, key);
  const lead = joinedLead(query.artist.trim());
  const byLeadKey = lead != null ? leadKey(query, lead) : null;
  if (byLeadKey == null) return whole;
  const theirs = standingIn(cache, byLeadKey);
  return theirs === null ? whole : theirs;
}

/** How the recording performs its one song: the attributes MusicBrainz marks on its link to that
 *  work ("cover", "live"); empty with no one song (none, or a medley of several). */
function performanceOf(rels: MbArtistRel[], workIds: readonly string[]): string[] {
  if (workIds.length !== 1) return [];
  const link = rels.find((r) => r.work?.id === workIds[0]);
  return (link?.attributes ?? []).map((a) => a.toLowerCase());
}

/** Whether a held answer needs a look before it is a whole record (0.17.0-rc.5): its song's facts
 *  aren't read or named yet. The export asks again for one with fill, and says the gap without.
 *  (Every answer the cache holds since its version 3 was looked up whole, so none is behind the
 *  way rc.5's top-up repaired; a later version that reads more of a track bumps the version.) */
export function trackNeedsLook(a: TrackInfo): boolean {
  return factsUnfilled(a.wikidata, a.wikidataFacts);
}

/**
 * Fills a recording's answer from its links: its credits, how it performs its song, and the
 * song's writers, summary and facts. A medley links several songs: the first's writers are read
 * (one hop is the budget this tab has), and no summary, since the first song is one part of it.
 * `songLinks` are the song's own links, asked for (the search path) or read from the release's
 * answer; null when they didn't answer. Whether every answer came.
 */
async function fillFromLinks(
  result: TrackInfo,
  rels: MbArtistRel[],
  songLinks: (workId: string) => Promise<MbArtistRel[] | null>,
): Promise<boolean> {
  const seen = new Set<string>();
  collect(
    rels.filter((r) => r["target-type"] === "artist" || r.artist),
    result,
    seen,
  );
  const workIds = [...new Set(rels.flatMap((r) => (r.work?.id ? [r.work.id] : [])))];
  result.performance = performanceOf(rels, workIds);
  if (!workIds[0]) return true;
  const workRels = await songLinks(workIds[0]);
  if (workRels == null) return false;
  collect(
    workRels.filter((r) => WRITING_TYPES.has(r.type?.toLowerCase() ?? "")),
    result,
    seen,
  );
  if (workIds.length !== 1) return true;
  // the song's Wikidata entry is the work's, read with it (the tab is someone looking); its
  // Wikipedia summary costs no MusicBrainz call (0.17.0)
  const wiki = await wikipediaFromRels(workRels, { readEntity: true });
  result.summary = wiki.summary;
  result.wikipediaUrl = wiki.wikipediaUrl;
  result.wikidata = wiki.wikidata;
  result.wikidataFacts = factsOfEntry(wiki.wikidata, wiki.entity, readSongFacts);
  return wiki.definitive;
}

/** A track's answer read from its copy's release (lookups/releaseTrack): the release's recording
 *  at the track's place, its credits and its song as the release's answer holds them, and the
 *  album's year as its release group's first. Whether every answer came. */
async function fromRelease(
  { release, track }: MatchedTrack,
  title: string,
): Promise<{ result: TrackInfo; definitive: boolean }> {
  const rec = track.recording!;
  const recTitle = rec.title ?? track.title ?? title;
  const result: TrackInfo = {
    title: nameKey(recTitle) === nameKey(title) ? recTitle : title,
    performers: [],
    production: [],
    writing: [],
    musicbrainzUrl: `https://musicbrainz.org/recording/${rec.id}`,
    summary: null,
    wikipediaUrl: null,
    wikidata: null,
    wikidataFacts: null,
    performance: [],
    firstReleased: rec["first-release-date"] || null,
    albumYear: yearOf(release["release-group"]?.["first-release-date"]) ?? yearOf(release.date),
  };
  const rels = (rec.relations ?? []) as MbArtistRel[];
  const definitive = await fillFromLinks(result, rels, (id) =>
    Promise.resolve(rels.find((r) => r.work?.id === id)?.work?.relations ?? []),
  );
  return { result, definitive };
}

/** The track's answer: held, read from its copy's release, or looked up by its names (see the
 *  file's note). `force` bypasses what is held (the panel's refresh); `host` is the connected
 *  streamer, through which a copy's first match reads its files' tags. Null is nothing on record
 *  (kept); undefined is a search MusicBrainz never answered (nothing kept, asked again). */
export async function fetchTrackInfo(
  query: TrackInfoQuery,
  force: boolean,
  host: string | null,
): Promise<TrackInfo | null | undefined> {
  const artist = query.artist.trim();
  const title = query.title.trim();
  const album = query.album?.trim() || null;
  const key = trackKey(query);
  if (key == null) return null;
  const lead = joinedLead(artist);
  // a held answer is whole (the cache's version 3 set every earlier one aside); a look fills its
  // song's names where they wait
  const hit = force ? undefined : cache.get(key);
  if (hit) return lookedAt(cache, key, hit, readSongFacts);
  // a miss is asked again once its life is over (lookups/missLife), but a credit of several artists
  // that found nothing is answered by its lead artist (byLead), and one found so asks nothing more
  if (hit === null && (cachedTrackInfo(query) || missStands(cache.missAt(key))))
    return lead != null ? byLead(query, lead, false) : null;

  // a track on a matched copy: read from its release, asking MusicBrainz nothing
  const onRelease = await matchedTrackOf(query, force, host).catch(() => null);
  if (onRelease) {
    const read = await fromRelease(onRelease, title);
    const result = await withFacts(read.result, readSongFacts);
    if (read.definitive) cache.set(key, result);
    else {
      result.incomplete = true;
      notesReport(
        `"${artist} - ${title}": shown without part of its release's answer, asked again`,
      );
    }
    return result;
  }

  const named = album ? albumSearchTitle(album) || null : null;
  const whole = await searchedFor(
    key,
    artist,
    title,
    named,
    query.duration,
    () => true,
    asker(force),
  );
  // a search that went unanswered asks nothing more and says so: MusicBrainz is busy or away
  if (whole !== null || lead == null) return whole;
  return byLead(query, lead, force);
}

/**
 * One recording search, by the given artist and the album as MusicBrainz names it, and the passing
 * hit's credits filled: kept under the key when every request was answered (a search that found
 * nothing is an answer, and its null is kept). Undefined when the search itself went unanswered.
 */
async function searchedFor(
  key: string,
  artist: string,
  title: string,
  album: string | null,
  duration: number | null,
  passes: (r: MbRecording) => boolean,
  ask: (url: string) => Promise<Fetched>,
): Promise<TrackInfo | null | undefined> {
  let result: TrackInfo | null = null;
  // Only a conclusion built purely from real answers goes into the cache.
  let definitive = true;

  // by the title and the album as they play or as MusicBrainz files them, in the one request: a
  // remaster's note in either found nothing at all
  const filed = filedTitle(title);
  const named = `recording:${JSON.stringify(title)}`;
  const clauses = [
    filed === title ? named : `(${named} OR recording:${JSON.stringify(filed)})`,
    `artist:${JSON.stringify(artist)}`,
  ];
  if (album) clauses.push(albumTitleQuery("release", album));
  const searchGot = await ask(
    `${MB}/ws/2/recording?query=${encodeURIComponent(clauses.join(" AND "))}&fmt=json&limit=${SEARCH_HITS}`,
  );
  const told = `"${artist} - ${title}"`;
  if (searchGot.kind !== "ok") {
    // couldn't even search — nothing to show, nothing to remember
    notesReport(`${told}: couldn't ask, ${troubleOf(searchGot)}`);
    return undefined;
  }
  /** What the answer is shown without, and why: the request that went unanswered. */
  const without: { what: string | null } = { what: null };
  const candidates = trackCandidates(
    (searchGot.body as { recordings?: MbRecording[] }).recordings ?? [],
    title,
  ).filter(passes);
  const match = pickRecording(candidates, title, album, duration);

  if (match) {
    result = {
      // the file's own title where MusicBrainz's lists the movements after it
      title: nameKey(match.title) === nameKey(title) ? match.title : title,
      performers: [],
      production: [],
      writing: [],
      musicbrainzUrl: `https://musicbrainz.org/recording/${match.id}`,
      summary: null,
      wikipediaUrl: null,
      wikidata: null,
      wikidataFacts: null,
      performance: [],
      // the search's own answer dates the recording and the playing album (no request more)
      firstReleased: match["first-release-date"] || null,
      albumYear: albumYearOf(match, album),
    };
    const recGot = await ask(`${MB}/ws/2/recording/${match.id}?inc=artist-rels+work-rels&fmt=json`);
    if (recGot.kind !== "ok") {
      definitive = false; // credit state unknown — show the match, retry later
      without.what = `its credits (${troubleOf(recGot)})`;
    } else {
      // writers live on the WORK, one hop away: its own lookup
      const rels = (recGot.body as { relations?: MbArtistRel[] }).relations ?? [];
      definitive = await fillFromLinks(result, rels, async (workId) => {
        const workGot = await ask(`${MB}/ws/2/work/${workId}?inc=artist-rels+url-rels&fmt=json`);
        if (workGot.kind === "ok")
          return (workGot.body as { relations?: MbArtistRel[] }).relations ?? [];
        without.what = `its song's writers (${troubleOf(workGot)})`;
        return null;
      });
    }
  }
  // no match / low score with an OK search: an answer — cache the null

  if (result) result = await withFacts(result, readSongFacts);
  if (definitive) cache.set(key, result);
  else if (result) {
    // shown as far as it goes, never kept: the view asks again (components/notes/useNotes)
    result.incomplete = true;
    const what = without.what ?? "its song's summary (Wikipedia or Wikidata didn't answer)";
    notesReport(`${told}: shown without ${what}, asked again`);
  }
  return result;
}

/**
 * A TRACK CREDITED TO SEVERAL ARTISTS (0.18.0), when the whole credit found nothing: AirPlay joins
 * the names its own way ("NURKO & Dia Frampton") and MusicBrainz its own ("NURKO feat. Dia
 * Frampton"), so the whole credit can miss a recording MusicBrainz has. Searched again by the lead
 * artist, the album still in the search, a recording counts only when titled as the song
 * (sameSongTitle) and credited to the lead, never a remix or another artist's song of the name.
 * Kept under its own key beside the whole credit's miss, so a miss kept before the lead was asked
 * has none beside it, and is asked again (the album lookup's byLead, lookups/albumInfo).
 */
async function byLead(
  query: TrackInfoQuery,
  lead: string,
  force: boolean,
): Promise<TrackInfo | null | undefined> {
  const key = leadKey(query, lead);
  if (key == null) return null;
  const kept = force ? undefined : standingIn(cache, key);
  if (kept !== undefined) return kept && lookedAt(cache, key, kept, readSongFacts);
  const title = query.title.trim();
  const album = query.album?.trim() ? albumSearchTitle(query.album) || null : null;
  const who = looseKey(lead);
  const found = await searchedFor(
    key,
    lead,
    title,
    album,
    query.duration,
    (r) => sameSongTitle(r.title, title) && creditsLead(r["artist-credit"], who),
    asker(force),
  );
  return found;
}
