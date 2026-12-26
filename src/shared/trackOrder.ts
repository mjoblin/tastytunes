import {
  albumsWithOwnTracks,
  type MediaIndexPools,
  type MediaNode,
  nameSortKey,
  orderTracks,
  trackPosition,
} from "./model";
import { nameKey } from "./keys";

/** The orders a library's tracks take from what the library says of them alone. */
export const TRACK_ORDERS = ["title", "artist", "album", "year"] as const;
export type TrackOrder = (typeof TRACK_ORDERS)[number];

/** Nothing said, after everything said. */
const LAST = "\uffff";
/** One collator: a sort of a large library asks hundreds of thousands of times, and localeCompare
 *  finds its own each time. */
const { compare } = new Intl.Collator();

export const byTrackTitle = (a: MediaNode, b: MediaNode): number =>
  compare(a.title, b.title) || compare(a.artist ?? "", b.artist ?? "");

/** Where a track stands among the albums of its title: its album's artist, and its place in the
 *  libraries, one library after another, album by album, each in its running order. */
interface Place {
  by: string;
  at: number;
}

/** The most tracks that hold one place (disc and number): 1 for an album numbered through. A track
 *  without a number holds none. */
export function mostInOnePlace(tracks: readonly MediaNode[]): number {
  const held = new Map<string, number>();
  for (const t of tracks) {
    const n = trackPosition(t);
    if (n == null) continue;
    const place = `${t.discNumber ?? 1}:${n}`;
    held.set(place, (held.get(place) ?? 0) + 1);
  }
  return Math.max(1, ...held.values());
}

function grouped<T>(list: readonly T[], keyOf: (one: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of list) {
    const k = keyOf(one);
    const group = groups.get(k);
    if (group) group.push(one);
    else groups.set(k, [one]);
  }
  return groups;
}

interface Piece {
  artist: string | null | undefined;
  tracks: MediaNode[];
}

/** An album's tracks in its running order, one folder after another where it holds two of a place:
 *  two copies of an album that share their picture come as one list, and only their folders tell
 *  them apart. */
const inOrder = (own: MediaNode[]): MediaNode[] =>
  mostInOnePlace(own) === 1
    ? orderTracks(own)
    : [...grouped(own, (t) => t.parentId ?? "").values()].flatMap(orderTracks);

/** One server's tracks of a title, as the albums they make: whose track is whose is the albums'
 *  own rule (albumTracksOf), so a compilation stays whole whoever performs on it. */
function piecesOf(
  all: MediaNode[],
  albums: Array<{ album: MediaNode; own: MediaNode[] }>,
): Piece[] {
  const claimed = new Set(albums.flatMap((a) => a.own));
  const rest = all.filter((t) => !claimed.has(t));
  const artistOf = (t: MediaNode): string | null | undefined => t.albumArtist ?? t.artist;
  // tracks no album claims (Emby and Jellyfin name a compilation's performers as its album
  // artists): numbered through, the title is one album all the same
  if (rest.length > 0 && mostInOnePlace(all) === 1)
    return [{ artist: albums[0]?.album.artist ?? artistOf(all[0]), tracks: orderTracks(all) }];
  const pieces = albums.map(({ album, own }): Piece => ({
    artist: album.artist,
    tracks: inOrder(own),
  }));
  if (rest.length === 0) return pieces;
  // two artists' albums hold two of a place; more artists than that perform on one album
  const byArtist = [...grouped(rest, (t) => nameKey(artistOf(t))).values()];
  const lists = byArtist.length > mostInOnePlace(rest) ? [rest] : byArtist;
  return [...pieces, ...lists.map((l): Piece => ({ artist: artistOf(l[0]), tracks: inOrder(l) }))];
}

const placesOf = new WeakMap<readonly MediaIndexPools[], ReadonlyMap<MediaNode, Place>>();
/** Every track's place, worked out once while the libraries are the same. */
function placesIn(pools: readonly MediaIndexPools[]): ReadonlyMap<MediaNode, Place> {
  const made = placesOf.get(pools);
  if (made) return made;
  const places = new Map<MediaNode, Place>();
  for (const pool of pools) {
    const albums = grouped(albumsWithOwnTracks(pool), (a) => nameKey(a.album.title));
    const titles = grouped(
      pool.tracks.filter((t) => t.album),
      (t) => nameKey(t.album),
    );
    for (const [title, tracks] of titles)
      for (const piece of piecesOf(tracks, albums.get(title) ?? [])) {
        const by = piece.artist ? nameSortKey(piece.artist) : LAST;
        for (const t of piece.tracks) if (!places.has(t)) places.set(t, { by, at: places.size });
      }
  }
  placesOf.set(pools, places);
  return places;
}

/** The comparator for an order of these libraries' tracks: one home for the window's Tracks view and
 *  a second screen's. */
export function trackComparator(
  order: TrackOrder,
  pools: readonly MediaIndexPools[],
): (a: MediaNode, b: MediaNode) => number {
  // the albums by title, each whole and in its own running order (0.20.0: a set of two discs came
  // out disc 1's first track, disc 2's first, and two albums of one title mixed the same way)
  const byAlbum = (a: MediaNode, b: MediaNode): number => {
    const title = compare(a.album ?? LAST, b.album ?? LAST);
    if (title) return title;
    const places = placesIn(pools);
    const [x, y] = [places.get(a), places.get(b)];
    if (x && y) return compare(x.by, y.by) || x.at - y.at;
    return (trackPosition(a) ?? 0) - (trackPosition(b) ?? 0) || byTrackTitle(a, b);
  };
  switch (order) {
    case "artist":
      return (a, b) =>
        compare(nameSortKey(a.artist ?? LAST), nameSortKey(b.artist ?? LAST)) || byAlbum(a, b);
    case "album":
      return byAlbum;
    case "year":
      return (a, b) => compare(b.year ?? "", a.year ?? "") || byAlbum(a, b);
    case "title":
      return byTrackTitle;
  }
}
