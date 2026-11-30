import { nameKey } from "@shared/keys";
import { albumCoreKey, yearOf } from "@shared/songNotes";
import type { AlbumKind, ArtistAlbum, MediaIndexPools, MediaNode } from "@shared/model";
import { DiskCache } from "./diskCache";
import { CAA } from "./coverArt";
import { MB, mbFetch, type Fetched } from "./mb";
import { matchedGroupOf } from "./releaseAnswers";

/**
 * AN ARTIST'S ALBUMS, AND WHICH THE LIBRARY HAS (0.18.0, Liner Notes step 4): their discography as
 * MusicBrainz lists it on the artist's own page (its albums by the site's default filter, which
 * leaves out a bootleg-only group the type alone lets in), one request per artist, kept, each with
 * its kind (studio, live, compilation, demo) for the screen's toggles and the note MusicBrainz
 * tells same-named albums apart by. A copy in
 * the library is the album's by identity: the release group of the release it was matched to
 * (step 1), so an album whose title differs from MusicBrainz's is still known as the one you
 * have; a copy not matched yet is known by its title. Asked only when someone looks.
 */

/** Artists kept: one row list each, a few kilobytes. */
const CACHE_MAX = 1000;

/** An album as kept: what the listing says of it. */
interface GroupRow {
  id: string;
  title: string;
  date: string | null;
  kind: AlbumKind;
  /** MusicBrainz's note telling it from a same-named one, or null. */
  note: string | null;
}

/** An album's kind by MusicBrainz's secondary types: none is a studio album, and live counts
 *  first (a live compilation is live), then a compilation, then a demo. */
export function albumKind(secondary: readonly string[] | null | undefined): AlbumKind {
  const types = (secondary ?? []).map((t) => t.toLowerCase());
  if (types.length === 0) return "studio";
  if (types.includes("live")) return "live";
  if (types.includes("compilation")) return "compilation";
  if (types.includes("demo")) return "demo";
  return "other";
}

/** An artist's listing as kept: its rows and when it was asked. */
interface Kept {
  rows: GroupRow[];
  at: number;
}

/** How long a listing stands before it is asked again: an artist releases, and an album bought
 *  since shows in its place only once the listing is new (the age a matcher's "none" has). */
const LISTING_STANDS_MS = 30 * 24 * 60 * 60 * 1000;
/** Pages of a listing read at most, a hundred each: past them, nothing is said of what's missing
 *  (a count over part of a listing would be wrong). */
const PAGES = 3;

// 3 (0.18.0): each row keeps its kind and MusicBrainz's note, so a listing kept before is asked
// again once
const cache = new DiskCache<Kept>("artistAlbums", CACHE_MAX, 3);
/** One ask at a time per artist. */
const asking = new Map<string, Promise<GroupRow[] | null | undefined>>();

const MBID = /\/artist\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/;

/** The artist's id in a MusicBrainz link to them. */
export const artistIdIn = (url: string | null | undefined): string | null =>
  MBID.exec(url ?? "")?.[1] ?? null;

export const artistAlbumsUrl = (id: string, offset = 0): string =>
  `${MB}/ws/2/release-group?artist=${encodeURIComponent(id)}&type=album&release-group-status=website-default&fmt=json&limit=100&offset=${offset}`;

/** The listing's rows, oldest first (an undated one last, then by title). */
export function groupRows(body: unknown): GroupRow[] {
  const groups =
    (
      body as {
        "release-groups"?: Array<{
          id?: string;
          title?: string;
          "first-release-date"?: string;
          "secondary-types"?: string[];
          disambiguation?: string;
        }>;
      }
    )["release-groups"] ?? [];
  const rows = groups.flatMap((g) =>
    g.id && g.title
      ? [
          {
            id: g.id,
            title: g.title,
            date: g["first-release-date"] || null,
            kind: albumKind(g["secondary-types"]),
            note: g.disambiguation?.trim() || null,
          },
        ]
      : [],
  );
  return rows.sort(
    (a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.title.localeCompare(b.title),
  );
}

/** The artist's rows: kept within LISTING_STANDS_MS, else asked (urgent: someone is looking), page
 *  by page while MusicBrainz says there are more. null when MusicBrainz knows no such artist, or
 *  lists more than PAGES pages; undefined when it didn't answer (the kept rows, if any, stand). */
async function rowsOf(
  id: string,
  ask: (url: string, urgent: boolean) => Promise<Fetched>,
): Promise<GroupRow[] | null | undefined> {
  const kept = cache.get(id);
  if (kept === null) return null;
  if (kept && Date.now() - kept.at < LISTING_STANDS_MS) return kept.rows;
  const pending = asking.get(id);
  if (pending) return pending;
  const p = (async (): Promise<GroupRow[] | null | undefined> => {
    const bodies: unknown[] = [];
    for (let page = 0; page < PAGES; page++) {
      const got = await ask(artistAlbumsUrl(id, page * 100), true);
      if (got.kind === "error") return kept?.rows;
      if (got.kind !== "ok") {
        cache.set(id, null);
        return null;
      }
      bodies.push(got.body);
      const count = (got.body as { "release-group-count"?: number })["release-group-count"] ?? 0;
      if ((page + 1) * 100 >= count) {
        const rows = groupRows({
          "release-groups": bodies.flatMap(
            (b) => (b as { "release-groups"?: unknown[] })["release-groups"] ?? [],
          ),
        });
        cache.set(id, { rows, at: Date.now() });
        return rows;
      }
    }
    // more than PAGES pages: what's missing can't be said truly
    cache.set(id, { rows: [], at: Date.now() });
    return [];
  })().finally(() => asking.delete(id));
  asking.set(id, p);
  return p;
}

/** The library's copies of the artist's albums: by the release group their matched release
 *  belongs to, and, for a copy not matched to one, by its title. The first copy found stands for
 *  an album on several servers. */
export function libraryCopies(
  artist: string,
  pools: readonly MediaIndexPools[],
  groupOf: (copyKey: string) => string | null,
): { byGroup: Map<string, MediaNode>; byTitle: Map<string, MediaNode> } {
  const want = nameKey(artist);
  const byGroup = new Map<string, MediaNode>();
  const byTitle = new Map<string, MediaNode>();
  for (const pool of pools)
    for (const album of pool.albums) {
      if (nameKey(album.artist) !== want) continue;
      const group = album.copy ? groupOf(album.copy.key) : null;
      if (group) {
        if (!byGroup.has(group)) byGroup.set(group, album);
      } else {
        const title = albumCoreKey(album.title);
        if (!byTitle.has(title)) byTitle.set(title, album);
      }
    }
  return { byGroup, byTitle };
}

const copyOf = (a: MediaNode): ArtistAlbum["copy"] =>
  a.serverUdn
    ? {
        serverUdn: a.serverUdn,
        id: a.id,
        title: a.title,
        artist: a.artist ?? null,
        artUrl: a.artUrl ?? null,
      }
    : null;

export interface ArtistAlbumsDeps {
  /** The artist's MusicBrainz link (their notes' answer), or null. */
  artistUrl(name: string): Promise<string | null>;
  pools(): readonly MediaIndexPools[];
  ask?: (url: string, urgent: boolean) => Promise<Fetched>;
  groupOf?: (copyKey: string) => string | null;
  /** Missing album art is on: an album the library lacks shows the Cover Art Archive's cover. */
  covers?: boolean;
}

/** The artist's albums in order with the library's copy of each; null when MusicBrainz knows no
 *  albums of theirs or didn't answer. */
export async function artistAlbums(
  name: string,
  deps: ArtistAlbumsDeps,
): Promise<ArtistAlbum[] | null> {
  const id = artistIdIn(await deps.artistUrl(name));
  if (!id) return null;
  const rows = await rowsOf(id, deps.ask ?? mbFetch);
  if (!rows?.length) return null;
  const { byGroup, byTitle } = libraryCopies(name, deps.pools(), deps.groupOf ?? matchedGroupOf);
  return rows.map((r) => {
    const held = byGroup.get(r.id) ?? byTitle.get(albumCoreKey(r.title)) ?? null;
    const copy = held ? copyOf(held) : null;
    return {
      id: r.id,
      title: r.title,
      year: yearOf(r.date),
      kind: r.kind,
      note: r.note,
      cover: copy
        ? copy.artUrl
        : deps.covers
          ? `${CAA}/release-group/${encodeURIComponent(r.id)}/front-250`
          : null,
      copy,
    };
  });
}
