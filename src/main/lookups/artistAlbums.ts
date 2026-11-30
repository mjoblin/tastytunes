import { nameKey } from "@shared/keys";
import { albumCoreKey, yearOf } from "@shared/songNotes";
import type { ArtistAlbum, MediaIndexPools, MediaNode } from "@shared/model";
import { DiskCache } from "./diskCache";
import { MB, mbFetch, type Fetched } from "./mb";
import { matchOf } from "../data/albumMatches";
import { keptRelease } from "./releaseAnswers";

/**
 * AN ARTIST'S ALBUMS, AND WHICH THE LIBRARY HAS (0.18.0, Liner Notes step 4): their discography as
 * MusicBrainz lists it on the artist's own page (studio albums: the site's default filter, which
 * leaves out a bootleg-only group the type alone lets in), one request per artist, kept. A copy in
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
}

const cache = new DiskCache<GroupRow[]>("artistAlbums", CACHE_MAX);
/** One ask at a time per artist. */
const asking = new Map<string, Promise<GroupRow[] | null | undefined>>();

const MBID = /\/artist\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/;

/** The artist's id in a MusicBrainz link to them. */
export const artistIdIn = (url: string | null | undefined): string | null =>
  MBID.exec(url ?? "")?.[1] ?? null;

export const artistAlbumsUrl = (id: string): string =>
  `${MB}/ws/2/release-group?artist=${encodeURIComponent(id)}&type=album&release-group-status=website-default&fmt=json&limit=100`;

/** The listing's rows, oldest first (an undated one last, then by title). */
export function groupRows(body: unknown): GroupRow[] {
  const groups =
    (
      body as {
        "release-groups"?: Array<{ id?: string; title?: string; "first-release-date"?: string }>;
      }
    )["release-groups"] ?? [];
  const rows = groups.flatMap((g) =>
    g.id && g.title ? [{ id: g.id, title: g.title, date: g["first-release-date"] || null }] : [],
  );
  return rows.sort(
    (a, b) => (a.date ?? "9999").localeCompare(b.date ?? "9999") || a.title.localeCompare(b.title),
  );
}

/** The artist's rows: kept, else asked (urgent: someone is looking). null when MusicBrainz knows
 *  no such artist; undefined when it didn't answer (asked again next time). */
async function rowsOf(
  id: string,
  ask: (url: string, urgent: boolean) => Promise<Fetched>,
): Promise<GroupRow[] | null | undefined> {
  const kept = cache.get(id);
  if (kept !== undefined) return kept;
  const pending = asking.get(id);
  if (pending) return pending;
  const p = ask(artistAlbumsUrl(id), true)
    .then((got) => {
      if (got.kind === "error") return undefined;
      const rows = got.kind === "ok" ? groupRows(got.body) : null;
      cache.set(id, rows);
      return rows;
    })
    .finally(() => asking.delete(id));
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

/** A copy's release group, from its match and the matched release's kept answer, asking
 *  nothing; null when it has none yet. */
export function matchedGroupOf(copyKey: string): string | null {
  const release = matchOf(copyKey)?.release;
  return release ? (keptRelease(release)?.["release-group"]?.id ?? null) : null;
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
    return { id: r.id, title: r.title, year: yearOf(r.date), copy: held ? copyOf(held) : null };
  });
}
