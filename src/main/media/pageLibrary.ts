import {
  albumFormat,
  albumTracksOf,
  artistGroups,
  type MediaIndexPools,
  type MediaNode,
} from "@shared/model";
import { foldFields, matchesWords, nameKey, queryWords } from "@shared/keys";
import { letterStartsOf, titleLetterOf } from "@shared/letters";
import { findInLibrary, type LibraryFound, searchedOf } from "@shared/libraryFind";
import {
  type LibraryShelf,
  type PageLibraryApi,
  type TitleTracks,
  type TrackId,
  type TracksAsk,
  type TracksPage,
  TRACKS_ASK_MAX,
} from "@shared/pageLibrary";
import { type TrackOrder, trackComparator } from "@shared/trackOrder";
import { artIdOf } from "../servers/displayFeed";

/**
 * THE LIBRARY, AS A SECOND SCREEN ASKS FOR IT (0.20.0, shared/pageLibrary): each answer made from the
 * pools handed in (mediaIndex poolsKept: a rebuilding library's last build among them) by the rules
 * the window goes by. The pools are one object until a library changes, so what is worked out from
 * them whole (the shelf, an order, a track's words) is worked out once and kept with them.
 */

/** What is worked out from one set of pools, gone with it. */
interface Worked {
  shelf?: LibraryShelf[];
  orders: Map<TrackOrder, MediaNode[]>;
  /** The last narrowing: a scrolling page asks for the same one a stretch at a time. */
  narrowed?: { find: string; order: TrackOrder; tracks: MediaNode[] };
}
const worked = new WeakMap<readonly MediaIndexPools[], Worked>();
function workedFor(pools: readonly MediaIndexPools[]): Worked {
  let w = worked.get(pools);
  if (!w) worked.set(pools, (w = { orders: new Map() }));
  return w;
}

/** A library's tracks by their album's title: kept with the library, which other libraries' changes
 *  leave alone. */
const byTitle = new WeakMap<MediaIndexPools, Map<string, MediaNode[]>>();
function titlesOf(pool: MediaIndexPools): Map<string, MediaNode[]> {
  let map = byTitle.get(pool);
  if (!map) {
    byTitle.set(pool, (map = new Map<string, MediaNode[]>()));
    for (const t of pool.tracks) {
      if (!t.album) continue;
      const k = nameKey(t.album);
      const list = map.get(k);
      if (list) list.push(t);
      else map.set(k, [t]);
    }
  }
  return map;
}

/** Every library's albums and artists. An album another copy of is in the same library says its
 *  tracks' format, which tells them apart in a list; an artist keeps only a picture of their own,
 *  since it takes the tracks' covers to know one from a cover (artistGroups). */
function shelfOf(pools: readonly MediaIndexPools[]): LibraryShelf[] {
  const people = artistGroups(pools);
  return pools.map((pool) => {
    const same = new Map<string, MediaNode[]>();
    for (const a of pool.albums) {
      const k = nameKey(a.title);
      const list = same.get(k);
      if (list) list.push(a);
      else same.set(k, [a]);
    }
    const albums = pool.albums.map((a) => {
      const albumsOf = same.get(nameKey(a.title)) ?? [a];
      const twins = albumsOf.filter((b) => nameKey(b.artist) === nameKey(a.artist));
      if (twins.length < 2 || !a.copy) return a;
      const tracks = titlesOf(pool).get(nameKey(a.title)) ?? [];
      const format = albumFormat(albumTracksOf(a, { albums: albumsOf, tracks })).label;
      return { ...a, copy: { ...a.copy, format } };
    });
    const artists = pool.artists.map((a) =>
      a.artUrl && people.get(nameKey(a.title))?.own !== a.artUrl ? { ...a, artUrl: null } : a,
    );
    const { tracks: _tracks, ...rest } = pool;
    return { ...rest, statusId: artIdOf(pool.udn), albums, artists };
  });
}

function titleTracks(pools: readonly MediaIndexPools[], titles: readonly string[]): TitleTracks[] {
  const want = [...new Set(titles.map((t) => nameKey(t)))];
  return pools.map((pool) => ({
    udn: pool.udn,
    tracks: want.flatMap((k) => titlesOf(pool).get(k) ?? []),
  }));
}

/** A track's words, folded once. */
const folded = new WeakMap<MediaNode, string>();
const words = (t: MediaNode): Array<string | null> => [t.title, t.artist, t.album, t.year];
function foldedOf(t: MediaNode): string {
  let f = folded.get(t);
  if (f == null) folded.set(t, (f = foldFields(words(t))));
  return f;
}

/** What each order's letters are of; an order by year has none. */
const LETTERS: Record<TrackOrder, ((tracks: MediaNode[]) => ReadonlyMap<string, number>) | null> = {
  title: (ts) =>
    letterStartsOf(
      ts.map((t) => t.title),
      titleLetterOf,
    ),
  artist: (ts) => letterStartsOf(ts.map((t) => t.artist ?? "")),
  album: (ts) =>
    letterStartsOf(
      ts.map((t) => t.album ?? ""),
      titleLetterOf,
    ),
  year: null,
};

/** Every track in an order. */
function ordered(pools: readonly MediaIndexPools[], order: TrackOrder): MediaNode[] {
  const { orders } = workedFor(pools);
  let all = orders.get(order);
  if (!all) {
    all = pools.flatMap((p) => p.tracks).sort(trackComparator(order, pools));
    orders.set(order, all);
  }
  return all;
}

function trackPlace(
  pools: readonly MediaIndexPools[],
  order: TrackOrder,
  { serverUdn, id }: TrackId,
): number | null {
  const at = ordered(pools, order).findIndex((t) => t.id === id && t.serverUdn === serverUdn);
  return at < 0 ? null : at;
}

function tracksPage(pools: readonly MediaIndexPools[], ask: TracksAsk): TracksPage {
  const w = workedFor(pools);
  const all = ordered(pools, ask.order);
  const find = queryWords(ask.find);
  let tracks = all;
  if (find.length > 0) {
    if (w.narrowed?.find !== ask.find || w.narrowed.order !== ask.order)
      w.narrowed = {
        find: ask.find,
        order: ask.order,
        tracks: all.filter((t) => matchesWords(find, words(t), foldedOf(t))),
      };
    tracks = w.narrowed.tracks;
  }
  const from = Math.max(0, Math.trunc(ask.from));
  const count = Math.min(TRACKS_ASK_MAX, Math.max(0, Math.trunc(ask.count)));
  const letters = LETTERS[ask.order]?.(tracks);
  return {
    all: all.length,
    total: tracks.length,
    tracks: tracks.slice(from, from + count),
    letters: letters ? [...letters] : null,
  };
}

/** The most of a kind a search is answered with. */
const FIND_MAX = 50;

const found = (
  pools: readonly MediaIndexPools[],
  typed: string,
  max?: number | null,
): LibraryFound =>
  findInLibrary(searchedOf(pools), typed, Math.min(FIND_MAX, Math.max(1, Math.trunc(max ?? 5))));

type Answers = {
  [M in keyof PageLibraryApi]: (
    ...args: Parameters<PageLibraryApi[M]>
  ) => Awaited<ReturnType<PageLibraryApi[M]>>;
};

/** The answers to a page's library reads, from the pools `kept` hands over as each is asked. */
export function pageLibrary(kept: () => MediaIndexPools[]): Answers {
  return {
    libraryShelf: () => {
      const pools = kept();
      return (workedFor(pools).shelf ??= shelfOf(pools));
    },
    libraryTitleTracks: (titles) => titleTracks(kept(), titles),
    libraryTracks: (ask) => tracksPage(kept(), ask),
    libraryTrackPlace: (order, track) => trackPlace(kept(), order, track),
    libraryFind: (typed, max) => found(kept(), typed, max),
  };
}
