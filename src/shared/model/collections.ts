// The user's own collections: the recently-played log, favorites and playlists, with the
// content identity that lets each survive a media server re-indexing (a favorite and a
// playlist entry key on the same lowercased fields, so the healing path is shared).

import type { ZonePlayState } from "../smoip";
import { contentRowsHash, isRadioMetadata, playingStationName, radioTrackTitle } from "../smoip";
import { saidArtistOn, trackArtists, type MediaItemAction, type MediaNode } from "./media";
import type { AppSettings } from "./settings";
import { type CopyFacts, artAddress, artHostOf, contradicts, copiesOf, nodeFacts } from "./copies";
import { playKey } from "./listening";
import { nameKey } from "@shared/keys";

// --------------------------------------------------------------- recently played

/**
 * One entry in the local recently-played log. The streamer keeps no history, so
 * the main process records each track it sees pass through /zone/play_state.
 * A bounded convenience log — explicitly not a database.
 */
export interface RecentTrack {
  /** When the track first appeared (ms epoch). */
  at: number;
  /** Song title. Null for a songless state (radio that emits no song, or echoes its own name). */
  title: string | null;
  artist: string | null;
  album: string | null;
  /** Set for internet radio — the station name (title then carries the song). */
  station: string | null;
  artUrl: string | null;
  /** Human source label (e.g. "Media Library", "AirPlay"), best-effort. */
  source: string | null;
  /** SMOIP source id (e.g. "AIRPLAY", "IR", "MEDIA_PLAYER") — lets a row re-activate the source. */
  sourceId: string | null;
  /** Queue item id at record time — lets a local row replay the track if it's still queued. */
  queueId: number | null;
  isRadio: boolean;
  /** Airable radio id, if any — used to match a station back to a preset for re-tuning. */
  radioId: number | null;
  /**
   * Grouping key for continuous sessions. `radio:<station>` or `src:<sourceId>` for
   * sources whose now-playing song changes over one continuous session; null for a
   * discrete queued track, which never groups. Optional so pre-upgrade logs still load.
   */
  session: string | null;
  /** The streamer that played it, by udn (0.8.0 on, additive; older entries carry none). */
  streamer?: string | null;
}

/**
 * Does a recently-played entry describe what /zone/play_state currently
 * reports? Mirrors the recording normalization in main/data/recents.ts (title-keyed;
 * a radio "song" that's absent or just echoes the station name is null), so the
 * Recently Played screen can mark its head entry live without drifting from how
 * entries were written.
 */
export function recentMatchesPlayState(e: RecentTrack, ps: ZonePlayState | null): boolean {
  const md = ps?.metadata;
  if (!md) return false;
  const eq = (a: string | null | undefined, b: string | null | undefined): boolean =>
    nameKey(a) === nameKey(b);
  const isRadio = isRadioMetadata(md);
  if (e.isRadio !== isRadio) return false;
  if (isRadio) {
    return eq(e.station, md.station) && eq(e.title, radioTrackTitle(md));
  }
  return e.title != null && eq(e.title, md.title);
}

// -------------------------------------------------------------------- favorites

/**
 * A favorited radio station. The stream URL is the identity — playing needs
 * no resolution at all (streamRadio with the stored url+name). The
 * radio-browser uuid is a recovery hint for URL rot: an on-demand re-lookup,
 * user-initiated only (never a click-ping — the privacy stance holds).
 */
export interface FavoriteStation {
  kind: "station";
  addedAt: number;
  name: string;
  url: string;
  favicon: string | null;
  radioBrowserUuid: string | null;
}

/**
 * A favorited album or track, keyed on CONTENT identity (title/artist/album)
 * — UPnP object ids rot, so `objectId` is only a fast-path hint and playing
 * falls back to a scoped library search. `serverUdn` is where it was hearted
 * (null for content-only entries from the Now Playing heart); `titlePath` is
 * the breadcrumb trail at heart time, feeding the browse re-walk.
 */
export interface FavoriteMedia {
  kind: "album" | "track";
  addedAt: number;
  title: string;
  artist: string | null;
  /** Tracks only — the album the track belongs to. */
  album: string | null;
  artUrl: string | null;
  serverUdn: string | null;
  serverName: string | null;
  objectId: string | null;
  titlePath: string[] | null;
  /** Track length in seconds, captured at heart time (tracks; null when the
   *  source had none — favorites hearted before this field show blank). */
  durationSecs?: number | null;
  /** WHICH COPY the heart is on (0.13.0: each copy its own, across servers): its
   *  server and item at heart time, or the moment it was made. It makes favoriteKey one per
   *  copy, so two copies of one album can each be hearted. Absent on hearts from before, whose
   *  server, item, picture and length still say which copy they are (heartOf). */
  copy?: string;
  /** The copy's sample rate and bit depth at heart time (0.13.0), when it was known: what tells
   *  two copies on one server apart, and what the Favorites screen shows beside the name. */
  rate?: number | null;
  bits?: number | null;
}

export type Favorite = FavoriteStation | FavoriteMedia;

/**
 * WHETHER A FAVORITE IS WHAT PLAYS (the Favorites screen's rule, 0.18.0 one home for a second
 * screen's Favorites too): a station by the playing station's name (playingStationName); an album
 * by the playing track's album, a track by its title, each with the artist where both know it (any
 * name the library has the song under: creditedTo), and only while the queue is what plays
 * (`queueAudible`, the media player the active source).
 */
export function favoriteIsPlaying(
  f: Favorite,
  playState: ZonePlayState | null,
  queueAudible: boolean,
  copiesOf: SongCopies = NO_COPIES,
): boolean {
  if (f.kind === "station") {
    const station = playingStationName(playState);
    return station != null && nameKey(f.name) === station;
  }
  const md = playState?.metadata;
  if (!queueAudible || md == null) return false;
  if ((f.kind === "album" ? md.album : md.title) !== f.title) return false;
  if (f.artist == null || md.artist == null) return true;
  const { title, artist, album } = md;
  return creditedTo(f.artist, artist, () =>
    title ? copiesOf({ kind: "track", title, artist, album: album ?? null }) : [],
  );
}

/** The library's copies of a song or an album by its content (heartPeersFrom). */
export type SongCopies = (
  item: Pick<FavoriteMedia, "kind" | "title" | "artist" | "album">,
) => readonly MediaNode[];
const NO_COPIES: SongCopies = () => [];

/** Whether two names credit one song: the same name, or both on a copy of it in the library. A song
 *  saved from the library has its performer, and the streamer may say the album's artist for it
 *  ("Various Artists" on a compilation). */
const creditedTo = (a: string, b: string, copies: () => readonly MediaNode[]): boolean =>
  nameKey(a) === nameKey(b) || copies().some((n) => saidArtistOn(a, n) && saidArtistOn(b, n));

/** Every name a track goes by, as keys: `own`, and what the library's copies of it say (each
 *  performer, and the album's artist). */
const namesOf = (own: string | null, copies: readonly Credited[]): string[] => [
  ...new Set(
    [own, ...copies.flatMap((n) => [n.artist, ...trackArtists(n), n.albumArtist])].flatMap(
      (a, i) => (a || i === 0 ? [nameKey(a)] : []),
    ),
  ),
];
type Credited = Pick<MediaNode, "artist" | "artists" | "albumArtist">;

/** Whether a favorite and a track may be one song by its title and album, whoever each says made it:
 *  which it is takes the library (heartOf). */
export const mayBeSong = (
  f: Favorite,
  t: Pick<FavoriteMedia, "title" | "album">,
): f is FavoriteMedia =>
  f.kind === "track" &&
  nameKey(f.title) === nameKey(t.title) &&
  nameKey(f.album) === nameKey(t.album);

/** The content a favorite is of, with no copy: what two copies of one album share. Stations key
 *  on the URL; media on lowercased content fields, without the server. */
export function favoriteContentKey(
  f: Favorite | Pick<FavoriteMedia, "kind" | "title" | "artist" | "album">,
): string {
  if (f.kind === "station") return `station:${f.url}`;
  if (f.kind === "album") return `album:${nameKey(f.title)}:${nameKey(f.artist)}`;
  return `track:${nameKey(f.title)}:${nameKey(f.artist)}:${nameKey(f.album)}`;
}

/**
 * A favorite's identity: its content and, since 0.13.0, the copy it is on (FavoriteMedia.copy),
 * so the store keeps one per copy. Adds, removals and updates go by it; whether a thing is
 * hearted is heartOf's question, never a key compared with a payload's.
 */
export function favoriteKey(f: Favorite): string {
  const k = favoriteContentKey(f);
  return f.kind !== "station" && f.copy ? `${k}@${f.copy}` : k;
}

/** What a favorite's picture is looked for by where the one saved is gone (libraryArtByKeys): a
 *  track's play key, an album's with no title, which its album part answers. */
export const savedArtKey = (
  f: Pick<FavoriteMedia, "kind" | "title" | "artist" | "album">,
): string =>
  f.kind === "album" ? playKey(null, f.artist, f.title) : playKey(f.title, f.artist, f.album);

/** A new heart's copy mark: its server and item when it came from the library, else the moment
 *  it was made (one heart per copy, however the copy was named). */
export function copyMarkOf(
  f: Pick<FavoriteMedia, "serverUdn" | "objectId">,
  addedAt: number,
): string {
  return f.serverUdn && f.objectId ? `${f.serverUdn}|${f.objectId}` : `t${addedAt}`;
}

/** What a heart, or a thing that may be hearted, says about its copy (copies.ts). */
export function heartFacts(
  f: Pick<FavoriteMedia, "artUrl" | "serverUdn" | "durationSecs" | "rate" | "bits">,
): CopyFacts {
  return {
    art: artAddress(f.artUrl),
    server: f.serverUdn ?? null,
    host: artHostOf(f.artUrl),
    secs: f.durationSecs ?? null,
    rate: f.rate ?? null,
    bits: f.bits ?? null,
  };
}

/** A thing that may be hearted: its content, and what it says about its copy. */
export type HeartItem = Pick<
  FavoriteMedia,
  "kind" | "title" | "artist" | "album" | "artUrl" | "serverUdn" | "durationSecs" | "rate" | "bits"
>;

/** An album or a track of the library as a favorite keeps it, before the moment it is made and its
 *  copy's mark: what an agent's heart and a second screen's are made from. */
export function nodeFavorite(n: MediaNode): Omit<FavoriteMedia, "addedAt" | "copy"> {
  return {
    kind: n.isContainer ? "album" : "track",
    title: n.title,
    artist: n.artist,
    album: n.isContainer ? null : n.album,
    artUrl: n.artUrl,
    serverUdn: n.serverUdn ?? null,
    serverName: n.serverName ?? null,
    objectId: n.id,
    titlePath: n.titlePath ?? null,
    durationSecs: n.isContainer ? null : n.durationSecs,
    rate: n.format?.rate ?? null,
    bits: n.format?.bits ?? null,
  };
}

/** Whether a library node is a media favorite's content: a favorite found again by what it is
 *  rather than by its id. A side that doesn't say an artist or an album doesn't refuse on it. */
export function favoriteMatchesNode(fav: FavoriteMedia, n: MediaNode): boolean {
  const same = (a: string | null | undefined, b: string | null | undefined): boolean =>
    nameKey(a) === nameKey(b);
  if (!same(fav.title, n.title)) return false;
  if (fav.artist != null && n.artist != null && !saidArtistOn(fav.artist, n)) return false;
  if (fav.kind === "album") return n.isContainer && n.upnpClass.includes("musicAlbum");
  if (fav.album != null && n.album != null && !same(fav.album, n.album)) return false;
  return !n.isContainer;
}

/** What a favorite in no library says for itself, wherever favorites are listed. */
export const NOT_IN_LIBRARY = "Not in your library";

/**
 * THE FAVORITES NO LIBRARY HOLDS (0.20.0), by their keys (favoriteKey): a song hearted as it came
 * over AirPlay or from a streaming service, or one since taken out of the library, which a play can't
 * find. Held is what a play finds it by: its own item, or its content (favoriteMatchesNode).
 *
 * NULL WHILE THAT ISN'T KNOWN: every library there is (`libraries`) has to be among the pools, or
 * the one not read yet may be the one that has it. And nothing is said of a favorite whose own
 * library isn't among them: that library is away, which says nothing of what is in it.
 */
export function favoritesOutside(
  favorites: readonly Favorite[],
  pools: ReadonlyArray<{
    udn: string;
    albums: readonly MediaNode[];
    tracks: readonly MediaNode[];
  }>,
  libraries: ReadonlyArray<{ udn: string }>,
): ReadonlySet<string> | null {
  const read = new Set(pools.map((g) => g.udn));
  if (libraries.length === 0 || libraries.some((l) => !read.has(l.udn))) return null;
  // the favorites still to be found, by title: a library is gone through once, whatever their number
  const lost = new Map<string, FavoriteMedia[]>();
  for (const f of favorites) {
    if (f.kind === "station" || (f.serverUdn && !read.has(f.serverUdn))) continue;
    const k = `${f.kind}:${nameKey(f.title)}`;
    lost.set(k, [...(lost.get(k) ?? []), f]);
  }
  const ids = new Map<string, FavoriteMedia>();
  for (const f of [...lost.values()].flat())
    if (f.serverUdn && f.objectId) ids.set(`${f.serverUdn}|${f.objectId}`, f);
  const held = new Set<FavoriteMedia>();
  for (const g of pools) {
    const look = (kind: "album" | "track", nodes: readonly MediaNode[]): void => {
      for (const n of nodes) {
        const own = ids.get(`${g.udn}|${n.id}`);
        if (own) held.add(own);
        for (const f of lost.get(`${kind}:${nameKey(n.title)}`) ?? [])
          if (!held.has(f) && favoriteMatchesNode(f, n)) held.add(f);
      }
    };
    if (lost.size > 0) {
      look("album", g.albums);
      look("track", g.tracks);
    }
  }
  return new Set([...lost.values()].flat().flatMap((f) => (held.has(f) ? [] : [favoriteKey(f)])));
}

/** What may be done with a media favorite once it is found: played (an album from its first track,
 *  the queue replaced; a track now), queued, saved to a preset, or only found. */
export type FavoriteAct =
  | { kind: "play" }
  | { kind: "queue"; action: MediaItemAction }
  | { kind: "preset"; slot: number }
  | { kind: "find" };

/** What came of it, with where it was found. "healed": found again under another id on its own
 *  server, which its heart now holds. */
export type FavoriteActed =
  | { result: "ok" | "healed"; serverUdn: string; serverName: string; objectId: string }
  | { result: "missing" | "no-server" };

/** A track favorite's entry in a queue, the one to go to: the next of its copies from the playing
 *  row on, else the first; null when the queue has none. */
export function queuedFavorite<
  T extends {
    id?: number | null;
    metadata?: { title?: string | null; artist?: string | null; album?: string | null } | null;
  },
>(
  fav: Pick<FavoriteMedia, "title" | "artist" | "album">,
  items: readonly T[],
  playId: number | null,
  copiesOf: SongCopies = NO_COPIES,
): T | null {
  const by = (said: string | null | undefined): boolean =>
    fav.artist == null ||
    said == null ||
    creditedTo(fav.artist, said, () => copiesOf({ ...fav, kind: "track" }));
  const copies = items.filter(
    (i) =>
      i.metadata?.title === fav.title &&
      (fav.album == null || i.metadata?.album == null || i.metadata.album === fav.album) &&
      by(i.metadata?.artist),
  );
  const at = items.findIndex((i) => i.id === playId);
  return copies.find((c) => items.indexOf(c) >= at) ?? copies[0] ?? null;
}

/** The library's albums and tracks by favorite content key, made on the first ask: the other
 *  copies a heart is told apart from (heartOf). A track is there under every name it goes by
 *  (namesOf), as the streamer may say any of them. */
export function heartPeersFrom(
  pools: ReadonlyArray<{ albums: readonly MediaNode[]; tracks: readonly MediaNode[] }>,
): SongCopies {
  let byKey: Map<string, MediaNode[]> | null = null;
  return (item) => {
    if (!byKey) {
      byKey = new Map();
      const add = (k: string, n: MediaNode): void => {
        const list = byKey?.get(k);
        if (list) list.push(n);
        else byKey?.set(k, [n]);
      };
      for (const g of pools) {
        for (const a of g.albums) add(favoriteContentKey({ ...a, kind: "album", album: null }), a);
        for (const t of g.tracks)
          for (const artist of namesOf(t.artist, [t]))
            add(favoriteContentKey({ kind: "track", title: t.title, artist, album: t.album }), t);
      }
    }
    return byKey.get(favoriteContentKey(item)) ?? [];
  };
}

/** The media favorites by content, made once per favorites list (the store hands out a new
 *  list on every change): a heart check is then one lookup, not a key made for every favorite. */
const contentMaps = new WeakMap<readonly Favorite[], Map<string, FavoriteMedia[]>>();
function byContent(favorites: readonly Favorite[]): Map<string, FavoriteMedia[]> {
  let m = contentMaps.get(favorites);
  if (!m) {
    m = new Map();
    for (const f of favorites) {
      if (f.kind === "station") continue;
      const k = favoriteContentKey(f);
      m.set(k, [...(m.get(k) ?? []), f]);
    }
    contentMaps.set(favorites, m);
  }
  return m;
}

/**
 * THE HEART A COPY CARRIES (0.13.0): of the favorites of the same content, the one whose facts
 * pick this copy out of the library's copies (`peers`: the library's albums or tracks of the same
 * content, the index's and the listing's; the item's own entry among them is recognized and
 * dropped). With no other copy known (the library not read here), a favorite of the same content
 * counts unless its facts contradict this copy's (another server, another length). A heart whose
 * copy has left the library lights every copy rather than none (copiesOf sets its facts aside).
 *
 * THE SAME CONTENT IS THE SAME SONG WHOEVER IS SAID TO MAKE IT (0.20.0): one of a compilation
 * hearted in the Library was hollow in the queue and as it played, where the streamer says "Various
 * Artists" for its performer, and a press there made a second favorite of it.
 */
export function heartOf(
  item: HeartItem,
  favorites: readonly Favorite[],
  peers: ReadonlyArray<
    Pick<MediaNode, "artUrl" | "durationSecs" | "format" | "serverUdn"> & Credited
  > = [],
): FavoriteMedia | null {
  const held = byContent(favorites);
  const names = item.kind === "track" ? namesOf(item.artist, peers) : [item.artist];
  const same = names.flatMap((artist) => held.get(favoriteContentKey({ ...item, artist })) ?? []);
  if (same.length === 0) return null;
  const mine = heartFacts(item);
  const isMine = (f: CopyFacts): boolean =>
    f.server != null &&
    f.server === mine.server &&
    f.art === mine.art &&
    (f.secs == null || mine.secs == null || Math.abs(f.secs - mine.secs) < 1);
  const copies: Array<{ f: CopyFacts; mine: boolean }> = [{ f: mine, mine: true }];
  for (const p of peers) {
    const f = nodeFacts(p);
    if (!isMine(f)) copies.push({ f, mine: false });
  }
  for (const fav of same) {
    const want = heartFacts(fav);
    const hit =
      copies.length === 1
        ? !contradicts(want, mine)
        : copiesOf(want, copies, (c) => c.f).some((c) => c.mine);
    if (hit) return fav;
  }
  return null;
}

// -------------------------------------------------------------------- playlists

/**
 * One track in a stored playlist.
 *
 * IDENTITY DISCIPLINE (the thing that makes playlists survivable): the CONTENT
 * — title/artist/album — is the durable key, and serverUdn/objectId are a fast
 * path that gets HEALED when a media server re-indexes. vibin stored bare media
 * ids and matched on id equality, which is why its playlist activation needs a
 * "skipped, not found on media server" counter. We already solved this twice
 * (favoriteKey + objectId healing, queueContentHash); this is the same answer.
 */
export interface PlaylistItem {
  title: string;
  artist: string | null;
  album: string | null;
  artUrl: string | null;
  serverUdn: string | null;
  serverName: string | null;
  /** Fast path only — may be stale, and is re-resolved from content on a miss. */
  objectId: string | null;
  durationSecs?: number | null;
}

/**
 * A track identified by CONTENT alone — the one currency both content-resolve
 * callers speak (a playlist entry whose objectId rotted, a removed queue row
 * that never had one). Defined once here so the two can't drift apart.
 */
export interface ContentRef {
  title: string;
  artist?: string | null;
  album?: string | null;
  /** The item's art URL as the streamer reports it: its host names the server
   *  that is playing it, preferred over index order when the same content sits
   *  on several servers (a copy on the streamer's USB stick, 2026-09-16). */
  artUrl?: string | null;
}

/** A picture read from an audio file's own tags (FLAC PICTURE, ID3 APIC),
 *  resized for display; width/height are the ORIGINAL picture's, so a surface
 *  can tell whether it beats the server's artwork. */
export interface EmbeddedArt {
  dataUrl: string;
  width: number;
  height: number;
}
/** What to read the picture from: a resolved library object, or a track by content. */
export type EmbeddedArtQuery = { serverUdn: string; objectId: string } | ContentRef;

/**
 * Queue undo is a re-resolve, not a rollback, so it reports which happened:
 * 'not-found' = the track couldn't be found on any server (say so — the user
 * is looking at a queue it didn't reappear in), 'failed' = the streamer or the
 * connection refused, 'ok' = it's back (possibly not in its old slot; see
 * queueRestore). An ok carries the queue id the row landed under when the
 * re-announce arrived in time — the renderer's arrival wash keys on it.
 */
export type QueueRestoreResult =
  { status: "ok"; id?: number } | { status: "not-found" } | { status: "failed" };

/** A stored, ordered collection of tracks. Bounded local JSON, no database. */
export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  /** Last time this playlist was activated. Optional: playlists stored before
   *  this field existed simply have no last-played date to show. */
  lastPlayedAt?: number | null;
  /** Titles the last activation couldn't find on any server. Kept so the gap
   *  is visible later, not just in the banner you dismissed at the time. */
  lastMissing?: string[];
  items: PlaylistItem[];
}

/**
 * Live progress of a playlist activation. Activation is inherently SLOW —
 * entries can only be added to the streamer's queue one at a time, and each
 * needs its media server's metadata first, so it is ~2 round-trips per track.
 * The renderer shows this; `missed` names what couldn't be found rather than
 * failing the whole run (partial activation is a normal outcome, not an error).
 */
export interface PlaylistActivation {
  playlistId: string;
  name: string;
  total: number;
  done: number;
  added: number;
  missed: string[];
  cancelled: boolean;
  finished: boolean;
}

/**
 * Bounds that keep "a bounded local file" honest (favorites are unbounded
 * because they're small and deliberate; a playlist collection is neither).
 */
export const MAX_PLAYLISTS = 100;
export const MAX_PLAYLIST_ITEMS = 500;

/**
 * A write past a bound is refused, never trimmed: the store once kept the newest 100 and the first
 * 500 by slicing, so a 101st playlist silently deleted the least recently edited one and tracks
 * past 500 were dropped while the add reported them added. The refusal crosses IPC as this token
 * and its sentence, which the window and an agent both show.
 */
export const PLAYLIST_FULL_TOKEN = "TT_PLAYLIST_FULL";
export const PLAYLISTS_FULL = `You have ${MAX_PLAYLISTS} playlists, the most TastyTunes keeps. Delete one to make room for another.`;
export const playlistTooLong = (tracks: number): string =>
  `A playlist holds up to ${MAX_PLAYLIST_ITEMS} tracks, and this would make ${tracks}.`;
/** The sentence of a refusal at a bound, read from an error that crossed IPC; null for any other. */
export function playlistFullSentence(e: unknown): string | null {
  const message = e instanceof Error ? e.message : "";
  const at = message.indexOf(`${PLAYLIST_FULL_TOKEN}:`);
  return at < 0 ? null : message.slice(at + PLAYLIST_FULL_TOKEN.length + 1);
}

/**
 * A playlist's content hash in the SAME shape queueContentHash produces for a
 * live queue, so the two can be compared directly. That comparison is how a
 * playlist knows it's the thing currently queued — content-based, so it also
 * recognises a queue loaded before the app started, or by another controller,
 * exactly like the playing-preset match.
 */
export function playlistContentHash(items: PlaylistItem[]): string {
  // Delegates to the ONE hash core queueContentHash uses — these two are
  // compared for equality, so a fork here would silently kill the marker.
  return contentRowsHash(items);
}

/**
 * Content identity for a playlist entry — deliberately the same shape as
 * favoriteKey's track form, so an item and a hearted track resolve the same
 * way and the healing path can be shared.
 */
export function playlistItemKey(i: PlaylistItem): string {
  return `track:${nameKey(i.title)}:${nameKey(i.artist)}:${nameKey(i.album)}`;
}

/**
 * A playlist's items without what one add appended: for each appended item, from the last, its
 * last occurrence by content key is taken out. An undo of an add removes what it added and keeps
 * every edit made since (a reorder, a removal, a later add), never writing back the list as it was.
 */
export function withoutAppended(
  items: readonly PlaylistItem[],
  appended: readonly PlaylistItem[],
): PlaylistItem[] {
  const out = [...items];
  for (let i = appended.length - 1; i >= 0; i--) {
    const key = playlistItemKey(appended[i]);
    for (let j = out.length - 1; j >= 0; j--) {
      if (playlistItemKey(out[j]) !== key) continue;
      out.splice(j, 1);
      break;
    }
  }
  return out;
}

/**
 * A playlist's runtime, from the durations it knows — items without one simply
 * don't count, so a partly-unknown playlist shows an honest partial total
 * rather than nothing. One home (the Playlists screen and the tray panel both
 * show it); callers gate on `> 0` for the all-unknown case.
 */
export function playlistTotalSecs(p: Playlist): number {
  return p.items.reduce((n, i) => n + (i.durationSecs ?? 0), 0);
}

/** THE PLAYLISTS IN THE ORDER CHOSEN on the Playlists screen: that screen's, the menu bar panel's and
 *  a second screen's, which had listed the last changed first whatever was chosen (0.20.0). */
export function playlistsInOrder(
  playlists: readonly Playlist[],
  sort: AppSettings["playlistsSort"],
  reversed: boolean,
): Playlist[] {
  const by: Record<AppSettings["playlistsSort"], (a: Playlist, b: Playlist) => number> = {
    updated: (a, b) => b.updatedAt - a.updatedAt,
    created: (a, b) => b.createdAt - a.createdAt,
    // never-played sorts last rather than pretending to be oldest
    played: (a, b) => (b.lastPlayedAt ?? 0) - (a.lastPlayedAt ?? 0),
    name: (a, b) => a.name.localeCompare(b.name),
    length: (a, b) => playlistTotalSecs(b) - playlistTotalSecs(a),
  };
  // an order this version doesn't have (a later one's settings) is the usual one
  const sorted = [...playlists].sort(by[sort] ?? by.updated);
  return reversed ? sorted.reverse() : sorted;
}
