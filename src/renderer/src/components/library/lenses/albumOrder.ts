import { albumVolume, type AppSettings, type MediaNode, nameSortKey } from "@shared/model";
import { compareRecentlyAdded, knownEnd, knownRecent } from "@shared/recentlyAdded";
import { nameKey } from "@shared/keys";

/**
 * THE ALBUMS' ORDER AND THEIR TILES (0.18.0, moved out of the Albums lens when a second screen's
 * Library took the same grid): one home for how albums sort and how a box set's volumes fold into
 * one tile, for the window's Albums view and the page's alike.
 */

export type AlbumSort = AppSettings["lensAlbumsSort"];

/** What a sort may read beyond the album itself: its DR and loudness (the analysis) and its
 *  listening record. A sort whose facts are missing puts every album level, then by title. */
export interface AlbumFacts {
  dr?(n: MediaNode): { dr?: number | null; lufs?: number | null } | null | undefined;
  play?(n: MediaNode): { plays: number; lastAt: number | null; whole: number };
}

const NO_PLAY = { plays: 0, lastAt: null, whole: 0 };

/** The comparator for a sort, before any reversal. */
export function albumComparator(
  sort: AlbumSort,
  facts: AlbumFacts = {},
): (a: MediaNode, b: MediaNode) => number {
  const playOf = (n: MediaNode): { plays: number; lastAt: number | null; whole: number } =>
    facts.play?.(n) ?? NO_PLAY;
  const drOf = (n: MediaNode): { dr?: number | null; lufs?: number | null } | null | undefined =>
    facts.dr?.(n);
  return (a, b) => {
    if (sort === "artist")
      return (
        nameSortKey(a.artist ?? "￿").localeCompare(nameSortKey(b.artist ?? "￿")) ||
        // within an artist, a shelf's order: earliest first, the undated after, then by title
        (a.year ?? "￿").localeCompare(b.year ?? "￿") ||
        a.title.localeCompare(b.title)
      );
    if (sort === "added") return compareRecentlyAdded(a, b);
    if (sort === "year")
      return (b.year ?? "").localeCompare(a.year ?? "") || a.title.localeCompare(b.title);
    if (sort === "dr") {
      // analyzed albums first, most dynamic leading; the rest alphabetical
      const d = (n: MediaNode): number => drOf(n)?.dr ?? -1;
      return d(b) - d(a) || a.title.localeCompare(b.title);
    }
    if (sort === "loudness") {
      // measured albums first, loudest leading; unmeasured alphabetical after
      const l = (n: MediaNode): number => drOf(n)?.lufs ?? -1000;
      return l(b) - l(a) || a.title.localeCompare(b.title);
    }
    // the record's sorts: most recent / most played first, unplayed last
    if (sort === "lastPlayed")
      return (playOf(b).lastAt ?? 0) - (playOf(a).lastAt ?? 0) || a.title.localeCompare(b.title);
    if (sort === "plays")
      return playOf(b).plays - playOf(a).plays || a.title.localeCompare(b.title);
    if (sort === "wholeListens")
      return (
        playOf(b).whole - playOf(a).whole ||
        playOf(b).plays - playOf(a).plays ||
        a.title.localeCompare(b.title)
      );
    return a.title.localeCompare(b.title) || (a.serverName ?? "").localeCompare(b.serverName ?? "");
  };
}

/** Albums in a sort's order, reversed when asked. */
export function sortAlbums(
  list: readonly MediaNode[],
  sort: AlbumSort,
  reversed = false,
  facts: AlbumFacts = {},
): MediaNode[] {
  const sorted = [...list].sort(albumComparator(sort, facts));
  return reversed ? sorted.reverse() : sorted;
}

/** Recently added's rest: the albums there before the app began noting arrivals. */
export const EARLIER = "Earlier, by title";

/** For a sort by something the app knows of only some albums (when they arrived, what was
 *  measured, what was played): which it knows it of, and what the rest are called in the heading
 *  they stand under (SortBreak); null for a sort every album has its place in. */
function knownPart(
  sort: AlbumSort,
  facts: AlbumFacts,
): { known(n: MediaNode): boolean; rest: string } | null {
  switch (sort) {
    case "added":
      return { known: knownRecent, rest: EARLIER };
    case "dr":
      return { known: (n) => facts.dr?.(n)?.dr != null, rest: "Not analyzed, by title" };
    case "loudness":
      return { known: (n) => facts.dr?.(n)?.lufs != null, rest: "Not analyzed, by title" };
    case "lastPlayed":
    case "plays":
      return { known: (n) => (facts.play?.(n)?.plays ?? 0) > 0, rest: "Not played, by title" };
    case "wholeListens":
      return {
        known: (n) => (facts.play?.(n)?.whole ?? 0) > 0,
        rest: "Not heard all the way through, most played first",
      };
    default:
      return null;
  }
}

/** Where a sort's known part ends among the tiles, and the rest's heading; null when there is none
 *  (every album known, or none), or the order is reversed. A box set is known by any volume, as it
 *  is placed by the first of them in the order. */
export function tilesBreak(
  tiles: readonly AlbumTile[],
  sort: AlbumSort,
  reversed: boolean,
  facts: AlbumFacts = {},
): { at: number; words: string } | null {
  const part = reversed ? null : knownPart(sort, facts);
  if (!part) return null;
  const at = knownEnd(tiles, (t) => (t.set?.volumes ?? [t.node]).some(part.known));
  return at == null ? null : { at, words: part.rest };
}

/** One tile of the grid: an album, or a box set's volumes under its first. */
export interface AlbumTile {
  node: MediaNode;
  set?: { base: string; volumes: MediaNode[] };
}

/** Which box set a volume belongs to: its library, its parsed base and its artist, or null for an
 *  album with no volume marker. The library is part of it, so a set held in two libraries is two
 *  sets and never one with every disc twice (0.20.0). */
function setKey(n: MediaNode): string | null {
  const v = albumVolume(n.title);
  return v && `${n.serverUdn}|${nameKey(v.base)}|${nameKey(n.albumArtist ?? n.artist ?? "")}`;
}

const inVolumeOrder = (volumes: readonly MediaNode[]): MediaNode[] =>
  [...volumes].sort(
    (a, b) => (albumVolume(a.title)?.volume ?? 0) - (albumVolume(b.title)?.volume ?? 0),
  );

/** The volumes of the box set an album is one of, in order, or null for an album on its own. */
export function setVolumes(album: MediaNode, albums: readonly MediaNode[]): MediaNode[] | null {
  const key = setKey(album);
  if (key == null) return null;
  const volumes = albums.filter((a) => setKey(a) === key);
  return volumes.length >= 2 ? inVolumeOrder(volumes) : null;
}

/**
 * Box sets (2026-08-24): volume siblings (same library, parsed base and artist, two or more
 * members with trailing Disc/Vol/Part markers) collapse to ONE tile at the first member's
 * position, ordered by volume. Two same-titled EDITIONS never match (no marker). The tile opens
 * volume 1; the album header's set line walks the rest.
 */
export function albumTiles(shown: readonly MediaNode[]): AlbumTile[] {
  const groups = new Map<string, MediaNode[]>();
  for (const n of shown) {
    const k = setKey(n);
    if (!k) continue;
    const list = groups.get(k);
    if (list) list.push(n);
    else groups.set(k, [n]);
  }
  const seen = new Set<string>();
  const out: AlbumTile[] = [];
  for (const n of shown) {
    const v = albumVolume(n.title);
    const k = setKey(n);
    const g = k ? groups.get(k) : undefined;
    if (!v || !k || !g || g.length < 2) {
      out.push({ node: n });
      continue;
    }
    if (seen.has(k)) continue;
    seen.add(k);
    const volumes = inVolumeOrder(g);
    out.push({ node: volumes[0], set: { base: v.base, volumes } });
  }
  return out;
}
