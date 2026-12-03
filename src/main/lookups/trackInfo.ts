// Track context: who is actually ON the playing recording. MusicBrainz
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
import type { TrackCredit, TrackInfo, TrackInfoQuery } from "@shared/model";
import { DiskCache } from "./diskCache";
import {
  MB,
  hitsWithoutVideos,
  mbFetch,
  mbIdIn,
  wikidataEntity,
  wikidataIdIn,
  wikipediaFromRels,
  type Fetched,
  type MbRelation,
} from "./mb";
import { factsOfEntry, factsUnfilled, lookedAt, withFacts } from "./wikidata";
import { readSongFacts } from "./wikidataFacts";
import { nameKey } from "@shared/keys";
import { albumCoreKey, yearOf } from "@shared/songNotes";

/** The playing track's credits are asked for by the panel's tab: the urgent lane. */
const ask = (url: string): Promise<Fetched> => mbFetch(url, true);

const CACHE_MAX = 1000;
const MIN_MATCH_SCORE = 75;

// version 2 (0.17.0): the saved answers from before were wrong where a music video topped the
// search (saved as nothing found) and carry no song summary, so they are set aside once.
// version 3 (0.17.0-rc.5): the search saw five hits and exact titles only, so a song MusicBrainz
// titles by its movements was matched to a later mix of it (its date, its credits, no video);
// those answers are set aside once and looked up again on their next look
const cache = new DiskCache<TrackInfo>("track", CACHE_MAX, 3);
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
}

/** Whether a recording's title is the playing one's: the same, or the playing one followed by
 *  ": …", MusicBrainz's way of titling a suite by its movements ("Jesus of Suburbia: I. Jesus of
 *  Suburbia / II. City of the Damned / …"). Anything else is another title. */
export function sameSongTitle(recording: string, playing: string): boolean {
  const want = nameKey(playing);
  if (nameKey(recording) === want) return true;
  const colon = recording.indexOf(": ");
  return colon > 0 && nameKey(recording.slice(0, colon)) === want;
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
  return [...hitsWithoutVideos(hits, MIN_MATCH_SCORE, sameTitle), ...titled].filter(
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
  const albumKey = album != null ? nameKey(album) : null;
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
    const onAlbum =
      albumKey != null &&
      (r.releases ?? []).some((rel) => rel.title != null && nameKey(rel.title) === albumKey);
    const delta =
      durationSecs != null && r.length != null
        ? Math.abs(r.length - durationSecs * 1000)
        : Number.MAX_SAFE_INTEGER;
    return {
      onAlbum: onAlbum ? 0 : 1,
      titled: sameSongTitle(r.title, title) ? 0 : 1,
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
  artist?: { name?: string };
  work?: { id?: string };
}

// MB relationship types -> the drawer's three groups. Instruments and vocal
// types arrive as relationship ATTRIBUTES ("guitar", "lead vocals") — those
// beat the bare type as the shown role. Anything unrecognised lands in
// production with its type capitalised, so new MB vocabulary degrades to
// "shown under a plain name", never to "silently dropped".
const PERFORMER_TYPES = new Set(["instrument", "vocal", "performer", "conductor", "orchestra"]);
const WRITING_TYPES = new Set([
  "composer",
  "lyricist",
  "writer",
  "librettist",
  "translator",
  "arranger",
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
};

function labelOf(rel: MbArtistRel): string {
  const attr = rel.attributes?.filter((a) => a.trim()).join(", ");
  const base = attr || rel.type || "";
  return base ? base[0].toUpperCase() + base.slice(1) : "";
}

function collect(
  rels: MbArtistRel[],
  into: { performers: TrackCredit[]; production: TrackCredit[]; writing: TrackCredit[] },
  seen: Set<string>,
): void {
  for (const rel of rels) {
    const name = rel.artist?.name;
    const type = rel.type?.toLowerCase();
    if (!name || !type) continue;
    let group: TrackCredit[];
    let role: string;
    if (PERFORMER_TYPES.has(type)) {
      group = into.performers;
      role = type === "vocal" || type === "instrument" ? labelOf(rel) : labelOf({ type });
    } else if (WRITING_TYPES.has(type)) {
      group = into.writing;
      role = labelOf({ type });
    } else {
      group = into.production;
      role = PRODUCTION_LABELS[type] ?? labelOf({ type });
    }
    if (!role) continue;
    const key = `${role}|${name}`.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    group.push({ role, name });
  }
}

/** The cache's key for a recording, or null when the query names none. */
function trackKey(query: TrackInfoQuery): string | null {
  const artist = query.artist.trim();
  const title = query.title.trim();
  if (!artist || !title) return null;
  return `${artist}|${query.album?.trim() || ""}|${title}`.toLowerCase();
}

/** The cache's verdict without asking anyone: the credits, null for a settled none, or
 *  undefined when nothing is known. */
export function cachedTrackInfo(query: TrackInfoQuery): TrackInfo | null | undefined {
  const key = trackKey(query);
  return key != null && cache.has(key) ? (cache.get(key) ?? null) : undefined;
}

/** How the recording performs its one song: the attributes MusicBrainz marks on its link to that
 *  work ("cover", "live"); empty with no one song (none, or a medley of several). */
function performanceOf(rels: MbArtistRel[], workIds: readonly string[]): string[] {
  if (workIds.length !== 1) return [];
  const link = rels.find((r) => r.work?.id === workIds[0]);
  return (link?.attributes ?? []).map((a) => a.toLowerCase());
}

/** Whether a held answer is behind what a look now shows (0.17.0-rc.5): saved before its dates,
 *  its performance or its song's Wikidata entry were read. The one test the lookup and the
 *  export share. */
export function trackBehind(t: TrackInfo): boolean {
  return t.wikidata === undefined || t.firstReleased === undefined || t.performance === undefined;
}

/** Whether a held answer needs a look before it is a whole record (0.17.0-rc.5): it is behind, or
 *  its facts aren't read or named yet. The export asks again for one with fill, and says the gap
 *  without. */
export function trackNeedsLook(a: TrackInfo): boolean {
  return trackBehind(a) || factsUnfilled(a.wikidata, a.wikidataFacts);
}

/**
 * A HELD ANSWER TOPPED UP (0.17.0-rc.5): asked again by its recording's id, for what is new
 * alone: the recording (its first release, its releases for the playing album's year, its link
 * to its song), the song's links when it is one song, then the entry and the names. The credits,
 * the summary and the article held are kept, and no search is made, so a track once found is
 * never saved as nothing found. A request that fails keeps the held answer (asked again on the
 * next look); an id MusicBrainz no longer knows marks the new facts as none. The playing album's
 * year can be missing after it: an answer by id lists at most 25 of the recording's releases
 * (a search lists them all), so a recording on more than 25 may not list the album playing, and
 * the first-released line then waits for Wikidata's album instead. Never a wrong year, only none.
 */
async function toppedUp(key: string, held: TrackInfo, album: string | null): Promise<TrackInfo> {
  const id = mbIdIn(held.musicbrainzUrl, "recording");
  const got = id
    ? await ask(`${MB}/ws/2/recording/${id}?inc=work-rels+releases&fmt=json`)
    : ({ kind: "missing" } as const);
  if (got.kind === "error") return held;
  let next: TrackInfo;
  if (got.kind === "missing") {
    next = {
      ...held,
      firstReleased: held.firstReleased ?? null,
      albumYear: held.albumYear ?? null,
      performance: [],
      wikidata: null,
      wikidataFacts: null,
    };
  } else {
    const rec = got.body as MbRecording & { relations?: MbArtistRel[] };
    const rels = rec.relations ?? [];
    const workIds = [...new Set(rels.flatMap((r) => (r.work?.id ? [r.work.id] : [])))];
    let qid: string | null = null;
    if (workIds.length === 1) {
      const workGot = await ask(`${MB}/ws/2/work/${workIds[0]}?inc=url-rels&fmt=json`);
      if (workGot.kind === "error") return held;
      if (workGot.kind === "ok")
        qid = wikidataIdIn((workGot.body as { relations?: MbRelation[] }).relations ?? []);
    }
    const entity = qid ? await wikidataEntity(qid) : null;
    next = {
      ...held,
      firstReleased: rec["first-release-date"] || null,
      albumYear: albumYearOf(rec, album),
      performance: performanceOf(rels, workIds),
      wikidata: qid,
      wikidataFacts: factsOfEntry(qid, entity, readSongFacts),
    };
  }
  next = await withFacts(next, readSongFacts);
  cache.set(key, next);
  return next;
}

export async function fetchTrackInfo(
  query: TrackInfoQuery,
  force = false,
): Promise<TrackInfo | null> {
  const artist = query.artist.trim();
  const title = query.title.trim();
  const album = query.album?.trim() || null;
  const key = trackKey(query);
  if (key == null) return null;
  // a held answer has the song's Wikidata facts filled (0.17.0-rc.5); one saved before they were
  // read is topped up by its recording's id (toppedUp), never searched for again
  if (!force && cache.has(key)) {
    const hit = cache.get(key) ?? null;
    if (!hit) return null;
    return trackBehind(hit) ? toppedUp(key, hit, album) : lookedAt(cache, key, hit, readSongFacts);
  }

  let result: TrackInfo | null = null;
  // Only a conclusion built purely from real answers goes into the cache.
  let definitive = true;

  const clauses = [`recording:${JSON.stringify(title)}`, `artist:${JSON.stringify(artist)}`];
  if (album) clauses.push(`release:${JSON.stringify(album)}`);
  const searchGot = await ask(
    `${MB}/ws/2/recording?query=${encodeURIComponent(clauses.join(" AND "))}&fmt=json&limit=${SEARCH_HITS}`,
  );
  if (searchGot.kind !== "ok") {
    // couldn't even search — nothing to show, nothing to remember
    return null;
  }
  const candidates = trackCandidates(
    (searchGot.body as { recordings?: MbRecording[] }).recordings ?? [],
    title,
  );
  const match = pickRecording(candidates, title, album, query.duration);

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
    const seen = new Set<string>();

    const recGot = await ask(`${MB}/ws/2/recording/${match.id}?inc=artist-rels+work-rels&fmt=json`);
    if (recGot.kind !== "ok") {
      definitive = false; // credit state unknown — show the match, retry later
    } else {
      const rels = (recGot.body as { relations?: MbArtistRel[] }).relations ?? [];
      collect(
        rels.filter((r) => r["target-type"] === "artist" || r.artist),
        result,
        seen,
      );

      // Writers live on the WORK, one hop away. Medleys can link several
      // works; the first linked work covers the common case, and one hop is
      // the budget this tab has. The same call brings the work's links, so the
      // song's Wikipedia summary costs no MusicBrainz call (0.17.0); a medley's
      // first work is one part of it, so only a recording of ONE work gets one.
      const workIds = [...new Set(rels.flatMap((r) => (r.work?.id ? [r.work.id] : [])))];
      const workId = workIds[0];
      result.performance = performanceOf(rels, workIds);
      if (workId) {
        const workGot = await ask(`${MB}/ws/2/work/${workId}?inc=artist-rels+url-rels&fmt=json`);
        if (workGot.kind !== "ok") {
          definitive = false;
        } else {
          const workRels = (workGot.body as { relations?: MbArtistRel[] }).relations ?? [];
          collect(
            workRels.filter((r) => WRITING_TYPES.has(r.type?.toLowerCase() ?? "")),
            result,
            seen,
          );
          if (workIds.length === 1) {
            // the song's Wikidata entry is the work's, read with it (the tab is someone looking)
            const wiki = await wikipediaFromRels(workRels, { readEntity: true });
            result.summary = wiki.summary;
            result.wikipediaUrl = wiki.wikipediaUrl;
            result.wikidata = wiki.wikidata;
            result.wikidataFacts = factsOfEntry(wiki.wikidata, wiki.entity, readSongFacts);
            if (!wiki.definitive) definitive = false;
          }
        }
      }
    }
  }
  // no match / low score with an OK search: an answer — cache the null

  if (result) result = await withFacts(result, readSongFacts);
  if (definitive) cache.set(key, result);
  return result;
}
