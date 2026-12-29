// WHICH COPY (0.13.0, round 1).
//
// Favorites and the listening record know a track by its title, artist and album (playKey,
// favoriteKey), so two takes on one album (two "Close Your Eyes", discs 2 and 5 of a
// box set) and two copies of one album (a CD rip and a hi-res download, the streamer's drive and
// a media server) were one track to them: one heart, one play count. This module is the one rule
// that tells them apart. A play, a heart or a library row carries a few facts about the copy it
// is (its picture's address, which server that picture is on, its length, its sample rate and
// bit depth), and those facts narrow the library's copies of the same title, artist and album,
// one fact at a time. A fact that would rule out every copy is set aside (a server that
// transcodes reports another rate; a length can be rounded differently), so nothing is ever
// lost: what is left is every copy the thing could be, and a play the facts cannot place still
// counts on all of them, as it did before.

import {
  albumTracksOf,
  albumVolume,
  type AlbumCopy,
  type MediaIndexPools,
  type MediaNode,
} from "./media";
import type { TrackInfoQuery } from "./lookups";
import { nameKey } from "@shared/keys";

export interface CopyFacts {
  /** The picture's address without its query, where it is the copy's own: a media server's.
   *  Never the streamer's own drive's, whose addresses change with every standby. */
  art?: string | null;
  /** The server the copy is on, by udn: a library row's and a heart's (a play does not know). */
  server?: string | null;
  /** The host the picture is served from: which server the copy is on. */
  host?: string | null;
  /** The length, in seconds. */
  secs?: number | null;
  /** The sample rate, in Hz. */
  rate?: number | null;
  /** The bit depth. */
  bits?: number | null;
}

/** Within this many seconds two lengths are one track's (a server and the streamer round
 *  differently; the Open in Library landing uses the same slack). */
export const COPY_SECS_SLACK = 2;

/** An address without its query: a resizing parameter is not another picture. */
export const artAddress = (url: string | null | undefined): string | null =>
  url ? url.split("?")[0] : null;

/** The host a picture is served from, or null for an address that does not parse. */
export function artHostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^\[|\]$/g, "").toLowerCase();
  } catch {
    return null;
  }
}

/** A library row's facts. */
export function nodeFacts(
  n: Pick<MediaNode, "artUrl" | "durationSecs" | "format" | "serverUdn">,
): CopyFacts {
  return {
    art: artAddress(n.artUrl),
    server: n.serverUdn ?? null,
    host: artHostOf(n.artUrl),
    secs: n.durationSecs,
    rate: n.format?.rate ?? null,
    bits: n.format?.bits ?? null,
  };
}

/** The rows a copy is compared with by their facts, and by the place they hold. */
export type CopyRow = Pick<
  MediaNode,
  | "title"
  | "artist"
  | "album"
  | "artUrl"
  | "durationSecs"
  | "format"
  | "serverUdn"
  | "trackNumber"
  | "discNumber"
>;

/**
 * Two rows that are one track of one copy: the same server, picture, length, place and format.
 * The album page's row and the index's entry for it are two objects (a server can even give them
 * two ids), and must not be told apart as if they were two copies; two editions alike in all but
 * their pictures stay two.
 */
export function sameCopyRow(a: CopyRow, b: CopyRow): boolean {
  return (
    a === b ||
    (a.serverUdn != null &&
      a.serverUdn === b.serverUdn &&
      artAddress(a.artUrl) === artAddress(b.artUrl) &&
      a.durationSecs === b.durationSecs &&
      a.trackNumber === b.trackNumber &&
      (a.discNumber ?? null) === (b.discNumber ?? null) &&
      (a.format?.rate ?? null) === (b.format?.rate ?? null) &&
      (a.format?.bits ?? null) === (b.format?.bits ?? null))
  );
}

type Check = (want: CopyFacts, have: CopyFacts) => boolean | null;

/** The checks, strongest first. Each answers null when either side lacks the fact (it says
 *  nothing), else whether the two agree. */
const CHECKS: Check[] = [
  (w, h) => (w.art && h.art ? w.art === h.art : null),
  (w, h) => (w.server && h.server ? w.server === h.server : null),
  (w, h) => (w.host && h.host ? w.host === h.host : null),
  (w, h) =>
    w.secs != null && h.secs != null ? Math.abs(w.secs - h.secs) <= COPY_SECS_SLACK : null,
  (w, h) => (w.rate != null && h.rate != null ? w.rate === h.rate : null),
  (w, h) => (w.bits != null && h.bits != null ? w.bits === h.bits : null),
];

/**
 * Whether two sets of facts say outright that they are different copies: another server, another
 * picture host, another length. The test for a heart when no other copy is known to compare
 * with (the library not read in this window): the sample rate and depth are left out, since a
 * server that converts reports another rate for the same copy.
 */
export function contradicts(a: CopyFacts, b: CopyFacts): boolean {
  return (
    (a.server != null && b.server != null && a.server !== b.server) ||
    (a.host != null && b.host != null && a.host !== b.host) ||
    (a.secs != null && b.secs != null && Math.abs(a.secs - b.secs) > COPY_SECS_SLACK)
  );
}

/**
 * The copies these facts could be, narrowed check by check. A copy that lacks a fact passes
 * that check; a check that would leave no copy at all is set aside. Never empty when `copies`
 * is not: the worst case is every copy, which is how the record counted before.
 */
export function copiesOf<T>(
  facts: CopyFacts,
  copies: readonly T[],
  factsOf: (t: T) => CopyFacts,
): T[] {
  if (copies.length <= 1) return [...copies];
  let pool = copies.map((c) => ({ c, f: factsOf(c) }));
  for (const check of CHECKS) {
    const kept = pool.filter(({ f }) => check(facts, f) !== false);
    if (kept.length > 0) pool = kept;
    if (pool.length === 1) break;
  }
  return pool.map(({ c }) => c);
}

/**
 * WHICH COPY OF AN ALBUM (0.18.0, Liner Notes step 1). An album's measured facts (its DR) and its
 * match to a release are kept per copy, not per artist and title: a CD rip and a vinyl rip of one
 * album measured DR 10 and DR 13, and one saved value stood for both. A copy is told by what
 * survives a rescan (a server re-mints its ids): its artist and title, its track count and its
 * format in the key, and its total length beside it, compared within COPY_SECS_SLACK a track (a
 * server and another round lengths differently). Two copies alike in all of that are one copy as
 * far as anything can tell.
 */
export function albumCopyOf(
  album: Pick<MediaNode, "title" | "artist">,
  tracks: ReadonlyArray<Pick<MediaNode, "durationSecs" | "format">>,
): AlbumCopy {
  const first = tracks[0]?.format;
  const secs = tracks.every((t) => t.durationSecs != null)
    ? Math.round(tracks.reduce((n, t) => n + (t.durationSecs ?? 0), 0))
    : null;
  return {
    key: `${nameKey(album.artist)}|${nameKey(album.title)}|${tracks.length}|${first?.rate ?? ""}|${first?.bits ?? ""}`,
    tracks: tracks.length,
    secs,
  };
}

/** Whether a value kept with a copy's length is this copy's: the lengths within the slack, or
 *  either not known. */
export function sameCopyLength(
  kept: number | null | undefined,
  copy: Pick<AlbumCopy, "secs" | "tracks">,
): boolean {
  return (
    kept == null || copy.secs == null || Math.abs(kept - copy.secs) <= COPY_SECS_SLACK * copy.tracks
  );
}

/** A node's copy: its own, as the index stamps it, else the index's album with the same server and
 *  id (a browsed folder row is the index's album under another fetch); null when no ready index
 *  has it. */
export function copyOfNode(
  node: Pick<MediaNode, "id" | "serverUdn"> & { copy?: AlbumCopy },
  pools: ReadonlyArray<{ udn: string; albums: ReadonlyArray<MediaNode> }>,
): AlbumCopy | null {
  if (node.copy) return node.copy;
  const pool = pools.find((p) => p.udn === node.serverUdn);
  return pool?.albums.find((a) => a.id === node.id)?.copy ?? null;
}

/** An album's kept value from a map kept per copy (the DR map): its copy's, when the lengths
 *  agree. An album no ready index has (a server not indexed, a name alone) takes the one value
 *  kept under its artist and title, when there is exactly one. */
export function keptForCopy<T extends { secs?: number | null }>(
  map: Readonly<Record<string, T>>,
  node: Pick<MediaNode, "id" | "serverUdn" | "title" | "artist"> & { copy?: AlbumCopy },
  pools: ReadonlyArray<{ udn: string; albums: ReadonlyArray<MediaNode> }>,
): T | null {
  const copy = copyOfNode(node, pools);
  if (copy) {
    const kept = map[copy.key];
    return kept && sameCopyLength(kept.secs, copy) ? kept : null;
  }
  const prefix = `${nameKey(node.artist)}|${nameKey(node.title)}|`;
  const named = Object.keys(map).filter((k) => k.startsWith(prefix));
  return named.length === 1 ? map[named[0]] : null;
}

/** A track found on a copy of its album. */
export interface TrackOnCopy {
  album: MediaNode;
  /** The copy's own tracks, in running order. */
  tracks: MediaNode[];
  /** The track's place among them. */
  at: number;
}

/**
 * THE DISC A PLAYING ALBUM'S NAME CARRIES (0.18.0): the streamer names what plays from the file's
 * tags, so a two-disc album a media server merged into one (Asset, "X") plays as "X [Disc 2]"
 * (shared/playingEntry says the same of the queue). The name without its disc marker ("[Disc 2]",
 * "(CD 2)", "- Disc 2"), and the disc; null for a name with none. A disc only: a Vol. or a Part is
 * an album of its own.
 */
export function readoutDisc(album: string): { base: string; disc: number } | null {
  if (!/(?:disc|disk|cd)\s*(?:\d+|[a-z]+)\s*[\])]?\s*$/i.test(album.trim())) return null;
  const v = albumVolume(album);
  return v ? { base: v.base, disc: v.volume } : null;
}

/** Whether the album the streamer names as playing is this library album: the same name, or the
 *  same with the disc marker the file's tags add (readoutDisc). */
export function playingIsAlbum(playing: string | null | undefined, title: string): boolean {
  if (playing == null) return false;
  const key = nameKey(title);
  if (nameKey(playing) === key) return true;
  const disc = readoutDisc(playing);
  return disc != null && nameKey(disc.base) === key;
}

/** The copies of the query's album that hold the track (0.18.0; main's release reading and the
 *  Liner Notes screen find a playing track's copy by this one rule): the album by its title, the track by
 *  its title, its artist (the track's, or the album's) and its length within the slack. A name
 *  with a disc marker no album carries finds the merged album, the track on that disc. */
export function copiesOfTrack(
  query: TrackInfoQuery,
  pools: readonly MediaIndexPools[],
): TrackOnCopy[] {
  if (!query.album) return [];
  const artistKey = nameKey(query.artist);
  const titleKey = nameKey(query.title);
  const find = (albumKey: string, disc: number | null): TrackOnCopy[] => {
    const out: TrackOnCopy[] = [];
    for (const pool of pools)
      for (const album of pool.albums) {
        if (nameKey(album.title) !== albumKey) continue;
        const tracks = albumTracksOf(album, pool);
        const at = tracks.findIndex(
          (t) =>
            nameKey(t.title) === titleKey &&
            (disc == null || t.discNumber == null || t.discNumber === disc) &&
            [t.artist, t.albumArtist, album.artist].some((a) => nameKey(a) === artistKey) &&
            (query.duration == null ||
              t.durationSecs == null ||
              Math.abs(t.durationSecs - query.duration) <= COPY_SECS_SLACK),
        );
        if (at >= 0) out.push({ album, tracks, at });
      }
    return out;
  };
  const exact = find(nameKey(query.album), null);
  if (exact.length) return exact;
  const disc = readoutDisc(query.album);
  return disc ? find(nameKey(disc.base), disc.disc) : [];
}

/** A page's album on its copy in a ready index, with no track's place on it (0.18.0, the Liner
 *  Notes screen held on an album): the index's album with its server and id, as main finds a
 *  page's album for its release; else, for a folder browsed (another id for the same album), the
 *  one album of its title and artist on that server, or of its title alone when the folder names no
 *  artist; null when no ready index has it, or two could be it. */
export function albumOnCopy(
  album: Pick<MediaNode, "id" | "serverUdn" | "title" | "artist">,
  pools: readonly MediaIndexPools[],
): TrackOnCopy | null {
  const pool = pools.find((p) => p.udn === album.serverUdn);
  if (!pool) return null;
  const named = (): MediaNode | undefined => {
    const title = nameKey(album.title);
    const artist = album.artist ? nameKey(album.artist) : null;
    const same = pool.albums.filter(
      (a) => nameKey(a.title) === title && (artist == null || nameKey(a.artist) === artist),
    );
    return same.length === 1 ? same[0] : undefined;
  };
  const indexed = pool.albums.find((a) => a.id === album.id) ?? named();
  if (!indexed) return null;
  const tracks = albumTracksOf(indexed, pool);
  return tracks.length ? { album: indexed, tracks, at: -1 } : null;
}

/** What a play says of the copy playing it, from the streamer's play state: its picture's address
 *  and host, its length, its rate and depth (the listening record keeps the same, playFacts). */
export function playingFacts(
  md:
    | {
        art_url?: string | null;
        duration?: number | null;
        sample_rate?: number | null;
        bit_depth?: number | null;
      }
    | null
    | undefined,
): CopyFacts {
  return {
    art: artAddress(md?.art_url),
    host: artHostOf(md?.art_url),
    secs: md?.duration ?? null,
    rate: md?.sample_rate ?? null,
    bits: md?.bit_depth ?? null,
  };
}

/** THE PLAYING TRACK'S COPY (0.18.0): of the copies holding the query's track, the one its play's
 *  facts say it is (copiesOf, the rule a play and a heart are placed by), the first when they
 *  can't tell. One rule for the Liner Notes screen and main's release reading, so the screen's
 *  copy is the one main reads. `said`: a second screen has the playing picture by an id, not by its
 *  address, so it can't tell two copies alike in length and format apart, and goes by the album the
 *  app says (DisplayControl heart). */
export function playingCopyOf(
  query: TrackInfoQuery,
  pools: readonly MediaIndexPools[],
  said: ((album: MediaNode) => boolean) | null = null,
): TrackOnCopy | null {
  const copies = copiesOfTrack(query, pools);
  const told = said && copies.find((c) => said(c.album));
  if (told) return told;
  return copiesOf(query.facts ?? {}, copies, (c) => nodeFacts(c.tracks[c.at]))[0] ?? null;
}
