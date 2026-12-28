import { libraryHeartKey } from "@shared/displayControl";
import {
  copyMarkOf,
  favoritesOutside,
  heartOf,
  heartPeersFrom,
  nodeFavorite,
  playingCopyOf,
  type Favorite,
  type FavoriteMedia,
  type HeartItem,
  type MediaIndexPools,
  type MediaNode,
  type TrackInfoQuery,
} from "@shared/model";
import { getFavorites } from "../data/favorites";
import { poolsKept, status } from "./mediaIndex";

/**
 * THE HEARTS OF A SECOND SCREEN (0.20.0, app/display): which copies of the library are favorites,
 * told apart by the window's own rule (shared/model heartOf) against the library a page is answered
 * from (mediaIndex poolsKept), and a favorite as it is stored.
 */

/** The library's copies by content, made once for each reading of the indexes. */
let peers: { pools: MediaIndexPools[]; of: ReturnType<typeof heartPeersFrom> } | null = null;
function peersOf(
  item: Pick<HeartItem, "kind" | "title" | "artist" | "album">,
): readonly MediaNode[] {
  const pools = poolsKept();
  if (peers?.pools !== pools) peers = { pools, of: heartPeersFrom(pools) };
  return peers.of(item);
}

/** The favorite this copy carries, or null. */
export const carriedHeart = (item: HeartItem): FavoriteMedia | null =>
  heartOf(item, getFavorites(), peersOf(item));

/** An album or a track of the library, by its server and its id there; null for one it hasn't. */
export function libraryNode(kind: "album" | "track", server: string, id: string): MediaNode | null {
  const pool = poolsKept().find((p) => p.udn === server);
  return (kind === "album" ? pool?.albums : pool?.tracks)?.find((n) => n.id === id) ?? null;
}

/** THE LIBRARY'S FAVORITES, each copy by its key (libraryHeartKey), in the favorites' order: what a
 *  screen lights its Liner Notes hearts by. Asked at every push a control line follows, so it is
 *  the same list until a favorite or an index changes. */
let hearts: { favorites: readonly Favorite[]; pools: MediaIndexPools[]; keys: string[] } | null =
  null;
export function libraryHearts(): readonly string[] {
  const favorites = getFavorites();
  const pools = poolsKept();
  if (hearts?.favorites !== favorites || hearts.pools !== pools) {
    const keys = new Set<string>();
    for (const f of favorites) {
      if (f.kind === "station") continue;
      for (const n of peersOf(f))
        if (n.serverUdn && carriedHeart(nodeFavorite(n)))
          keys.add(libraryHeartKey(n.serverUdn, n.id));
    }
    hearts = { favorites, pools, keys: [...keys] };
  }
  return hearts.keys;
}

/** THE FAVORITES IN NO LIBRARY, by their keys (shared/model favoritesOutside), for a screen's list of
 *  them: as libraryHearts, the same until a favorite, an index or the libraries there are change, and
 *  nothing is said while that isn't known. */
let lost: {
  favorites: readonly Favorite[];
  pools: MediaIndexPools[];
  libraries: string;
  keys: ReadonlySet<string>;
} | null = null;
export function favoritesLost(): ReadonlySet<string> {
  const favorites = getFavorites();
  const pools = poolsKept();
  const there = status();
  const libraries = there.map((x) => x.udn).join("|");
  if (lost?.favorites !== favorites || lost.pools !== pools || lost.libraries !== libraries)
    lost = {
      favorites,
      pools,
      libraries,
      keys: favoritesOutside(favorites, pools, there) ?? new Set(),
    };
  return lost.keys;
}

/** Omit that distributes over the Favorite union. */
type Unmade = { [K in Favorite as K["kind"]]: Omit<K, "addedAt"> }[Favorite["kind"]];

/** A favorite made now, a track's or an album's on its own copy (shared/model copyMarkOf). */
export function madeNow(fav: Unmade, addedAt = Date.now()): Favorite {
  return fav.kind === "station"
    ? { ...fav, addedAt }
    : { ...fav, addedAt, copy: copyMarkOf(fav, addedAt) };
}

/** THE COPY OF ITS ALBUM THAT IS PLAYING, by its key, or null for one the library hasn't: a second
 *  screen can't tell it from another alike (shared/model playingCopyOf). Asked at every push a
 *  control line follows, so it is looked for once a track. */
let copy: { track: string; pools: MediaIndexPools[]; key: string | null } | null = null;
export function playingAlbumKey(query: TrackInfoQuery): string | null {
  const track = JSON.stringify(query);
  const pools = poolsKept();
  if (copy?.track !== track || copy.pools !== pools) {
    const album = playingCopyOf(query, pools)?.album;
    copy = {
      track,
      pools,
      key: album?.serverUdn ? libraryHeartKey(album.serverUdn, album.id) : null,
    };
  }
  return copy.key;
}
