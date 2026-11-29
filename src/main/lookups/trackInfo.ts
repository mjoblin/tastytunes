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
import { MB, hitsWithoutVideos, mbFetch, wikipediaFromRels, type Fetched } from "./mb";
import { factsOfEntry, lookedAt, withFacts } from "./wikidata";
import { readSongFacts } from "./wikidataFacts";
import { nameKey } from "@shared/keys";
import { albumCoreKey, yearOf } from "@shared/songNotes";

/** The playing track's credits are asked for by the panel's tab: the urgent lane. */
const ask = (url: string): Promise<Fetched> => mbFetch(url, true);

const CACHE_MAX = 1000;
const MIN_MATCH_SCORE = 75;

// version 2 (0.17.0): the saved answers from before were wrong where a music video topped the
// search (saved as nothing found) and carry no song summary, so they are set aside once
const cache = new DiskCache<TrackInfo>("track", CACHE_MAX, 2);

interface MbRecording {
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

// Same-titled recordings tie on search score (studio take, live takes, edits,
// re-recordings). Two signals the album-tab picker never had break the ties:
// whether the named album is among the recording's releases, and how close
// MB's length is to what is actually playing — studio vs live vs single edit
// usually differ by seconds. Missing length ranks last within its tier.
function pickRecording(
  candidates: MbRecording[],
  album: string | null,
  durationSecs: number | null,
): MbRecording | undefined {
  const albumKey = album != null ? nameKey(album) : null;
  const rank = (r: MbRecording): [number, number] => {
    const onAlbum =
      albumKey != null &&
      (r.releases ?? []).some((rel) => rel.title != null && nameKey(rel.title) === albumKey);
    const delta =
      durationSecs != null && r.length != null
        ? Math.abs(r.length - durationSecs * 1000)
        : Number.MAX_SAFE_INTEGER;
    return [onAlbum ? 0 : 1, delta];
  };
  return [...candidates]
    .filter((r) => !r.video)
    .sort((a, b) => {
      const ra = rank(a);
      const rb = rank(b);
      return ra[0] - rb[0] || ra[1] - rb[1];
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

export async function fetchTrackInfo(
  query: TrackInfoQuery,
  force = false,
): Promise<TrackInfo | null> {
  const artist = query.artist.trim();
  const title = query.title.trim();
  const album = query.album?.trim() || null;
  const key = trackKey(query);
  if (key == null) return null;
  // a held answer has the song's Wikidata facts filled (0.17.0-rc.5); one saved before the
  // song's entry was read is asked again, the held one kept if that can't finish
  let held: TrackInfo | null = null;
  if (!force && cache.has(key)) {
    const hit = cache.get(key) ?? null;
    if (!hit) return null;
    if (hit.wikidata !== undefined && hit.firstReleased !== undefined)
      return lookedAt(cache, key, hit, readSongFacts);
    held = hit;
  }

  let result: TrackInfo | null = null;
  // Only a conclusion built purely from real answers goes into the cache.
  let definitive = true;

  const clauses = [`recording:${JSON.stringify(title)}`, `artist:${JSON.stringify(artist)}`];
  if (album) clauses.push(`release:${JSON.stringify(album)}`);
  const searchGot = await ask(
    `${MB}/ws/2/recording?query=${encodeURIComponent(clauses.join(" AND "))}&fmt=json&limit=5`,
  );
  if (searchGot.kind !== "ok") {
    // couldn't even search — nothing new to show, nothing to remember
    return held;
  }
  // the videos out before the score is judged (mb's hitsWithoutVideos): a video of the song
  // topping the search had left the recording itself under the bar, saved as nothing found
  const candidates = hitsWithoutVideos(
    (searchGot.body as { recordings?: MbRecording[] }).recordings ?? [],
    MIN_MATCH_SCORE,
    (r) => nameKey(r.title) === nameKey(title),
  );
  const match = pickRecording(candidates, album, query.duration);

  if (match) {
    result = {
      title: match.title,
      performers: [],
      production: [],
      writing: [],
      musicbrainzUrl: `https://musicbrainz.org/recording/${match.id}`,
      summary: null,
      wikipediaUrl: null,
      wikidata: null,
      wikidataFacts: null,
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

  // an ask again that couldn't finish keeps the answer held before it
  if (!definitive && held) return held;
  if (result) result = await withFacts(result, readSongFacts);
  if (definitive) cache.set(key, result);
  return result;
}
