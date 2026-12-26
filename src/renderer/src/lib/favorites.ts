import {
  type MediaIndexPools,
  type MediaIndexStatus,
  type MediaNode,
  type MediaServerInfo,
} from "@shared/model";
import {
  copyMarkOf,
  favoriteKey,
  heartOf,
  heartPeersFrom,
  type Favorite,
  type FavoriteAct,
  type FavoriteActed,
  type FavoriteMedia,
  type HeartItem,
  type PlaylistItem,
} from "@shared/model";
import { QueueDeclined, tt } from "@/api";
import { useStore } from "@/store";
import { cachedPools } from "@/hooks/useIndexPools";
import { fromFavorite, fromNode, refToPlaylistItem } from "@/lib/mediaRef";

// Renderer-side favorites helpers: whether a copy is hearted, toggling, and acting on a media
// favorite (found in main, by its id or by its content).

/** The other copies a heart is told apart from: the last pools snapshot this window read, by
 *  content (made once per snapshot). */
let peers: { pools: MediaIndexPools[]; of: ReturnType<typeof heartPeersFrom> } | null = null;
function heartPeers(item: HeartItem): readonly MediaNode[] {
  const pools = cachedPools();
  if (!pools) return [];
  if (peers?.pools !== pools) peers = { pools, of: heartPeersFrom(pools) };
  return peers.of(item);
}

/** The favorite this copy carries, if any (0.13.0: each copy its own heart; shared/model
 *  heartOf against the library's other copies). */
export function heartOfItem(
  item: HeartItem,
  favorites: readonly Favorite[] = useStore.getState().favorites,
): FavoriteMedia | null {
  return heartOf(item, favorites, heartPeers(item));
}

/** Is this hearted: a station by its URL, a track or an album by its copy. Every surface's heart
 *  asks this, never a key compared with a key. */
export function isFavorited(fav: NewFavorite, favorites: readonly Favorite[]): boolean {
  return fav.kind === "station"
    ? favorites.some((f) => favoriteKey(f) === favoriteKey({ ...fav, addedAt: 0 }))
    : heartOfItem(fav, favorites) != null;
}

/** Omit that distributes over the Favorite union (plain Omit collapses it). */
export type NewFavorite = {
  [K in Favorite as K["kind"]]: Omit<K, "addedAt">;
}[Favorite["kind"]];

/**
 * Add-or-remove; resolves to the new "is favorited" state. A station by its URL; a track or an
 * album by its COPY (0.13.0): the heart this copy carries is removed, else a new one is made with
 * the copy's mark, beside any other copy's.
 *
 * Every UI toggle lands on the undo stack (the inverse is the same toggle);
 * `silent` is for the calls that must NOT push — undo closures themselves,
 * and batch verbs that push one aggregate entry for the lot.
 */
export async function toggleFavorite(
  fav: NewFavorite,
  opts?: { silent?: boolean },
): Promise<boolean> {
  const addedAt = Date.now();
  const favorites = useStore.getState().favorites;
  const carried =
    fav.kind === "station"
      ? (favorites.find((f) => favoriteKey(f) === favoriteKey({ ...fav, addedAt })) ?? null)
      : heartOfItem(fav, favorites);
  const exists = carried != null;
  const full: Favorite =
    fav.kind === "station"
      ? { ...fav, addedAt }
      : { ...fav, addedAt, copy: copyMarkOf(fav, addedAt) };
  if (!opts?.silent) {
    const name = ("title" in fav ? fav.title : null) ?? ("name" in fav ? fav.name : null);
    useStore
      .getState()
      .pushUndo(
        exists
          ? `Remove ${name ? `“${name}”` : "Favorite"} from Favorites`
          : `Add ${name ? `“${name}”` : "Favorite"} to Favorites`,
        () => void toggleFavorite(fav, { silent: true }),
      );
  }
  if (carried) {
    await tt.favoriteRemove(favoriteKey(carried));
    return false;
  }
  await tt.favoriteAdd(full);
  return true;
}

/** Is there ANY route to this favorite right now: its own server, a search, or the index of a
 *  server that can't be searched (the streamer's own drive)? */
export const favoriteHasRoute = (
  fav: Pick<FavoriteMedia, "serverUdn">,
  servers: readonly MediaServerInfo[],
  indexes: ReadonlyArray<Pick<MediaIndexStatus, "udn" | "state">>,
): boolean =>
  servers.some(
    (s) =>
      s.udn === fav.serverUdn ||
      s.searchable ||
      indexes.some((x) => x.udn === s.udn && x.state === "ready"),
  );

/** What came of acting on a favorite, the person's no to a large album included. */
export type FavoriteOutcome = FavoriteActed | { result: "declined" };

/** A media favorite found and acted on: main's one way (main/media/favoriteAct), its failures
 *  answered rather than thrown, so a caller says each once. */
export async function favoriteAct(fav: FavoriteMedia, act: FavoriteAct): Promise<FavoriteOutcome> {
  try {
    return await tt.favoriteAct(fav, act);
  } catch (e) {
    return { result: e instanceof QueueDeclined ? "declined" : "no-server" };
  }
}

/** A favorite's items for a playlist: a track as it is, an album its tracks, found the way a play
 *  finds it. */
export async function favoritePlaylistItems(fav: FavoriteMedia): Promise<PlaylistItem[]> {
  if (fav.kind === "track") return [refToPlaylistItem(fromFavorite(fav))];
  const at = await favoriteAct(fav, { kind: "find" });
  if (!("objectId" in at)) return [];
  const listed = await tt
    .mediaBrowse(at.serverUdn, at.objectId, fav.titlePath ?? [fav.title])
    .catch((): MediaNode[] => []);
  return listed
    .filter((c) => !c.isContainer)
    .map((c) => refToPlaylistItem(fromNode(c, at.serverUdn)));
}
