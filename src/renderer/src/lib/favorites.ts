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
  type SongCopies,
} from "@shared/model";
import { QueueDeclined, tt } from "@/api";
import { useStore } from "@/store";
import { cachedPools } from "@/hooks/useIndexPools";
import { fromFavorite, fromNode, refToPlaylistItem } from "@/lib/mediaRef";
import { addedAsStep } from "@/lib/queueEdits";

// Renderer-side favorites helpers: whether a copy is hearted, toggling, and acting on a media
// favorite (found in main, by its id or by its content).

/** The library's copies of a song or an album, which a heart is told apart from and a song's other
 *  names are read from: the last pools snapshot this window read, by content (made once per
 *  snapshot). */
let peers: { pools: MediaIndexPools[]; of: ReturnType<typeof heartPeersFrom> } | null = null;
export const libraryCopies: SongCopies = (item) => {
  const pools = cachedPools();
  if (!pools) return [];
  if (peers?.pools !== pools) peers = { pools, of: heartPeersFrom(pools) };
  return peers.of(item);
};

/** The favorite this copy carries, if any (0.13.0: each copy its own heart; shared/model
 *  heartOf against the library's other copies). */
export function heartOfItem(
  item: HeartItem,
  favorites: readonly Favorite[] = useStore.getState().favorites,
): FavoriteMedia | null {
  return heartOf(item, favorites, libraryCopies(item));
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

/** The favorite a thing carries now: a station's by its address, a track's or an album's by its copy. */
const carriedBy = (fav: NewFavorite): Favorite | null => {
  const { favorites } = useStore.getState();
  if (fav.kind !== "station") return heartOfItem(fav, favorites);
  const key = favoriteKey({ ...fav, addedAt: 0 });
  return favorites.find((f) => favoriteKey(f) === key) ?? null;
};

/** A favorite made now, with its copy's mark (0.13.0), beside any other copy's. */
const madeNow = (fav: NewFavorite): Favorite => {
  const addedAt = Date.now();
  return fav.kind === "station"
    ? { ...fav, addedAt }
    : { ...fav, addedAt, copy: copyMarkOf(fav, addedAt) };
};

/** Whether `made` is a new favorite of the very copy `gone` was on: taken away and hearted again, a
 *  song has a new favorite, with its own key. */
const madeAgain = (made: Favorite, gone: Favorite): boolean =>
  made.kind !== "station" && gone.kind !== "station" && heartOfItem(made, [gone]) != null;

/**
 * FAVORITES MADE OR TAKEN AWAY, AS ONE STEP OF UNDO: every heart in the window comes here (lint
 * undo-step), or Undo would take back the step before it. The way back is no second press of the
 * heart, which made a NEW favorite, at the top of the list and without where the library keeps it, and
 * made one of what was already gone: a favorite taken away comes back as it was, and one made is taken
 * away. Hearted or taken away elsewhere in the meantime (a second screen), it stands as undoing leaves it.
 */
export function changeFavorites(list: readonly Favorite[], on: boolean): Promise<unknown> {
  const [first] = list;
  if (!first) return Promise.resolve();
  const what =
    list.length > 1
      ? `${list.length} Tracks`
      : `“${first.kind === "station" ? first.name : first.title}”`;
  const at = Date.now();
  const undo = (f: Favorite): Promise<unknown> | null => {
    const { favorites } = useStore.getState();
    const key = favoriteKey(f);
    const there =
      favorites.find((x) => favoriteKey(x) === key) ??
      favorites.find((x) => x.addedAt >= at && madeAgain(x, f));
    if (on) return there ? tt.favoriteRemove(favoriteKey(there)) : null;
    return there ? null : tt.favoriteAdd(f);
  };
  useStore
    .getState()
    .pushUndo(on ? `Add ${what} to Favorites` : `Remove ${what} from Favorites`, () => {
      for (const f of list) void undo(f);
    });
  return Promise.all(list.map((f) => (on ? tt.favoriteAdd(f) : tt.favoriteRemove(favoriteKey(f)))));
}

/** One made of a thing known to carry none. */
export const makeFavorite = (fav: NewFavorite): Promise<unknown> =>
  changeFavorites([madeNow(fav)], true);

/** A heart pressed: the favorite the thing carries is taken away, else one is made. */
export function toggleFavorite(fav: NewFavorite): Promise<unknown> {
  const carried = carriedBy(fav);
  return carried ? changeFavorites([carried], false) : makeFavorite(fav);
}

/** Many hearts pressed as one, those already as asked left alone. */
export function setFavorites(favs: readonly NewFavorite[], on: boolean): Promise<unknown> {
  return changeFavorites(
    favs.flatMap((fav) => {
      const carried = carriedBy(fav);
      return on ? (carried ? [] : [madeNow(fav)]) : carried ? [carried] : [];
    }),
    on,
  );
}

/**
 * The Favorites screen's list while it is open: as it was ENTERED, so one taken away keeps its row, and
 * what was hearted since above it. One hearted again is its own row again, not a second one beside it.
 */
export function favoritesAsEntered(
  entered: readonly Favorite[],
  favorites: readonly Favorite[],
): Favorite[] {
  const enteredKeys = new Set(entered.map(favoriteKey));
  const now = new Set(favorites.map(favoriteKey));
  const since = favorites.filter((f) => !enteredKeys.has(favoriteKey(f)));
  const rows = entered.map((f) => {
    if (now.has(favoriteKey(f))) return f;
    const i = since.findIndex((x) => madeAgain(x, f));
    return i === -1 ? f : (since.splice(i, 1)[0] ?? f);
  });
  return [...since, ...rows];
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
  const ask = (): Promise<FavoriteActed> => tt.favoriteAct(fav, act);
  try {
    // added to the queue, it is a step of undo as any other add is
    if (act.kind === "queue" && (act.action === "PLAY_NEXT" || act.action === "APPEND"))
      return await addedAsStep(
        ask,
        act.action,
        1,
        { title: fav.title, container: fav.kind === "album" },
        (at) => "objectId" in at,
      );
    return await ask();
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
