import { nameKey } from "@shared/keys";
import { stillToCome, yearOf } from "@shared/dates";
import { mbIdIn } from "@shared/mbid";
import { albumCoreKey } from "@shared/songNotes";
import { DISCOGRAPHY_MAX, isCompilation } from "@shared/model";
import type {
  AlbumCopy,
  AlbumKind,
  AlbumSingle,
  ArtistAlbum,
  MediaIndexPools,
  MediaNode,
} from "@shared/model";
import { DiskCache } from "./diskCache";
import { CAA } from "./servicePause";
import { MB, mbFetch, type Fetched } from "./mb";
import { matchOf } from "../data/albumMatches";
import { albumKind, keptRelease, matchedGroupOf, matchedKindOf } from "./releaseAnswers";
import { copyTracksOf, titleCore } from "./releaseMatch";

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

/** An artist's listing as kept: its rows and when it was asked. */
interface Kept {
  rows: GroupRow[];
  at: number;
  /** MusicBrainz lists more than are read (PAGES), so no rows are held. */
  tooMany?: true;
}

/** How long a listing stands before it is asked again: an artist releases, and an album bought
 *  since shows in its place only once the listing is new (the age a matcher's "none" has). */
const LISTING_STANDS_MS = 30 * 24 * 60 * 60 * 1000;
/** Pages of a listing read at most, a hundred each: past them, nothing is said of what's missing
 *  (a count over part of a listing would be wrong). */
const PAGES = DISCOGRAPHY_MAX / 100;
/** The answer for an artist with more than that, told from one with none by being this very list. */
const TOO_MANY: GroupRow[] = [];
const rowsKept = (kept: Kept): GroupRow[] => (kept.tooMany ? TOO_MANY : kept.rows);

// 3 (0.18.0): each row keeps its kind and MusicBrainz's note, so a listing kept before is asked
// again once
const cache = new DiskCache<Kept>("artistAlbums", CACHE_MAX, 3);
/** One ask at a time per artist. */
const asking = new Map<string, Promise<GroupRow[] | null | undefined>>();

export const artistAlbumsUrl = (id: string, offset = 0): string =>
  `${MB}/ws/2/release-group?artist=${encodeURIComponent(id)}&type=album&release-group-status=website-default&fmt=json&limit=100&offset=${offset}`;

/** The artist's singles as MusicBrainz lists them (0.18.0, the singles from an album). */
export const artistSinglesUrl = (id: string, offset = 0): string =>
  `${MB}/ws/2/release-group?artist=${encodeURIComponent(id)}&type=single&release-group-status=website-default&fmt=json&limit=100&offset=${offset}`;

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
  kind: "album" | "single" = "album",
): Promise<GroupRow[] | null | undefined> {
  // the singles' listing kept beside the albums', under its own key
  const key = kind === "album" ? id : `single:${id}`;
  const listing = kind === "album" ? artistAlbumsUrl : artistSinglesUrl;
  const kept = cache.get(key);
  if (kept === null) return null;
  if (kept && Date.now() - kept.at < LISTING_STANDS_MS) return rowsKept(kept);
  const pending = asking.get(key);
  if (pending) return pending;
  const p = (async (): Promise<GroupRow[] | null | undefined> => {
    const bodies: unknown[] = [];
    for (let page = 0; page < PAGES; page++) {
      const got = await ask(listing(id, page * 100), true);
      if (got.kind === "error") return kept && rowsKept(kept);
      if (got.kind !== "ok") {
        cache.set(key, null);
        return null;
      }
      bodies.push(got.body);
      const count = (got.body as { "release-group-count"?: number })["release-group-count"] ?? 0;
      // more than PAGES pages: the first page says so, so nothing more is asked
      if (count > PAGES * 100) break;
      if ((page + 1) * 100 >= count) {
        const rows = groupRows({
          "release-groups": bodies.flatMap(
            (b) => (b as { "release-groups"?: unknown[] })["release-groups"] ?? [],
          ),
        });
        cache.set(key, { rows, at: Date.now() });
        return rows;
      }
    }
    // more than PAGES pages: what's missing can't be said truly
    cache.set(key, { rows: [], at: Date.now(), tooMany: true });
    return TOO_MANY;
  })().finally(() => asking.delete(key));
  asking.set(key, p);
  return p;
}

/** The library's copies of the artist's albums: by the release group their matched release
 *  belongs to (the first copy found stands for an album on several servers), and, for copies not
 *  matched to one, by their title, every copy of a title in the order found. */
export function libraryCopies(
  artist: string,
  pools: readonly MediaIndexPools[],
  groupOf: (copy: AlbumCopy) => string | null,
): { byGroup: Map<string, MediaNode>; byTitle: Map<string, MediaNode[]> } {
  const want = nameKey(artist);
  const byGroup = new Map<string, MediaNode>();
  const byTitle = new Map<string, MediaNode[]>();
  for (const pool of pools)
    for (const album of pool.albums) {
      if (nameKey(album.artist) !== want) continue;
      const group = album.copy ? groupOf(album.copy) : null;
      if (group) {
        if (!byGroup.has(group)) byGroup.set(group, album);
      } else {
        const title = albumCoreKey(album.title);
        byTitle.set(title, [...(byTitle.get(title) ?? []), album]);
      }
    }
  return { byGroup, byTitle };
}

/**
 * WHICH ALBUM AN UNMATCHED COPY IS, BY ITS TITLE (0.18.0; Weezer's seven albums named "Weezer"
 * and a "Weezer (Coloring Book)" each took the one unmatched "Weezer (Deluxe)" copy, cover and all).
 * A copy stands for one album at most. A title only one of the artist's albums has is that album.
 * Where several share it, the copy has to say which: by MusicBrainz's note in its title ("Weezer
 * (White Album)"), by its whole title where only one album has it, or by its year where only one
 * of them came out that year, tried in that order across them all; a copy that says none of these
 * stands for none until it is matched to its release.
 */
export function copiesByTitle(
  rows: readonly GroupRow[],
  byTitle: ReadonlyMap<string, readonly MediaNode[]>,
): Map<string, MediaNode> {
  const held = new Map<string, MediaNode>();
  const claimed = new Set<MediaNode>();
  const rivalsOf = new Map<string, GroupRow[]>();
  for (const r of rows) {
    const core = albumCoreKey(r.title);
    rivalsOf.set(core, [...(rivalsOf.get(core) ?? []), r]);
  }
  const yearOfCopy = (c: MediaNode): string | null => c.year?.slice(0, 4) || null;
  const tests: Array<(c: MediaNode, r: GroupRow, rivals: readonly GroupRow[]) => boolean> = [
    (c, r) => !!r.note && nameKey(c.title).includes(nameKey(r.note)),
    (c, r, rivals) =>
      nameKey(c.title) === nameKey(r.title) &&
      rivals.filter((x) => nameKey(x.title) === nameKey(r.title)).length === 1,
    (c, r, rivals) => {
      const y = yearOfCopy(c);
      return (
        !!y &&
        r.date?.slice(0, 4) === y &&
        rivals.filter((x) => x.date?.slice(0, 4) === y).length === 1
      );
    },
  ];
  const claim = (r: GroupRow, c: MediaNode): void => {
    held.set(r.id, c);
    claimed.add(c);
  };
  for (const [core, rivals] of rivalsOf) {
    const copies = byTitle.get(core) ?? [];
    if (copies.length === 0) continue;
    if (rivals.length === 1) {
      claim(rivals[0], copies[0]);
      continue;
    }
    for (const test of tests)
      for (const r of rivals) {
        if (held.has(r.id)) continue;
        const c = copies.find((x) => !claimed.has(x) && test(x, r, rivals));
        if (c) claim(r, c);
      }
  }
  return held;
}

export const copyOf = (a: MediaNode): ArtistAlbum["copy"] =>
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
  /** The artist's MusicBrainz link (their notes' answer), null when MusicBrainz knows no such
   *  artist, undefined when it didn't answer. */
  artistUrl(name: string): Promise<string | null | undefined>;
  pools(): readonly MediaIndexPools[];
  ask?: (url: string, urgent: boolean) => Promise<Fetched>;
  groupOf?: (copy: AlbumCopy) => string | null;
  /** Missing album art is on: an album the library lacks shows the Cover Art Archive's cover. */
  covers?: boolean;
}

/**
 * WHETHER THE LIBRARY'S ARTIST OF A NAME IS THIS ONE (0.18.0-rc.4): the library knows its artists
 * by name, so a person reached from a credit (held by their MusicBrainz id) could show a namesake's
 * albums, connections and plays. The library's albums under the name that are matched to a release
 * say who it is: "theirs" when one is matched to an album of this artist's, "another" when the
 * name's matched albums are all someone else's, null with none matched to go on.
 */
export function libraryNameOf(
  rows: readonly GroupRow[],
  byGroup: ReadonlyMap<string, MediaNode>,
): "theirs" | "another" | null {
  if (byGroup.size === 0) return null;
  const theirs = new Set(rows.map((r) => r.id));
  return [...byGroup.keys()].some((g) => theirs.has(g)) ? "theirs" : "another";
}

/** An artist's kept listing, asking nothing; empty when none is kept. */
export const keptRows = (id: string): readonly GroupRow[] => cache.get(id)?.rows ?? [];

/**
 * WHAT KIND EACH OF AN ARTIST'S ALBUMS IN THE LIBRARY IS (0.20.0, the Library's artist page, which
 * splits them): by the album's matched release, else by its title in the artist's listing, where
 * every album of that title is one kind. Only what the app already knows: nothing is asked for a
 * page that is there to browse, and an album nothing is known of has no kind. By the copies' keys.
 */
export function libraryKinds(
  keys: ReadonlySet<string>,
  pools: readonly MediaIndexPools[],
  rows: readonly GroupRow[],
  kindOf: (copy: AlbumCopy) => AlbumKind | null = matchedKindOf,
): Record<string, AlbumKind> {
  const titled = new Map<string, AlbumKind | null>();
  for (const r of rows) {
    const core = albumCoreKey(r.title);
    const had = titled.get(core);
    titled.set(core, had === undefined || had === r.kind ? r.kind : null);
  }
  const kinds: Record<string, AlbumKind> = {};
  for (const pool of pools)
    for (const { copy, title } of pool.albums) {
      if (!copy || !keys.has(copy.key) || kinds[copy.key]) continue;
      const kind = kindOf(copy) ?? titled.get(albumCoreKey(title));
      if (kind) kinds[copy.key] = kind;
    }
  return kinds;
}

/** The library's artist of `name` measured against the artist of `id` (libraryNameOf), their
 *  listing kept or asked; null when MusicBrainz lists no albums of theirs or didn't answer. */
export async function libraryArtistIs(
  name: string,
  id: string,
  deps: Pick<ArtistAlbumsDeps, "pools" | "ask" | "groupOf">,
): Promise<"theirs" | "another" | null> {
  const rows = await rowsOf(id, deps.ask ?? mbFetch);
  if (!rows?.length) return null;
  const { byGroup } = libraryCopies(name, deps.pools(), deps.groupOf ?? matchedGroupOf);
  return libraryNameOf(rows, byGroup);
}

/** The artist's albums in order with the library's copy of each; null when MusicBrainz knows no
 *  albums of theirs, none at all ([]) when it lists more than DISCOGRAPHY_MAX, which the screen
 *  says, undefined when it didn't answer (shared/model NotesUnanswered). */
export async function artistAlbums(
  name: string,
  deps: ArtistAlbumsDeps,
): Promise<ArtistAlbum[] | null | undefined> {
  const url = await deps.artistUrl(name);
  if (url === undefined) return undefined;
  const id = mbIdIn(url, "artist");
  if (!id) return null;
  const rows = await rowsOf(id, deps.ask ?? mbFetch);
  if (rows === undefined) return undefined;
  if (rows === TOO_MANY) return [];
  if (!rows?.length) return null;
  const { byGroup, byTitle } = libraryCopies(name, deps.pools(), deps.groupOf ?? matchedGroupOf);
  // a namesake's unmatched albums are no copies of theirs, whatever their titles (libraryNameOf)
  const titled =
    libraryNameOf(rows, byGroup) === "another"
      ? new Map<string, MediaNode>()
      : copiesByTitle(rows, byTitle);
  return rows.map((r) => {
    const held = byGroup.get(r.id) ?? titled.get(r.id) ?? null;
    const copy = held ? copyOf(held) : null;
    return {
      id: r.id,
      title: r.title,
      year: yearOf(r.date),
      ...(r.date && !copy && stillToCome(r.date) ? { coming: r.date } : {}),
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

/** What a copy's singles are matched against: the year its album first came out (its matched
 *  release group's first date, else the copy's tags') and each track's titles, MusicBrainz's
 *  spelling beside the copy's own when the matched release has the same tracks. null for a
 *  compilation (a various-artists album, or a group MusicBrainz files as one): its songs' singles
 *  are other albums'. */
export function singlesQuery(copy: {
  album: MediaNode;
  tracks: readonly MediaNode[];
  copy: AlbumCopy;
}): { year: number | null; tracks: string[][] } | null {
  if (isCompilation(copy.album)) return null;
  const match = matchOf(copy.copy);
  const answer = match?.release ? keptRelease(match.release) : null;
  const group = answer?.["release-group"] as
    { "first-release-date"?: string; "secondary-types"?: string[] } | undefined;
  if (group?.["secondary-types"]?.includes("Compilation")) return null;
  const theirs = answer ? copyTracksOf(answer, match?.medium) : [];
  const same = theirs.length === copy.tracks.length;
  return {
    year: yearOf(group?.["first-release-date"]) ?? yearOf(copy.album.year),
    tracks: copy.tracks.map((t, i) => {
      const spelled = same ? theirs[i]?.title : undefined;
      return spelled ? [t.title, spelled] : [t.title];
    }),
  };
}

/** A title as the singles are matched by: curved quotes and apostrophes straight, every dash a
 *  hyphen (MusicBrainz writes "Say It Ain’t So" and "Undone – The Sweater Song"; a library's tags
 *  usually don't), as a key. */
const plainTitle = (t: string): string =>
  nameKey(
    t
      .replace(/[\u2018\u2019\u201a\u201b\u02bc\u0060\u00b4]/g, "'")
      .replace(/[\u201c\u201d\u201e\u201f]/g, '"')
      .replace(/[\u2010-\u2015\u2212]/g, "-"),
  );

/**
 * THE SINGLES FROM AN ALBUM (0.18.0, the Album tab, from the architecture calls): the artist's
 * singles as MusicBrainz lists them (one request an artist, kept as their albums' listing is), each
 * whose title is one of the album's tracks (either side of a double A-side, "Buddy Holly / Jamie";
 * the whole title first, then without what an edition adds, quotes and dashes alike) and that came
 * out from a year before the album first did to three after (a hit reissued decades on is another
 * story), in date order, with the track it is (a title repeated, a deluxe's live take, is its first
 * place). null when MusicBrainz doesn't know the artist, undefined when it didn't answer.
 */
export async function albumSingles(
  artist: string,
  album: {
    /** The year the album first came out: its matched release group's, else the copy's tags'. */
    year: number | null;
    /** Each track's titles to match by: the copy's own, and MusicBrainz's spelling of it when the
     *  copy is matched to a release with the same tracks. */
    tracks: ReadonlyArray<readonly string[]>;
  },
  deps: Pick<ArtistAlbumsDeps, "artistUrl" | "ask">,
): Promise<AlbumSingle[] | null | undefined> {
  const url = await deps.artistUrl(artist);
  if (url === undefined) return undefined;
  const id = mbIdIn(url, "artist");
  if (!id) return null;
  const rows = await rowsOf(id, deps.ask ?? mbFetch, "single");
  if (rows == null) return rows;
  const whole = new Map<string, number>();
  const core = new Map<string, number>();
  album.tracks.forEach((titles, i) => {
    for (const t of titles) {
      const k = plainTitle(t);
      if (k && !whole.has(k)) whole.set(k, i);
      const c = titleCore(k);
      if (c && !core.has(c)) core.set(c, i);
    }
  });
  const trackOf = (side: string): number | undefined => {
    const k = plainTitle(side);
    return whole.get(k) ?? core.get(titleCore(k));
  };
  const out: AlbumSingle[] = [];
  for (const r of rows) {
    const track = r.title
      .split(/\s+\/\s+/)
      .map(trackOf)
      .find((i) => i != null);
    if (track == null) continue;
    const year = yearOf(r.date);
    if (album.year != null && year != null && (year < album.year - 1 || year > album.year + 3))
      continue;
    out.push({ title: r.title, date: r.date, track });
  }
  return out;
}
