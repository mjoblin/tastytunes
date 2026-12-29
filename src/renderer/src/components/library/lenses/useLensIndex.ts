import { useMemo } from "react";
import type { MediaIndexPools, MediaNode } from "@shared/model";
import {
  FACT_SEP,
  albumFormat,
  albumTracksOf,
  artistGroups,
  folderKey,
  isCompilation,
  nameSortKey,
} from "@shared/model";
import { decadeOptionsOf, formatTags, genreOptionsOf, nodeKey, whichCopy } from "./lensShared";
import { nameKey } from "@shared/keys";
import type { LibraryShelf } from "@shared/pageLibrary";

/** A lens artist: content identity, every album they own and every track they perform. */
export interface LensArtist {
  key: string;
  name: string;
  /** The server's own artist picture, else a cover from their albums or tracks (the row's
   *  picture until main answers). */
  artUrl: string | null;
  /** The server's own artist picture alone, when it is a real one and not a cover (the
   *  artist page's serverArt; ArtistGroup.own, main's rule). */
  ownArt?: string | null;
  albums: MediaNode[];
  tracks: MediaNode[];
}

type Options = ReturnType<typeof genreOptionsOf>;

/**
 * THE LENSES' INDEX (0.11.0 sweep): what the three lenses derive from the pools, made once per
 * pools snapshot (useIndexPools shares one per set of built indexes) instead of in each lens
 * on each mount, where the Albums lens alone grouped every track by album three times. Each
 * field is made on its first read, so a lens pays only for what it shows.
 */
export interface LensIndex {
  albums: MediaNode[];
  tracks: MediaNode[];
  /** The same album (its title and artist) is in more than one library: only then does a card
   *  say which library it is from (with two libraries every card said so). */
  inTwoLibraries(a: Pick<MediaNode, "title" | "albumArtist" | "artist">): boolean;
  /** An album's server and its lowercased title: the albums that share one claim one title. */
  albumKey(a: Pick<MediaNode, "serverUdn" | "title">): string;
  /** One album's own tracks, in disc and position order: its server's tracks of its title, less
   *  another artist's album of the same title, and split from a second copy on the same server
   *  by their pictures (albumTracksOf). THE album's tracks for everything the lenses read over
   *  one: its play tally, its Format tags, whether it is a compilation, the Artists lens's album
   *  column (0.13.0, so two copies and two artists' albums of one title keep their own). */
  tracksOf(a: MediaNode): MediaNode[];
  /** The chip an album's card wears to say WHICH copy it is, or undefined: its library when the
   *  same album is in another one too, and which copy it is when another
   *  copy of it is in the same library (whichCopy: what tells it from the others, else "Copy 2";
   *  0.13.0-rc.4). `formatShown` when the card's format line already says the format. One rule
   *  for the Albums lens, the Artists lens, the artist page and Favorites. */
  copyBadge(a: MediaNode, shown?: CopyShown): string | undefined;
  /** The index's own copy of an album by its key (a listing's node, search results' or a server's
   *  folders', can be another object for it), or undefined when the index doesn't hold it. */
  ownAlbum(a: MediaNode): MediaNode | undefined;
  /** A track's album's copyBadge, so a track in a flat list (the Tracks lens, search results)
   *  says which copy it is from by the same rule; undefined when its album has no other copy. */
  trackCopyBadge(t: MediaNode, shown?: CopyShown): string | undefined;
  /** An artist's library, when another has them too: a list with a row for each (search results)
   *  says which is which. */
  artistBadge(a: MediaNode): string | undefined;
  /** Each album's codec and format tags, by nodeKey: the union over its own tracks. */
  albumCodecs: Map<string, Set<string>>;
  /** The albums that are compilations (by nodeKey). */
  compilationKeys: Set<string>;
  /** Every artist, by name sort key. */
  artists: LensArtist[];
  albumGenres: Options;
  albumDecades: Options;
  trackGenres: Options;
  trackDecades: Options;
}

/** What a list already says beside a copy's chip, so the chip leaves it out: the format (a card's
 *  format line), the library (results under a library's heading). */
export interface CopyShown {
  formatShown?: boolean;
  libraryShown?: boolean;
}

const albumKey = (a: Pick<MediaNode, "serverUdn" | "title">): string =>
  `${a.serverUdn ?? ""}|${nameKey(a.title)}`;

/** An album across libraries: its title and artist, whatever server holds it. */
const sameAlbum = (a: Pick<MediaNode, "title" | "albumArtist" | "artist">): string =>
  `${nameKey(a.title)}|${nameKey(a.albumArtist ?? a.artist)}`;

/** A second screen's libraries come without their tracks (useAlbumPools): none here, so what is made
 *  from tracks is empty there, and an album's copy says its format itself. */
const whole = (libraries: readonly LibraryShelf[]): MediaIndexPools[] =>
  libraries.map((p) => ("tracks" in p ? (p as MediaIndexPools) : { ...p, tracks: [] }));

function build(libraries: readonly LibraryShelf[]): LensIndex {
  const pools = whole(libraries);
  const cache = new Map<string, unknown>();
  const lazy = <T>(name: string, make: () => T): T => {
    if (!cache.has(name)) cache.set(name, make());
    return cache.get(name) as T;
  };
  /** Every track of a title on its server, by albumKey: private, read only by tracksOf, which
   *  says which of them are an album's own (one home for an album's tracks). */
  const tracksByKey = (): Map<string, MediaNode[]> =>
    lazy("tracksByKey", () => {
      const m = new Map<string, MediaNode[]>();
      for (const g of pools)
        for (const t of g.tracks) {
          if (!t.album) continue;
          const k = `${g.udn}|${nameKey(t.album)}`;
          const list = m.get(k);
          if (list) list.push(t);
          else m.set(k, [t]);
        }
      return m;
    });
  /** A walked server's tracks by their folder and album title (0.14.0): a folder album's own
   *  tracks, handed to albumTracksOf so a drive of many copies never walks a whole title per copy. */
  const tracksByFolder = (): Map<string, MediaNode[]> =>
    lazy("tracksByFolder", () => {
      const m = new Map<string, MediaNode[]>();
      for (const g of pools)
        for (const t of g.tracks) {
          if (!t.album || !t.titlePath) continue;
          const k = `${g.udn}|${nameKey(t.album)}|${folderKey(t.titlePath)}`;
          const list = m.get(k);
          if (list) list.push(t);
          else m.set(k, [t]);
        }
      return m;
    });
  /** The albums by albumKey: a server's albums of one title, two copies among them. */
  const albumsByKey = (): Map<string, MediaNode[]> =>
    lazy("albumsByKey", () => {
      const m = new Map<string, MediaNode[]>();
      for (const alb of index.albums) {
        const k = albumKey(alb);
        const list = m.get(k);
        if (list) list.push(alb);
        else m.set(k, [alb]);
      }
      return m;
    });
  const index: LensIndex = {
    albumKey,
    get albums() {
      return lazy("albums", () => pools.flatMap((g) => g.albums));
    },
    get tracks() {
      return lazy("tracks", () => pools.flatMap((g) => g.tracks));
    },
    inTwoLibraries(a) {
      const libraries = lazy("albumLibraries", () => {
        const m = new Map<string, Set<string>>();
        for (const g of pools)
          for (const alb of g.albums) {
            const k = sameAlbum(alb);
            const set = m.get(k);
            if (set) set.add(g.udn);
            else m.set(k, new Set([g.udn]));
          }
        return m;
      });
      return (libraries.get(sameAlbum(a))?.size ?? 0) > 1;
    },
    tracksOf(a) {
      const memo = lazy("tracksOf", () => new Map<string, MediaNode[]>());
      const id = nodeKey(a);
      let got = memo.get(id);
      if (!got) {
        const k = albumKey(a);
        const inFolder = a.titlePath
          ? tracksByFolder().get(`${k}|${folderKey(a.titlePath)}`)
          : undefined;
        got = albumTracksOf(a, {
          albums: albumsByKey().get(k) ?? [a],
          tracks: inFolder ?? tracksByKey().get(k) ?? [],
        });
        memo.set(id, got);
      }
      return got;
    },
    copyBadge(a, shown) {
      const parts: string[] = [];
      // the library's name, unless the list already says it (results under a library's heading)
      if (a.serverName && !shown?.libraryShown && index.inTwoLibraries(a)) parts.push(a.serverName);
      const copies = (albumsByKey().get(albumKey(a)) ?? []).filter(
        (b) => nameKey(b.artist) === nameKey(a.artist),
      );
      // the index's own copy by its key: a listing's node (search results, a server's folders)
      // can be another object for the same album, and one the index can't place says no copy
      const key = nodeKey(a);
      const self = copies.find((b) => nodeKey(b) === key);
      if (self && copies.length > 1) {
        const formatOf = (x: MediaNode): string | null =>
          x.copy?.format ?? albumFormat(index.tracksOf(x)).label;
        parts.push(whichCopy(self, copies, formatOf, shown));
      }
      return parts.length > 0 ? parts.join(FACT_SEP) : undefined;
    },
    ownAlbum(a) {
      const key = nodeKey(a);
      return (albumsByKey().get(albumKey(a)) ?? []).find((b) => nodeKey(b) === key);
    },
    trackCopyBadge(t, shown) {
      // each track of an album that wears a chip, to its album: the chip itself is asked per row,
      // as what the list already says can differ
      const albums = lazy("trackCopyAlbums", () => {
        const m = new Map<string, MediaNode>();
        for (const a of index.albums)
          if (index.copyBadge(a)) for (const x of index.tracksOf(a)) m.set(nodeKey(x), a);
        return m;
      });
      const a = albums.get(nodeKey(t));
      return a ? index.copyBadge(a, shown) : undefined;
    },
    artistBadge(a) {
      const libraries = lazy("artistLibraries", () => {
        const m = new Map<string, Set<string>>();
        for (const g of pools)
          for (const { title } of g.artists) {
            const k = nameKey(title);
            const set = m.get(k);
            if (set) set.add(g.udn);
            else m.set(k, new Set([g.udn]));
          }
        return m;
      });
      const held = libraries.get(nameKey(a.title))?.size ?? 0;
      return held > 1 ? (a.serverName ?? undefined) : undefined;
    },
    get albumCodecs() {
      return lazy("albumCodecs", () => {
        const m = new Map<string, Set<string>>();
        for (const a of index.albums) {
          const set = new Set<string>();
          for (const t of index.tracksOf(a)) for (const tag of formatTags(t.format)) set.add(tag);
          if (set.size > 0) m.set(nodeKey(a), set);
        }
        return m;
      });
    },
    get compilationKeys() {
      return lazy("compilationKeys", () => {
        const keys = new Set<string>();
        for (const a of index.albums) if (isCompilation(a, index.tracksOf(a))) keys.add(nodeKey(a));
        return keys;
      });
    },
    get artists() {
      // THE one grouping (shared/model artistGroups), main's too: every PERFORMER is an artist,
      // never the packed "A; B" string (a featured singer gets a row with their one track, the
      // headliner keeps every track of the album, 2026-08-15), and a server picture that is a
      // cover is no artist's own
      return lazy("artists", () =>
        [...artistGroups(pools).values()]
          .filter((a) => a.albums.length > 0 || a.tracks.length > 0)
          .map((a) => ({
            key: a.key,
            name: a.name,
            ownArt: a.own,
            artUrl: a.own ?? a.cover,
            tracks: a.tracks,
            albums: [...a.albums].sort(
              (x, y) =>
                (y.year ?? "").localeCompare(x.year ?? "") || x.title.localeCompare(y.title),
            ),
          }))
          .sort((a, b) => nameSortKey(a.name).localeCompare(nameSortKey(b.name))),
      );
    },
    get albumGenres() {
      return lazy("albumGenres", () => genreOptionsOf(index.albums));
    },
    get albumDecades() {
      return lazy("albumDecades", () => decadeOptionsOf(index.albums));
    },
    get trackGenres() {
      return lazy("trackGenres", () => genreOptionsOf(index.tracks));
    },
    get trackDecades() {
      return lazy("trackDecades", () => decadeOptionsOf(index.tracks));
    },
  };
  return index;
}

const built = new WeakMap<readonly LibraryShelf[], LensIndex>();

/** The index for a pools snapshot, made once per snapshot for the session. */
export function lensIndexOf(pools: readonly LibraryShelf[]): LensIndex {
  let index = built.get(pools);
  if (!index) {
    index = build(pools);
    built.set(pools, index);
  }
  return index;
}

export function useLensIndex(pools: readonly LibraryShelf[]): LensIndex {
  return useMemo(() => lensIndexOf(pools), [pools]);
}
