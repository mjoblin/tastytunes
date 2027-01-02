// The local media index: a REBUILDABLE CACHE of each server's music metadata
// so search answers instantly (and, later, so the app can offer its own
// browse views instead of the server's folder hierarchy). Never a database —
// it holds nothing that can't be regenerated in seconds, is invalidated
// wholesale when the server's SystemUpdateID moves (with a TTL backstop for
// servers whose counter lies), and playback still goes through the normal
// verbatim-DIDL queue path with the same stale-id healing as ever.
//
// Capability-tiered per server, like everything else in this app:
//   Tier A (answers Search): paged class crawls — Asset-sized libraries take
//     seconds (~25 requests for 4.5k tracks, measured live).
//   Tier B (Browse-only, e.g. the streamer's USB server): a container walk,
//     built only when the user asks (slow on real hardware; ids also rot on
//     replug, which bumps SystemUpdateID and invalidates anyway).
//   Tier C (pathological): no index; the Library stays fully live.
import { readFileSync } from "node:fs";
import { albumCopyOf, albumsWithOwnTracks, usbServer } from "@shared/model";
import { join } from "node:path";
import { app } from "electron";
import { getSettings } from "../data/persist";
import { getPlaylists } from "../data/playlists";
import { getFavorites } from "../data/favorites";
import { saveFile } from "../data/jsonStore";
import type {
  MediaIndexPools,
  MediaIndexStatus,
  MediaNode,
  MediaSearchAllGroup,
  MediaServerInfo,
  MediaServerProfile,
  ProfileNote,
} from "@shared/model";
import {
  albumsFromTheirTracks,
  albumsFromTracks,
  audioItemsOnly,
  dedupeAlbums,
  discsFromFileNames,
  plainNumbers,
  emptyProfile,
  preferCopy,
  richer,
  settleClasses,
  stripParentArtist,
  yearFromTracks,
  type Seen,
} from "./reconcile";
import {
  browseChildrenOf,
  browseMetadataNode,
  deviceCooling,
  MOUNTED,
  probeObject,
  getSystemUpdateID,
  refreshServers,
  search as liveSearch,
  searchPage,
} from "./upnpBrowser";
import { learnArtMove, moveArt } from "./artMove";
import { genresTogether } from "@shared/genres";
import { arrivalKey, recentRanks } from "@shared/recentlyAdded";
import { arrivalsOf, noteArrivals } from "../data/albumArrivals";
import { readRecentList, type RecentListRead } from "./recentList";
import { foldFields, matchesWords, nameKey, queryWords } from "@shared/keys";

interface StoredIndex {
  udn: string;
  serverName: string;
  strategy: "search" | "browse";
  updateId: number | null;
  builtAt: number;
  profile?: MediaServerProfile;
  albums: MediaNode[];
  artists: MediaNode[];
  tracks: MediaNode[];
  /** The counter the streamer's USB server reported when this index was last moved onto
   *  its current mount without a walk (heal): the index answers for that counter, while
   *  updateId stays the one its walk saw, so the Library's card still offers a re-index for
   *  files added since. */
  healedFor?: number;
  /** The server's own Recently added list as last read (0.13.0 round 9; main/media/recentList),
   *  and when: a choice in Settings or the Library reads it again without a walk. */
  recent?: RecentListRead;
  recentAt?: number;
}

/** Whether an index's picture addresses name the same picture build after build, so an album's
 *  arrival key may carry its picture (shared/recentlyAdded arrivalKey): a search-built index's
 *  server keeps them; a walked one may not (the streamer's USB drive re-mints them every wake). */
const stableArt = (idx: Pick<StoredIndex, "strategy">): boolean => idx.strategy === "search";

// v11: profile notes are structured facts (ProfileNote), worded at display
//      time — the v10 indexes stored prose (2026-08-19).
// v10: the survey round (2026-08-17): parser split into didl.ts (node rules:
//      dates, container-artist, title decoration, bitrate by size÷duration,
//      " / " and upnp:composer) + reconcile.ts (pool rules: class settling by
//      derivation, audio items only, dedupe copies, albums from tracks,
//      richer copy) + browse/tracks fallbacks + MediaServerProfile.
// v9: minidlna round (2026-08-16): role-less artist/creator split read as
//     albumArtist/performers; bare search classes settled structurally (the
//     "- All Albums -" virtual container no longer an album); album year
//     from its tracks when the container has none.
// v8: composers (upnp:artist role="Composer", split) — 2026-08-16.
// v7: format parse revised (m4a ALAC-vs-AAC by file bitrate, lossy kbps from
//     size ÷ duration) — the SAME parser change without a bump left the lens
//     (index) and the album leaf (live) disagreeing on one album (2026-08-16).
// v6: format (codec/bits/rate/kbps/size from the primary <res>) — 2026-08-16.
// v5: discNumber/discCount (upnp:originalDiscNumber/Count) — multi-disc
// order and within-disc positions (2026-08-15, same day as v4).
// v4: albumArtist (upnp:artist role="AlbumArtist") and the split performer
// list `artists` — featured tracks belong to their album again (2026-08-15).
// v3: genre values split on ';' ("Pop; Rock" = two genres — live-observed
// Asset tagging). v2 added upnp:genre. A bump discards stored indexes
// wholesale; rebuildHints below keeps that from costing Browse-only
// servers their Build click.
const VERSION = 15; // v12: nodes from a browse walk carry their folder titlePath
// v13: the DIDL parser keeps text as the server sent it ("007" stays "007"), and LPCM
// (audio/L16;rate=…) reads as PCM with its depth
// v14: an album folder with no artist takes its artist, year and title from the tracks in it
// (albumsFromTheirTracks: the Evo's USB drive, 2026-10-11)
// v15: a server that sends no disc numbers has them read from its file names, all or nothing
// per album (discsFromFileNames: MinimServer box sets, 0.12.0-rc.3)
const PAGE = 500;
const MAX_TRACKS = 50_000;
const MAX_CONTAINERS = 10_000;
const TTL_MS = 7 * 24 * 3600 * 1000; // recrawl backstop for servers whose counter never moves

const indexes = new Map<string, StoredIndex>();
// Strategies salvaged from a stale-VERSION index file: the data is discarded,
// but remembering HOW each server was crawled lets ensureFresh rebuild
// Browse-only (manual-first-build) servers automatically after a schema bump
// instead of demanding a fresh Build click.
const rebuildHints = new Map<string, "search" | "browse">();
// Every server the streamer has listed this session — so Settings can show
// un-indexed ones too (a USB stick deserves its Build button).
const known = new Map<string, MediaServerInfo>();
/** A server as the streamer last listed it this session, or null. */
export const serverKnown = (udn: string): MediaServerInfo | null => known.get(udn) ?? null;
/** The servers in the streamer's last whole list (ensureFresh): an index whose server isn't is
 *  gone, and can be removed (null until the first list, so nothing reads as gone at launch). */
let listed: Set<string> | null = null;
/** The servers missing from that list: one with an index kept, or one listed earlier this session. */
export const unlistedServers = (): string[] => {
  const last = listed;
  if (!last) return [];
  return [...new Set([...indexes.keys(), ...known.keys()])].filter((udn) => !last.has(udn));
};
/** The name of a library whose server is off the network, its index kept (its status's `gone`), or
 *  null: what a play of its albums is told, rather than asked of a server that isn't there. */
export const awayLibrary = (udn: string): string | null =>
  status().find((x) => x.udn === udn && x.gone)?.serverName ?? null;
const building = new Set<string>();
/** The build under way per server, so a second asker waits for the same walk. */
const inflight = new Map<string, Promise<void>>();
/** The index a rebuild replaced, per server, until the next: an id the renderer still holds
 *  from just before it can be traced to its node and so to the node's current id (currentIdFor). */
const retired = new Map<string, StoredIndex>();
// The last build that produced NOTHING, per server, with a one-line reason —
// so the Library's doors and Settings can say "couldn't index · Retry" instead
// of quietly reverting to "not indexed" (2026-08-17). Cleared by any build.
const failed = new Map<string, string>();
/** udn → the counter the server now reports, for an index the app will not walk on
 *  its own: the streamer's USB server (2026-09-16), whose counter moves on every
 *  replug and whose application restarted under the app's traffic three times in
 *  a day. The Library's card offers the re-index; a content answer the user asks
 *  for still heals a rotted id through revalidate, paced. */
const staleIds = new Map<string, number>();
let announce: (statuses: MediaIndexStatus[]) => void = () => {};
let loaded = false;
/** udn → the heal running for it now, ahead of time or for an act: one at a time per
 *  server, and an act that arrives meanwhile waits for it (healOnce). */
const healing = new Map<string, Promise<boolean>>();
/** udn → how many acts have waited past WAIT_SHOWN_MS on its revalidation (the status's
 *  `waiting`). */
const waiters = new Map<string, number>();
/** How long an act waits on a USB revalidation before the status says so: a heal on a drive
 *  whose folders are warm is over in a tenth of a second and must not flash a toast. */
const WAIT_SHOWN_MS = 1000;

const file = (): string => join(app.getPath("userData"), "cache", "media-index.json");

function load(): void {
  if (loaded) return;
  loaded = true;
  try {
    const raw = JSON.parse(readFileSync(file(), "utf8")) as {
      version?: number;
      servers?: StoredIndex[];
    };
    if (raw.version === VERSION && Array.isArray(raw.servers)) {
      // an index held from before arrivals were noted is the server's baseline (no-op after)
      for (const idx of raw.servers) noteArrivals(idx.udn, idx.albums, stableArt(idx));
      for (const idx of raw.servers) indexes.set(idx.udn, idx);
    } else if (Array.isArray(raw.servers)) {
      for (const idx of raw.servers) {
        if (idx?.udn && (idx.strategy === "search" || idx.strategy === "browse")) {
          rebuildHints.set(idx.udn, idx.strategy);
        }
      }
    }
  } catch {
    // no index yet — built on first listing
  }
}

function save(): void {
  try {
    // atomic like the user-data stores — a torn index only costs a rebuild,
    // but a rebuild of a big Asset library is minutes, not milliseconds
    const json = JSON.stringify({ version: VERSION, servers: [...indexes.values()] });
    saveFile(file(), json, () => undefined);
  } catch {
    // disk trouble only costs a rebuild next launch, and so does a library too big to write
  }
}

export function init(onChange: (statuses: MediaIndexStatus[]) => void): void {
  announce = onChange;
  load();
  announce(status());
}

export function status(): MediaIndexStatus[] {
  load();
  const out: MediaIndexStatus[] = [];
  for (const idx of indexes.values()) {
    const k = known.get(idx.udn);
    out.push({
      udn: idx.udn,
      serverName: idx.serverName,
      state: building.has(idx.udn) ? "building" : "ready",
      ...(listed && !listed.has(idx.udn) && !building.has(idx.udn) ? { gone: true } : {}),
      ...(k ? { searchable: k.searchable } : {}),
      ...(buildingWhy.get(idx.udn) === "refresh" ? { quiet: true } : {}),
      ...(staleIds.has(idx.udn) && !building.has(idx.udn) ? { stale: true } : {}),
      ...(waiters.has(idx.udn) ? { waiting: true } : {}),
      // the last rebuild didn't finish: the index is the one from before, and the card says so
      ...(failed.has(idx.udn) && !building.has(idx.udn) ? { failure: failed.get(idx.udn) } : {}),
      strategy: idx.strategy,
      tracks: idx.tracks.length,
      albums: idx.albums.length,
      artists: idx.artists.length,
      builtAt: idx.builtAt,
      updateId: idx.updateId,
      ...(idx.profile ? { profile: idx.profile } : {}),
      recentList: idx.recent?.list
        ? { title: idx.recent.list.title, chosen: idx.recent.chosen }
        : null,
      ...(idx.recent?.off ? { recentOff: true } : {}),
      recentAt: idx.recentAt ?? null,
    });
  }
  for (const server of known.values()) {
    if (indexes.has(server.udn) || building.has(server.udn)) continue;
    const why = failed.get(server.udn);
    out.push({
      udn: server.udn,
      serverName: server.name,
      state: why ? "failed" : "none",
      ...(why ? { failure: why } : {}),
      searchable: server.searchable,
      strategy: null,
      tracks: 0,
      albums: 0,
      artists: 0,
      builtAt: null,
      updateId: null,
    });
  }
  for (const udn of building) {
    if (!indexes.has(udn)) {
      const k = known.get(udn);
      out.push({
        udn,
        serverName: buildingNames.get(udn) ?? udn,
        state: "building",
        ...(k ? { searchable: k.searchable } : {}),
        strategy: null,
        tracks: 0,
        albums: 0,
        artists: 0,
        builtAt: null,
        updateId: null,
      });
    }
  }
  return out;
}
const buildingNames = new Map<string, string>();
/** Why a build runs: a server's FIRST index, one the user ASKED for (the rebuild button, the
 *  Browse-only first build), or a REFRESH the app started on its own to keep an index it
 *  already had honest — the counter moved, the TTL passed, the schema changed, a stale id
 *  was revalidated. A refresh is marked quiet on its status, so the indexing toast leaves
 *  it alone. */
type BuildWhy = "first" | "asked" | "refresh";
const buildingWhy = new Map<string, BuildWhy>();

// ---------------------------------------------------------------- the crawl
//
// Strategy is chosen from what the server just did, never from its brand, and
// each choice is written into the server's MediaServerProfile (the Info
// modal's Source section and MCP list_media_servers read it):
//   search  → paged class searches; results settled by SHAPE (reconcile.ts:
//             leaf / generalized / unhonoured); a faulting page retries at a
//             smaller size before the crawl gives up on that class
//   ↓ no albums from Search but tracks came back (Emby: class ignored)
//   browse  → walk the container tree for albums/artists (dedupe by id,
//             keep the richer copy)
//   ↓ still no album containers anywhere (UMS: folders only)
//   tracks  → synthesise albums from the tracks (id = their container)
// The pool rules run last, in order: dedupe copies (Gerbera), fill years from
// tracks (minidlna), and every step that changed something leaves a note.
// Profile notes are FACTS (shared/model ProfileNote); the words are made at
// display time by describeProfileNote() — so wording can change without a
// re-index, and a healthy server carries no notes at all.
const ALBUM_BASE = "object.container.album";
const ALBUM_LEAF = "object.container.album.musicAlbum";
const ARTIST_BASE = "object.container.person";
const ARTIST_LEAF = "object.container.person.musicArtist";
const TRACK_BASE = "object.item.audioItem";

interface Crawled {
  albums: MediaNode[];
  artists: MediaNode[];
  tracks: MediaNode[];
  profile: MediaServerProfile;
  parentsOf?: Map<string, Set<string>>;
  /** A class's pages stopped answering partway (a server restart, the network, the computer
   *  asleep): what was read is not the library (buildNow keeps the index there was). */
  interrupted?: boolean;
}

async function collectClass(
  host: string,
  server: MediaServerInfo,
  cls: string,
  what: "albums" | "artists" | "tracks",
  cap: number,
  note: (s: ProfileNote) => void,
): Promise<{ nodes: MediaNode[]; interrupted: boolean } | null> {
  const seen = new Map<string, MediaNode>();
  let start = 0;
  let pageSize = PAGE;
  for (;;) {
    const page = await searchPage(
      host,
      server.udn,
      `upnp:class derivedfrom "${cls}"`,
      start,
      pageSize,
    );
    if (!page) {
      // a page that faults (Jellyfin mid-scan: SOAP 500 on a 500-item page)
      // is retried once at a fifth of the size before this class is given up
      if (pageSize === PAGE) {
        pageSize = Math.max(50, Math.floor(PAGE / 5));
        note({ kind: "search-paged-smaller" });
        continue;
      }
      // a class refused from its first page is the server's answer; one that stops partway is not
      return start === 0 ? null : { nodes: [...seen.values()], interrupted: true };
    }
    for (const n of page.items) seen.set(n.id, n);
    start += page.items.length;
    // a server that can't count says 0: then only a short page ends the class (the live search's
    // rule, upnpBrowser searchScope); it used to end after the first page
    const known = page.total > 0 ? page.total : null;
    const done = known != null ? start >= known : page.items.length < pageSize;
    if (page.items.length === 0 || done || seen.size >= cap) {
      // a library past the bound is said, with the server's own total: the Libraries card and
      // the server's notes (Info, an agent) name what the index leaves out
      if (seen.size >= cap) {
        console.log(`[mediaIndex] ${server.name}: ${cls} capped at ${cap}`);
        if (page.total > seen.size)
          note({ kind: "index-capped", what, kept: seen.size, total: page.total });
      }
      return { nodes: [...seen.values()], interrupted: false };
    }
  }
}

async function crawlSearch(host: string, server: MediaServerInfo): Promise<Crawled | null> {
  const profile = emptyProfile("search");
  const note = (s: ProfileNote): void => {
    if (!profile.notes.some((x) => JSON.stringify(x) === JSON.stringify(s))) profile.notes.push(s);
  };
  const rawAlbums = await collectClass(host, server, ALBUM_BASE, "albums", MAX_CONTAINERS, note);
  const rawArtists = await collectClass(host, server, ARTIST_BASE, "artists", MAX_CONTAINERS, note);
  const rawTracks = await collectClass(host, server, TRACK_BASE, "tracks", MAX_TRACKS, note);
  if (rawTracks == null && rawAlbums == null) return null; // server refused the crawl entirely
  // a class refused from its first page is the server's answer, unless the index there is read it
  // by that same Search: then the server stopped answering between two classes, and an index with
  // its tracks or its artists gone would stand until the library next changed
  const had = indexes.get(server.udn);
  if (had?.strategy === "search") {
    const from = had.profile?.albumsFrom ?? "search";
    const lost =
      (rawTracks == null && had.tracks.length > 0) ||
      (rawAlbums == null && had.albums.length > 0 && from === "search") ||
      (rawArtists == null && had.artists.length > 0 && from !== "browse");
    if (lost) throw new CrawlInterrupted();
  }
  const interrupted = [rawAlbums, rawArtists, rawTracks].some((r) => r?.interrupted === true);
  if (interrupted) note({ kind: "crawl-interrupted" });
  const albumsSettled = settleClasses(rawAlbums?.nodes ?? [], ALBUM_BASE, ALBUM_LEAF);
  const artistsSettled = settleClasses(rawArtists?.nodes ?? [], ARTIST_BASE, ARTIST_LEAF);
  const tracksSettled = audioItemsOnly(rawTracks?.nodes ?? []);
  profile.classSearch =
    albumsSettled.mode === "empty"
      ? artistsSettled.mode === "empty"
        ? "leaf"
        : artistsSettled.mode
      : albumsSettled.mode;
  // (a generalizing server — Asset — needs no note: promotion is how it is
  // meant to be read; 'unhonoured' is explained by the note the fallback
  // writes when it recovers the albums another way)
  if (albumsSettled.mode === "leaf" && albumsSettled.dropped > 0)
    note({ kind: "navigation-entries-left-out", what: "albums", count: albumsSettled.dropped });
  if (artistsSettled.mode === "leaf" && artistsSettled.dropped > 0)
    note({ kind: "navigation-entries-left-out", what: "artists", count: artistsSettled.dropped });
  if (tracksSettled.dropped > 0)
    note({ kind: "navigation-entries-left-out", what: "tracks", count: tracksSettled.dropped });
  return {
    albums: albumsSettled.kept,
    artists: artistsSettled.kept,
    tracks: tracksSettled.kept,
    profile,
    ...(interrupted ? { interrupted } : {}),
  };
}

async function crawlBrowse(
  host: string,
  server: MediaServerInfo,
  into?: Crawled,
): Promise<Crawled | null> {
  const profile = into?.profile ?? emptyProfile("browse");
  const albums = new Map<string, Seen>();
  const artists = new Map<string, MediaNode>();
  const tracks = new Map<string, MediaNode>(into ? into.tracks.map((t) => [t.id, t]) : []);
  const visited = new Set<string>();
  // container id → what it is (the parent-as-artist and canonical-title rules)
  // and its folder titles from the root, the container's own last (the
  // titlePath its albums and tracks carry, v12)
  const parents = new Map<string, { title: string; isArtist: boolean; path: string[] }>();
  const parentsOf = new Map<string, Set<string>>(); // album id → every container it was listed under (dedupe's sibling evidence)
  const queue: string[] = ["0"];
  const put = (m: Map<string, MediaNode>, n: MediaNode): void => {
    const prev = m.get(n.id);
    m.set(n.id, prev ? richer(prev, n) : n);
  };
  while (queue.length > 0 && visited.size < MAX_CONTAINERS && tracks.size < MAX_TRACKS) {
    const id = queue.shift() as string;
    if (visited.has(id)) continue;
    visited.add(id);
    // a walk rides behind the Library's own requests on the device's lane
    const children = await browseChildrenOf(host, server.udn, id, { background: true });
    if (children === "missing") continue;
    if (children === "unreachable") {
      // the server stopped answering mid-walk: a partial tree must not replace
      // the index it has (the albums it did not reach would read as gone)
      console.log(
        `[mediaIndex] ${server.name}: the server stopped answering; the walk is abandoned`,
      );
      return null;
    }
    const parent = parents.get(id) ?? null;
    const path = parent?.path ?? [];
    for (const raw of children) {
      // an album under its ARTIST container is credited to that artist by
      // right; under any other container, a matching credit is the listing's
      const n = stripParentArtist(raw, parent && !parent.isArtist ? parent.title : null);
      if (!n.isContainer) {
        if (n.upnpClass.includes("audioItem") && !into) put(tracks, { ...n, titlePath: path });
        continue;
      }
      const own = [...path, n.title];
      parents.set(n.id, { title: n.title, isArtist: n.upnpClass.includes("person"), path: own });
      if (n.upnpClass.includes("musicAlbum")) {
        albums.set(
          n.id,
          preferCopy(albums.get(n.id), {
            node: { ...n, titlePath: own },
            underArtist: parent?.isArtist === true,
          }),
        );
        parentsOf.set(n.id, (parentsOf.get(n.id) ?? new Set()).add(id));
      } else if (n.upnpClass.includes("person")) put(artists, n);
      // walk every container: album tracks live inside albums too
      queue.push(n.id);
    }
  }
  if (visited.size >= MAX_CONTAINERS || tracks.size >= MAX_TRACKS) {
    console.log(`[mediaIndex] ${server.name}: browse-crawl capped (${visited.size} containers)`);
    profile.notes.push({ kind: "browse-capped", count: visited.size });
  }
  if (tracks.size === 0 && albums.size === 0) return null;
  return {
    albums: [...albums.values()].map((s) => s.node),
    artists: [
      ...(into && into.artists.length > 0
        ? new Map(into.artists.map((a) => [a.id, a]))
        : artists
      ).values(),
    ],
    tracks: [...tracks.values()],
    profile,
    parentsOf,
  };
}

/** The pool rules, in order, over whatever the crawl produced. */
function reconcilePools(c: Crawled, serverName: string): Crawled {
  const note = (s: ProfileNote): void => {
    c.profile.notes.push(s);
  };
  let albums = c.albums;
  if (albums.length === 0 && c.tracks.length > 0) {
    albums = albumsFromTracks(c.tracks);
    c.profile.albumsFrom = "tracks";
    note({ kind: "albums-assembled-from-tracks", count: c.tracks.length });
    console.log(`[mediaIndex] ${serverName}: ${albums.length} albums synthesised from tracks`);
  }
  // before the dedupe, which keeps same-titled albums apart by their artists
  const ft = albumsFromTheirTracks(albums, c.tracks);
  albums = ft.albums;
  if (ft.filled > 0) note({ kind: "albums-from-their-tracks", count: ft.filled });
  const dd = dedupeAlbums(albums, c.tracks, c.parentsOf);
  if (dd.collapsed > 0) note({ kind: "duplicate-albums-merged", count: dd.collapsed });
  const yf = yearFromTracks(dd.albums, c.tracks);
  if (yf.filled > 0) note({ kind: "years-from-tracks", count: yf.filled });
  const fd = discsFromFileNames(c.tracks);
  if (fd.albums > 0) note({ kind: "discs-from-file-names", count: fd.albums });
  return { ...c, albums: yf.albums, tracks: plainNumbers(fd.tracks) };
}

/** A crawl that stopped partway while there is an index already: the index there was stands. */
class CrawlInterrupted extends Error {
  constructor() {
    super("the server stopped answering partway through, so the index it had stays");
  }
}

async function crawl(
  host: string,
  server: MediaServerInfo,
  strategy: "search" | "browse",
): Promise<StoredIndex | null> {
  // the counter as it stood BEFORE the read: an album added while the library is being read may be
  // missed, and a counter taken after it already counted that album, so nothing looked again until
  // the index was a week old. Taken first, the next look finds it moved and reads again.
  const updateId = await getSystemUpdateID(host, server.udn);
  let c: Crawled | null =
    strategy === "search" ? await crawlSearch(host, server) : await crawlBrowse(host, server);
  if (!c && strategy === "search") {
    // Search refused outright — a searchable server that faults on every
    // page (Jellyfin mid-scan) is a browse-only server for today
    const b = await crawlBrowse(host, server);
    if (b) {
      b.profile.notes.push({ kind: "search-failed-browsed-instead" });
      c = b;
    }
  }
  if (!c) return null;
  if (c.profile.strategy === "search" && c.albums.length === 0 && c.tracks.length > 0) {
    // Emby: the class search returned no albums, its Browse tree has them
    const b = await crawlBrowse(host, server, c);
    if (b && b.albums.length > 0) {
      c = {
        ...c,
        albums: b.albums,
        artists: c.artists.length > 0 ? c.artists : b.artists,
        parentsOf: b.parentsOf,
      };
      c.profile.albumsFrom = "browse";
      c.profile.notes.push({ kind: "albums-found-by-browsing", count: b.albums.length });
    }
  }
  const r = reconcilePools(c, server.name);
  // a crawl that stopped partway never replaces an index holding more (buildNow); a first one
  // stands, and so does one that read as many of each kind, its note saying it may be incomplete
  // (a server that stops at the same place every time still refreshes what comes before it)
  const had = indexes.get(server.udn);
  const less = (now: readonly unknown[], before: readonly unknown[]): boolean =>
    now.length < before.length;
  if (
    c.interrupted &&
    had &&
    (less(r.tracks, had.tracks) || less(r.albums, had.albums) || less(r.artists, had.artists))
  )
    throw new CrawlInterrupted();
  const recent = await readRecentList(host, server);
  return {
    udn: server.udn,
    serverName: server.name,
    strategy: r.profile.strategy,
    // one the server didn't answer at first is asked once more: no counter at all is no look back
    updateId: updateId ?? (await getSystemUpdateID(host, server.udn)),
    builtAt: Date.now(),
    albums: r.albums,
    artists: r.artists,
    tracks: r.tracks,
    profile: r.profile,
    recent,
    recentAt: Date.now(),
  };
}

/** How an index is refreshed: by Search wherever the server offers it, so one that refused it once
 *  and was walked that day (Jellyfin mid-scan) is searched again at the next refresh. */
const refreshBy = (server: MediaServerInfo, held: StoredIndex): "search" | "browse" =>
  server.searchable ? "search" : held.strategy;

async function build(
  host: string,
  server: MediaServerInfo,
  strategy: "search" | "browse",
  why: BuildWhy,
): Promise<void> {
  const running = inflight.get(server.udn);
  if (running) return running;
  const run = buildNow(host, server, strategy, why).finally(() => inflight.delete(server.udn));
  inflight.set(server.udn, run);
  return run;
}

async function buildNow(
  host: string,
  server: MediaServerInfo,
  strategy: "search" | "browse",
  why: BuildWhy,
): Promise<void> {
  building.add(server.udn);
  buildingNames.set(server.udn, server.name);
  buildingWhy.set(server.udn, why);
  announce(status());
  try {
    const built = await crawl(host, server, strategy);
    if (built) {
      // before the index is in place, so the pools never show it without its arrivals
      noteArrivals(server.udn, built.albums, stableArt(built));
      const before = indexes.get(server.udn);
      if (before) retired.set(server.udn, before);
      indexes.set(server.udn, built);
      rebuildHints.delete(server.udn);
      failed.delete(server.udn);
      staleIds.delete(server.udn);
      save();
    } else {
      failed.set(
        server.udn,
        strategy === "search"
          ? "the server didn't respond to search or browsing"
          : "the server returned an empty library",
      );
      console.log(
        `[mediaIndex] ${server.name}: build produced no index (${failed.get(server.udn)})`,
      );
    }
  } catch (e) {
    failed.set(server.udn, e instanceof Error ? e.message : String(e));
    console.log(`[mediaIndex] ${server.name}: build failed — ${failed.get(server.udn)}`);
  } finally {
    building.delete(server.udn);
    buildingWhy.delete(server.udn);
    announce(status());
  }
}

/**
 * A Browse-built index answers with the ids the server minted at crawl time,
 * and the streamer's own USB server re-mints them across standby and a
 * replug (the Evo, 2026-09-14: 26:0_0_0_0 became 28:0_0_0_0 overnight, its
 * SystemUpdateID 54 → 58). The Library re-walks its crumb titles on a miss;
 * the content resolvers trusted the index outright, so a stored playlist
 * entry healed to a stale id and was counted as not found, and Open in
 * Library landed on a container that no longer answered. Before an answer
 * from such an index is trusted: rebuild when
 * the counter moved, or when the id in hand no longer answers (a counter
 * that lies), and WAIT for the walk. True when rebuilt, so the caller asks
 * again; false when the index stood.
 *
 * A search-built index too, since 0.13.0-rc.6: its ids were taken to stand, and Asset re-minted
 * every id of a library with its counter unmoved (an indexed album answered as a blank,
 * upnpBrowser's namesNoObject), so the id in hand is asked of
 * every index, and a rebuild reads the server the way refreshBy says.
 */
export async function revalidate(
  host: string,
  udn: string,
  probeId: string | null,
): Promise<boolean> {
  load();
  // a heal already running for this server (ahead of time, after a wake): the act waits for
  // it, under the waiting flag like any other; a heal that moved the index answers "ask
  // again" (the caller's id is from before it), one that declined leaves the act to judge
  const running = healing.get(udn);
  if (running) {
    const done = waitOn(udn);
    let moved = false;
    try {
      moved = await running;
    } finally {
      done();
    }
    // the ids moved under the caller, who still holds an old one: it asks again
    if (moved) return true;
  }
  const existing = indexes.get(udn);
  if (!existing) return false;
  const server =
    known.get(udn) ?? (await refreshServers(host).catch(() => [])).find((s) => s.udn === udn);
  if (!server) return false;
  known.set(udn, server);
  const id = await getSystemUpdateID(host, udn);
  let stale =
    id != null &&
    existing.updateId != null &&
    id !== existing.updateId &&
    id !== existing.healedFor;
  // the id in hand is stale only when the server REFUSES it; a server that is
  // not answering (a null counter, an unreachable probe) says nothing about
  // the id, and a walk into its silence was what took the Evo down (2026-09-16)
  if (!stale && probeId) stale = (await probeObject(host, udn, probeId)) === "missing";
  if (!stale) return false;
  // the act that asked waits from here; past a second the status says so
  const done = usbServer(server) ? waitOn(udn) : null;
  try {
    // the streamer's USB server re-mints its ids by the mount alone: move the index onto the
    // new mount and confirm it by content before paying for a walk of the whole drive
    if (usbServer(server) && (await healOnce(host, server, existing, id, probeId))) return true;
    console.log(
      `[mediaIndex] ${server.name}: ${id != null && existing.updateId != null && id !== existing.updateId ? `ids rotated (counter ${existing.updateId} → ${id})` : `the id in hand no longer answers (counter ${id ?? "unread"})`}, rebuilding`,
    );
    await build(host, server, refreshBy(server, existing), "refresh");
    return indexes.get(udn)?.builtAt !== existing.builtAt;
  } finally {
    done?.();
  }
}

/**
 * THE SAME ALBUM UNDER ITS CURRENT ID (0.13.0-rc.6). A play or a preset save of an
 * id its server answered as gone (upnpBrowser's ObjectGoneError) asks here: the server's index is
 * rebuilt, unless a rebuild since already replaced the index the id came from, and the same node
 * is found in it (sameNode). Its current id, or null: no index or no such node to start from, a
 * rebuild that came to nothing, or no single match. The streamer's USB drive heals its own way
 * (revalidate, the Library's crumb walk) and is left to it.
 */
export async function currentIdFor(
  host: string,
  udn: string,
  staleId: string,
): Promise<string | null> {
  load();
  const server = known.get(udn);
  const held = indexes.get(udn);
  if (!server || !held || usbServer(server)) return null;
  const find = (idx: StoredIndex | undefined): MediaNode | undefined =>
    idx?.albums.find((n) => n.id === staleId) ?? idx?.tracks.find((n) => n.id === staleId);
  let was = find(held);
  if (was) {
    await build(host, server, refreshBy(server, held), "refresh");
    if (indexes.get(udn)?.builtAt === held.builtAt) return null;
  } else {
    was = find(retired.get(udn));
    if (!was) return null;
  }
  const now = indexes.get(udn);
  const hit = now ? sameNode(now, was) : null;
  console.log(
    `[mediaIndex] ${server.name}: ${was.title} answered as gone; ${hit ? `the same ${was.isContainer ? "album" : "track"} is now ${hit.id}` : "no single match after the rebuild"}`,
  );
  return hit?.id ?? null;
}

/** The node in a rebuilt index that is `was`: an album by its picture (the id is what Asset
 *  re-mints, the picture's id what it keeps), then by its title and artist; a track by its
 *  title, album and number, and its picture when it had one. Only a single match (unit-tested). */
export function sameNode(
  idx: Pick<StoredIndex, "albums" | "tracks">,
  was: MediaNode,
): MediaNode | null {
  const one = (list: MediaNode[]): MediaNode | null => (list.length === 1 ? list[0] : null);
  if (was.isContainer) {
    const byArt = was.artUrl ? one(idx.albums.filter((a) => a.artUrl === was.artUrl)) : null;
    return (
      byArt ??
      one(
        idx.albums.filter(
          (a) =>
            nameKey(a.title) === nameKey(was.title) && nameKey(a.artist) === nameKey(was.artist),
        ),
      )
    );
  }
  return one(
    idx.tracks.filter(
      (t) =>
        nameKey(t.title) === nameKey(was.title) &&
        nameKey(t.album) === nameKey(was.album) &&
        t.trackNumber === was.trackNumber &&
        (was.artUrl == null || t.artUrl === was.artUrl),
    ),
  );
}

/** What else a heal checks, and when it stops: the user's likely next plays (likelyFor), and
 *  for the heal ahead, the streamer going back to sleep. */
interface HealOpts {
  likely?: string[];
  stopped?: () => boolean;
}

/** The heal for a server, one at a time: a second asker shares the one running. */
function healOnce(
  host: string,
  server: MediaServerInfo,
  existing: StoredIndex,
  counter: number | null,
  held: string | null,
  opts: HealOpts = {},
): Promise<boolean> {
  const running = healing.get(server.udn);
  if (running) return running;
  const run = heal(host, server, existing, counter, held, opts).finally(() =>
    healing.delete(server.udn),
  );
  healing.set(server.udn, run);
  return run;
}

/** How long after a wake the heal ahead of time first looks; it looks again at four and at
 *  twelve times that, a drive still mounting at the first having nothing to heal by (an
 *  Evo, 2026-10-06: begun 8 s after the wake, the heal ended about 25 s after it, and
 *  a play at 10 s waited for it). The harness shortens it. */
const HEAL_AHEAD_MS = Number(process.env["TASTYTUNES_HEAL_AHEAD_MS"] ?? 3000);
let aheadTimers: NodeJS.Timeout[] = [];
/** Moves on every cancel: a heal ahead begun before it stops at its next check. */
let aheadGen = 0;

/**
 * The USB ids the user is likely to play next on a server: the first of each playlist's items
 * there (the track a playlist starts on; the rest append while it plays), the most recently
 * played playlist first, then favorites, newest first; at most HEAL_LIKELY of them, so a big
 * collection never turns a heal into a walk.
 */
function likelyFor(udn: string): string[] {
  const out: string[] = [];
  const recent = (p: { lastPlayedAt?: number | null; updatedAt: number }): number =>
    p.lastPlayedAt ?? p.updatedAt;
  for (const p of [...getPlaylists()].sort((a, b) => recent(b) - recent(a))) {
    const first = p.items.find((i) => i.serverUdn === udn && i.objectId);
    if (first?.objectId) out.push(first.objectId);
  }
  for (const f of [...getFavorites()].sort((a, b) => b.addedAt - a.addedAt))
    if (f.kind !== "station" && f.serverUdn === udn && f.objectId) out.push(f.objectId);
  return [...new Set(out)].slice(0, HEAL_LIKELY);
}

/**
 * THE HEAL AHEAD OF TIME (0.10.0). The streamer's USB ids move
 * across every standby, and the first act that needs one used to wait for the heal while a
 * cold drive's folders were listed (about 20 s on a USB stick). A few seconds after the
 * streamer wakes, or after the app connects to one already awake, the heal runs on its own,
 * one request at a time in the device's lane like any other, so the act finds the index
 * already moved. Never a walk: a heal that declines leaves the index as it was and the act
 * heals or walks as before. Nothing while the device's server is cooling or its counter has
 * not moved (one counter read), nothing for a server with no index, and nothing when the
 * user asked for indexing by the buttons only. A replug while awake sends the app no signal,
 * so it still heals when an act asks.
 */
export async function healAhead(host: string): Promise<void> {
  load();
  const gen = aheadGen;
  const stopped = (): boolean => gen !== aheadGen;
  if (getSettings().mediaIndexAuto === false || deviceCooling()) return;
  const servers = await refreshServers(host).catch(() => [] as MediaServerInfo[]);
  for (const server of servers) {
    const existing = indexes.get(server.udn);
    if (!usbServer(server) || !existing || existing.strategy !== "browse") continue;
    if (healing.has(server.udn)) continue;
    known.set(server.udn, server);
    const id = await getSystemUpdateID(host, server.udn);
    if (id == null || existing.updateId == null) continue;
    if (id === existing.updateId || id === existing.healedFor) continue;
    console.log(
      `[mediaIndex] ${server.name}: the counter moved (${existing.updateId} → ${id}); healing ahead of time`,
    );
    await healOnce(host, server, existing, id, null, { likely: likelyFor(server.udn), stopped });
  }
}

/**
 * WHETHER THE DRIVE'S INDEX HAS THIS THING UNDER ITS CURRENT ID (0.20.0), the index moved onto the
 * current ids first when they have changed. Where revalidate walks the drive when that can't be
 * done, this answers no: it is for something looked up in the index, which can be passed over. One
 * counter and one object asked for when nothing moved.
 */
export async function standsOnDrive(
  host: string,
  server: MediaServerInfo,
  id: string,
): Promise<boolean> {
  load();
  const done = waitOn(server.udn);
  try {
    const counter = await getSystemUpdateID(host, server.udn);
    const existing = indexes.get(server.udn);
    if (counter == null || !existing || building.has(server.udn)) return false;
    const moved =
      existing.updateId != null && counter !== existing.updateId && counter !== existing.healedFor;
    if (!moved) {
      const there = await probeObject(host, server.udn, id);
      if (there !== "missing") return there === "present";
    }
    return await healOnce(host, server, existing, counter, id);
  } finally {
    done();
  }
}

/** A wake, or a connect to a streamer already awake: the heal ahead of time, three looks. */
export function scheduleHealAhead(host: string): void {
  cancelHealAhead();
  aheadTimers = [HEAL_AHEAD_MS, HEAL_AHEAD_MS * 4, HEAL_AHEAD_MS * 12].map((ms) =>
    setTimeout(() => void healAhead(host).catch(() => {}), ms),
  );
}

/** The streamer went back to sleep or the connection went: nothing ahead to heal. */
export function cancelHealAhead(): void {
  aheadGen++;
  for (const t of aheadTimers) clearTimeout(t);
  aheadTimers = [];
}

/** One act waiting on a server's revalidation: counted in the status (`waiting`) once it
 *  has waited WAIT_SHOWN_MS, and the function returned ends the wait. */
function waitOn(udn: string): () => void {
  let counted = false;
  const timer = setTimeout(() => {
    counted = true;
    waiters.set(udn, (waiters.get(udn) ?? 0) + 1);
    announce(status());
  }, WAIT_SHOWN_MS);
  return () => {
    clearTimeout(timer);
    if (!counted) return;
    const left = (waiters.get(udn) ?? 1) - 1;
    if (left > 0) waiters.set(udn, left);
    else waiters.delete(udn);
    announce(status());
  };
}

/** How many objects a heal confirms by content: albums spread across the drive, and tracks
 *  from inside them (see tryMount). */
const HEAL_TRACKS = 8;
const HEAL_ALBUMS = 4;
/** At most this many of the user's likely next plays join a heal's checks (likelyFor). */
const HEAL_LIKELY = 3;

/**
 * THE HEAL WITHOUT A WALK (0.10.0). After a
 * standby or a replug the streamer's USB server re-mints every id, and the first act that
 * needs a fresh one (a playlist, Open in Library, an agent's id) walked the whole drive. The
 * ids change by their mount number alone, so the index is moved onto a mount the root now
 * lists (each in turn, a drive having more than one partition), and then CONFIRMED by content: a spread of albums, tracks from inside them and the user's likely next plays must answer
 * under their new ids with the title the index holds, and a track with its parent and its
 * number too (an album can sit under more than one container, so its parent says little). Any
 * miss, or any id that does not have the mount's shape, and the walk runs as before, so a
 * device that does not follow the pattern loses nothing. An index already on the current
 * mount is confirmed the same way (an old id in hand is then simply old, and the caller asks
 * again by content). A sample cannot see files ADDED since the walk, so the heal lets the
 * acts work and leaves the Library's card offering the re-index, which still walks. Straight
 * after a wake the device knows none of the new ids until their folders are listed again; the
 * browse layer lists them on a miss (upnpBrowser's forgottenFolders), so the checks ask by id.
 * The drive's pictures are re-minted with the ids (2026-10-11), so the checks' pictures teach
 * the move every picture in the index takes (artMove); pictures that disagree are a miss.
 */
async function heal(
  host: string,
  server: MediaServerInfo,
  existing: StoredIndex,
  counter: number | null,
  held: string | null,
  opts: HealOpts = {},
): Promise<boolean> {
  // every reason the heal gives up is logged, so a walk that follows says why (an
  // Evo, 2026-10-06: a silent decline looked like the heal had never run)
  const declined = (why: string): false => {
    console.log(`[mediaIndex] ${server.name}: no heal, ${why}`);
    return false;
  };
  let from: string | null = null;
  for (const pool of [existing.albums, existing.tracks])
    for (const n of pool) {
      const m = MOUNTED.exec(n.id);
      if (!m) return declined(`an id without a mount's shape (${n.id})`);
      if (from == null) from = m[1];
      else if (m[1] !== from) return declined(`the index spans mounts ${from} and ${m[1]}`);
    }
  if (from == null) return declined("the index is empty");
  const top = await browseChildrenOf(host, server.udn, "0");
  if (typeof top === "string") return declined(`the drive's top level did not answer (${top})`);
  // A DRIVE CAN HOLD MORE THAN ONE PARTITION (an Evo, 2026-10-06: a stick with an EFI
  // partition beside the music lists both at its top, "34:0" and "35:0", each renumbered on
  // every wake and in either order; taking the first sent the heal to the empty partition
  // half the time). Every mount the top lists is a candidate, the index's own first (a
  // counter that moved without a renumber), and the first to confirm by content wins.
  const mounts = [
    ...new Set(top.map((n) => MOUNTED.exec(n.id)?.[1]).filter((p): p is string => p != null)),
  ].sort((a, b) => (a === from ? -1 : b === from ? 1 : 0));
  if (mounts.length === 0) return declined("the drive's top level lists no mount");
  const spread = <T>(xs: T[], k: number): T[] =>
    xs.length <= k
      ? xs
      : Array.from({ length: k }, (_, i) => xs[Math.floor(((i + 0.5) * xs.length) / k)]);
  /** Whether the confirmed mount's pictures moved too (the log says so). */
  let picturesMoved = false;
  /** The index moved onto one mount and confirmed there, or why it is not that mount. */
  const tryMount = async (to: string): Promise<StoredIndex | string> => {
    const move = (id: string | null): string | null => {
      const m = id == null ? null : MOUNTED.exec(id);
      return m && m[1] === from ? `${to}:${m[2]}` : id;
    };
    const moved = (n: MediaNode): MediaNode => ({
      ...n,
      id: move(n.id) ?? n.id,
      parentId: move(n.parentId),
    });
    const candidate: StoredIndex = {
      ...existing,
      albums: existing.albums.map(moved),
      artists: existing.artists.map(moved),
      tracks: existing.tracks.map(moved),
    };
    // THE TRACK CHECKS COME FROM INSIDE THE ALBUM CHECKS (2026-10-06, the heal ahead): after a
    // wake every folder costs a second to list, and tracks drawn from anywhere on the drive
    // put a dozen chains of folders between the heal and its answer (17 cold folders on a
    // USB stick, about 25 s after the wake). Two tracks from each sampled album need only
    // the album's own folder beyond what the album's check already listed. A drive whose
    // albums hold no tracks of their own (a tag-built view) draws the rest from the whole.
    const albums = spread(candidate.albums, HEAL_ALBUMS);
    const per = HEAL_TRACKS / HEAL_ALBUMS;
    const inAlbums = albums.flatMap((a) =>
      spread(
        candidate.tracks.filter((t) => t.parentId === a.id),
        per,
      ),
    );
    const rest = candidate.tracks.filter((t) => !inAlbums.includes(t));
    const probes = [
      ...inAlbums,
      ...spread(rest, Math.max(0, HEAL_TRACKS - inAlbums.length)),
      ...albums,
    ];
    if (probes.length === 0) return "nothing to confirm";
    // the id a caller holds (a playlist's, an agent's) must be on the drive under this mount
    // and in the healed index, whatever mount it was minted under, or the file is gone and
    // only the walk can say what is there now
    if (held) {
      const m = MOUNTED.exec(held);
      if (!m) return `the id in hand has no mount (${held})`;
      const now = `${to}:${m[2]}`;
      const want =
        candidate.tracks.find((n) => n.id === now) ?? candidate.albums.find((n) => n.id === now);
      if (!want) return `the id in hand is not in the index (${now})`;
      probes.push(want);
    }
    // the user's likely next plays join the checks, so their folders are listed before a play
    // asks for them; one the index no longer holds is simply left out
    for (const id of opts.likely ?? []) {
      const m = MOUNTED.exec(id);
      const now = m ? `${to}:${m[2]}` : null;
      const want =
        candidate.tracks.find((n) => n.id === now) ?? candidate.albums.find((n) => n.id === now);
      if (want && !probes.includes(want)) probes.push(want);
    }
    const pictures: [string | null, string | null][] = [];
    for (const want of probes) {
      if (opts.stopped?.()) return "the streamer went to sleep";
      const got = await browseMetadataNode(host, server.udn, want.id);
      if (!got) return `${want.id} does not answer`;
      if (got.title !== want.title) return `${want.id} is titled differently`;
      pictures.push([want.artUrl, got.artUrl]);
      // an album can sit under more than one container (its artist's folder, the library's
      // own list), so its parent is not evidence; a track's parent and number are
      const track = !want.upnpClass.startsWith("object.container");
      if (track && want.parentId != null && got.parentId !== want.parentId)
        return `${want.id} sits under another folder`;
      if (track && want.trackNumber != null && got.trackNumber !== want.trackNumber)
        return `${want.id} has another track number`;
    }
    // THE PICTURES MOVED WITH THE IDS (artMove): the move the checks' pictures agree on, applied
    // to every picture in the index, or a miss when one does not start where the move starts
    const art = learnArtMove(pictures);
    if (typeof art === "string") return art;
    if (art.from === art.to) return candidate;
    const stray = [...candidate.albums, ...candidate.artists, ...candidate.tracks].find(
      (n) => n.artUrl != null && moveArt(n.artUrl, art) === undefined,
    );
    if (stray) return `${stray.id}'s picture is not where the others were (${stray.artUrl})`;
    const pictured = (n: MediaNode): MediaNode =>
      n.artUrl == null ? n : { ...n, artUrl: moveArt(n.artUrl, art) ?? n.artUrl };
    picturesMoved = true;
    return {
      ...candidate,
      albums: candidate.albums.map(pictured),
      artists: candidate.artists.map(pictured),
      tracks: candidate.tracks.map(pictured),
    };
  };
  const misses: string[] = [];
  for (const to of mounts) {
    if (opts.stopped?.()) return declined("the streamer went to sleep");
    const healed = await tryMount(to);
    if (typeof healed === "string") {
      misses.push(`mount ${to}: ${healed}`);
      continue;
    }
    indexes.set(server.udn, {
      ...healed,
      builtAt: Date.now(),
      ...(counter != null ? { healedFor: counter } : {}),
    });
    save();
    console.log(
      `[mediaIndex] ${server.name}: ${from === to ? "the index is on the current mount" : `ids moved from mount ${from} to ${to}`}${picturesMoved ? ", pictures with them" : ""}; confirmed by content, no walk${misses.length ? ` (passed over ${misses.join("; ")})` : ""}`,
    );
    announce(status());
    return true;
  }
  return declined(`no mount confirmed (${misses.join("; ")})`);
}

/** Whether the index's first album (its first track, with no albums) no longer answers on its
 *  server: a re-minted library under an unmoved counter. A server not answering says nothing. */
async function idsGone(host: string, server: MediaServerInfo, held: StoredIndex): Promise<boolean> {
  const probe = held.albums[0]?.id ?? held.tracks[0]?.id;
  if (!probe || (await probeObject(host, server.udn, probe)) !== "missing") return false;
  console.log(
    `[mediaIndex] ${server.name}: an indexed id no longer answers (counter ${held.updateId ?? "unread"} unmoved), rebuilding`,
  );
  return true;
}

/**
 * Called on every server listing (Library entry): keep Tier A indexes fresh
 * automatically — build when absent, rebuild when SystemUpdateID moved or the
 * TTL passed. Browse-built (Tier B) indexes only REVALIDATE here; their first
 * build is the user's call (a walk can be slow on real hardware).
 */
export function ensureFresh(host: string, servers: MediaServerInfo[]): void {
  load();
  const was = listed;
  listed = new Set(servers.map((s) => s.udn));
  let announceNeeded =
    was == null || [...indexes.keys()].some((u) => was.has(u) !== listed?.has(u));
  for (const server of servers) {
    if (!known.has(server.udn)) announceNeeded = true;
    known.set(server.udn, server);
  }
  if (announceNeeded) announce(status());
  // an index held from before Recently added (0.13.0) has never read its server's own list:
  // read it now, a few requests and no walk, so the Library's shelf is there on the first launch
  // after an upgrade rather than after the next rebuild (without this, no shelf showed until
  // New Albums was chosen by hand)
  for (const server of servers) {
    const held = indexes.get(server.udn);
    if (held && held.recentAt == null && !building.has(server.udn) && !usbServer(server))
      void refreshRecentList(host, server.udn).catch(() => {});
  }
  if (getSettings().mediaIndexAuto === false) return; // user said: buttons only
  for (const server of servers) {
    const existing = indexes.get(server.udn);
    // Tier B: manual first build — unless a schema bump salvaged its
    // strategy, in which case the rebuild is on the house.
    if (!server.searchable && !existing && !rebuildHints.has(server.udn)) continue;
    void (async () => {
      if (existing) {
        const id = await getSystemUpdateID(host, server.udn);
        // a counter the server did not answer is no reason to walk it, TTL or not
        if (id == null) return;
        // the streamer's USB server is never walked unasked: a moved counter marks
        // the index stale for the card's re-index and nothing else happens
        if (usbServer(server)) {
          if (existing.updateId != null && id !== existing.updateId && !staleIds.has(server.udn)) {
            staleIds.set(server.udn, id);
            console.log(
              `[mediaIndex] ${server.name}: contents changed (counter ${existing.updateId} → ${id}); the re-index waits for the user`,
            );
            announce(status());
          }
          return;
        }
        const stale =
          (existing.updateId != null && id !== existing.updateId) ||
          Date.now() - existing.builtAt > TTL_MS;
        // an unmoved counter is no proof the ids stood: Asset re-minted every id of a library
        // and kept its counter (0.13.0-rc.6), so one indexed album is asked too,
        // one request, and an answer of "gone" rebuilds as a moved counter would
        if (!stale && !(await idsGone(host, server, existing))) return;
        await build(host, server, refreshBy(server, existing), "refresh");
        return;
      }
      // a schema bump's salvage is a refresh of an index the app had; a server's first index is not
      await build(
        host,
        server,
        server.searchable ? "search" : (rebuildHints.get(server.udn) ?? "browse"),
        rebuildHints.has(server.udn) ? "refresh" : "first",
      );
    })();
  }
}

/** An index whose server is gone, removed (0.16.0-rc.8: one held for a server sold or renamed
 *  stayed in Settings and the lenses with no way out). A searchable server that comes back builds
 *  anew on its own (the auto build); a browse-only one, whose first build is always asked for,
 *  from Settings' Build. */
export function removeIndex(udn: string): void {
  load();
  if (!indexes.delete(udn)) return;
  failed.delete(udn);
  staleIds.delete(udn);
  save();
  announce(status());
}

/** The manual rebuild — and the only way to first-build a Browse-only server. */
export async function rebuild(host: string, server: MediaServerInfo): Promise<void> {
  load();
  await build(host, server, server.searchable ? "search" : "browse", "asked");
}

/** Each node's search text folded once, kept with the node for as long as its index holds it: a
 *  search folds only the query (0.16.0 folded every node at every keystroke, 160 ms at 100,000
 *  nodes against 17 before folding). */
const foldedText = new WeakMap<MediaNode, string>();

/** Fresh-index tokenized search; null = no usable index (caller goes live). */
export function searchIndex(
  udn: string,
  query: string,
): { items: MediaNode[]; total: number } | null {
  load();
  const idx = indexes.get(udn);
  if (!idx || building.has(udn)) return null;
  const words = queryWords(query);
  if (words.length === 0) return { items: [], total: 0 };
  // the one text match (shared/keys), accents and punctuation folded; composers are searchable
  // ("bangalter" finds the track) without being artists
  const matches = (n: MediaNode): boolean => {
    const fields = [n.title, n.artist, n.album, ...(n.composers ?? [])];
    let folded = foldedText.get(n);
    if (folded === undefined) {
      folded = foldFields(fields);
      foldedText.set(n, folded);
    }
    return matchesWords(words, fields, folded);
  };
  // EVERY MATCH (1,035 results once stopped at "first 500"): the scan is local, the lenses
  // already hold the whole index, and the Library reveals the results 500 at a time, so nothing
  // here needs a cap.
  const items: MediaNode[] = [];
  // Hierarchy order — artists make albums, albums contain tracks — mirrored
  // by the result sections and the kind filter.
  for (const pool of [idx.artists, idx.albums, idx.tracks]) {
    for (const n of pool) if (matches(n)) items.push(n);
  }
  return { items, total: items.length };
}

/**
 * Cross-server search: every READY index at once, grouped by server. Nodes
 * carry serverUdn/serverName stamps so mixed listings can act on them.
 * Index-only by design — live fallback stays per-server (no SOAP fan-out),
 * so a searchable-but-unindexed server simply isn't in these results.
 */
export function searchAllIndexes(query: string): MediaSearchAllGroup[] {
  load();
  const groups: MediaSearchAllGroup[] = [];
  for (const idx of indexes.values()) {
    const res = searchIndex(idx.udn, query);
    if (!res || res.total === 0) continue;
    groups.push({
      udn: idx.udn,
      serverName: idx.serverName,
      items: res.items.map((n) => ({ ...n, serverUdn: idx.udn, serverName: idx.serverName })),
      total: res.total,
    });
  }
  return groups;
}

/**
 * Full pools of every READY index, nodes stamped with their server — the
 * Artists/Albums lenses' feedstock. A snapshot copy: callers can't mutate
 * the index, and the renderer caches it keyed on builtAt signatures.
 */
/** The pools answers last made, and the stored indexes each was made from (see pools). */
let poolsMemo: { from: StoredIndex[]; out: MediaIndexPools[] } | null = null;
let keptMemo: { from: StoredIndex[]; out: MediaIndexPools[] } | null = null;
/** Each stored index's pool, made once: a stored index is never changed in place, only replaced. */
const poolOf = new WeakMap<StoredIndex, MediaIndexPools>();

/**
 * Every ready index's albums, artists and tracks, stamped with their server. SHARED AND
 * READ-ONLY (0.11.0 sweep): the answer is made once per set of stored indexes and handed to
 * every caller until one is replaced or starts building (a stored index is never changed in
 * place, only replaced, so its identity says whether the answer still holds). It used to
 * copy every node of every library on each call: the Timeline's art, a lens opening, and
 * most MCP tools ask. Never sort, splice or assign into what it returns.
 */
export function pools(): MediaIndexPools[] {
  load();
  return (poolsMemo = poolsFrom(
    [...indexes.values()].filter((idx) => !building.has(idx.udn)),
    poolsMemo,
  )).out;
}

/**
 * A SECOND SCREEN'S POOLS (0.18.0, Display on other screens): every stored index's, a rebuilding
 * one's last build included. A page counts a rebuilding index by the build it had
 * (useReadyIndexSig) and keeps that build's pools through the rebuild; a page opened during one
 * (every page reloads when the app relaunches, and a rebuild often follows a launch) read pools()
 * and got none, and showed "Updating your library" over the line for no library, with no album's
 * tracks or Play in its Liner Notes. A page's plays find a moved id afresh in main. The window
 * keeps pools(), which lets a rebuilding index go while its ids may be moving. Shared and
 * read-only, as pools() is, each index's pool the same object in both.
 */
export function poolsKept(): MediaIndexPools[] {
  load();
  return (keptMemo = poolsFrom([...indexes.values()], keptMemo)).out;
}

function poolsFrom(
  from: StoredIndex[],
  memo: { from: StoredIndex[]; out: MediaIndexPools[] } | null,
): { from: StoredIndex[]; out: MediaIndexPools[] } {
  if (memo && memo.from.length === from.length && memo.from.every((idx, i) => idx === from[i]))
    return memo;
  return {
    from,
    out: from.map((idx) => {
      let made = poolOf.get(idx);
      if (!made) poolOf.set(idx, (made = poolMadeFrom(idx)));
      return made;
    }),
  };
}

function poolMadeFrom(idx: StoredIndex): MediaIndexPools {
  const stamp = (n: MediaNode): MediaNode => ({
    ...n,
    serverUdn: idx.udn,
    serverName: idx.serverName,
  });
  // an album carries its arrival and its place in the server's own list (shared/recentlyAdded)
  const arrived = arrivalsOf(idx.udn);
  const ranks = recentRanks(idx.albums, idx.recent?.entries ?? []);
  const stable = stableArt(idx);
  // and which copy it is (0.18.0, shared/model/copies), from its own tracks
  const owned = albumsWithOwnTracks(idx);
  const album = (n: MediaNode, i: number): MediaNode => {
    const at = arrived[arrivalKey(n, stable)] ?? 0;
    const rank = ranks.get(i);
    const own = owned[i].own;
    // a server may name a genre on the tracks alone: a tag is its file's
    const genre = genresTogether([], n.genre?.length ? n.genre : undefined);
    const tags =
      genre.length > 0
        ? genre
        : genresTogether(
            [],
            own.flatMap((t) => t.genre ?? []),
          );
    return {
      ...stamp(n),
      ...(tags.length > 0 ? { genre: [...tags] } : {}),
      ...(at > 0 ? { addedAt: at } : {}),
      ...(rank != null ? { recentRank: rank } : {}),
      ...(own.length > 0 ? { copy: albumCopyOf(n, own) } : {}),
    };
  };
  return {
    udn: idx.udn,
    serverName: idx.serverName,
    albums: idx.albums.map(album),
    artists: idx.artists.map(stamp),
    tracks: idx.tracks.map(stamp),
    ...(idx.profile ? { profile: idx.profile } : {}),
  };
}

/** The days albums arrived changed under the indexes (a backup restored): every album is given its
 *  day again, and the Library follows. */
export function arrivalsChanged(): void {
  load();
  // a stored index is only ever replaced, which is what makes its albums again (pools); its list's
  // time moves too, which is what tells a window to read them
  for (const [udn, idx] of indexes)
    indexes.set(udn, { ...idx, ...(idx.recentAt == null ? {} : { recentAt: Date.now() }) });
  announce(status());
}

/** Index-first server search with the live ContentDirectory search as fallback. */
export async function searchServer(
  host: string,
  serverUdn: string,
  query: string,
): Promise<{ items: MediaNode[]; total: number }> {
  const fromIndex = searchIndex(serverUdn, query);
  if (fromIndex) return fromIndex;
  return liveSearch(host, serverUdn, query);
}

/** Servers whose own list is being read now: the Library lists servers more than once as it
 *  opens, and one read is enough. */
const recentReading = new Set<string>();
const recentAgain = new Set<string>();

/**
 * Read a server's own Recently added list again (the reader chose or turned off one: Settings ›
 * Libraries, a folder's ⋯ in the Library), with no walk of the library; the pools and the
 * Library's shelf follow at once.
 */
export async function refreshRecentList(host: string, udn: string): Promise<void> {
  load();
  const server = known.get(udn);
  if (!server || !indexes.has(udn)) return;
  // one read at a time; a choice made during it is read once more after
  if (recentReading.has(udn)) {
    recentAgain.add(udn);
    return;
  }
  recentReading.add(udn);
  try {
    const recent: RecentListRead = await readRecentList(host, server);
    // the index as it stands now: a build may have replaced it while the list was read
    const now = indexes.get(udn);
    if (!now) return;
    indexes.set(udn, { ...now, recent, recentAt: Date.now() });
    save();
    announce(status());
  } finally {
    recentReading.delete(udn);
    if (recentAgain.delete(udn)) void refreshRecentList(host, udn);
  }
}
