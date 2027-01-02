import { nameKey, searchFold } from "./keys";
import type { MediaNode } from "./model";

/** A genre as a filter compares it: folded and without its spaces, so "Hip Hop", "Hip-Hop" and
 *  "hiphop" are one genre (0.16.0: the filter was an exact match, and "Hip Hop" found nothing
 *  while "Hip-Hop" found six albums). One written in signs alone is itself. */
export function genreKey(g: string): string {
  let key = keyed.get(g);
  if (key == null) {
    key = searchFold(g).replace(/\s+/g, "") || nameKey(g);
    if (keyed.size >= KEYED_MAX) keyed.clear();
    keyed.set(g, key);
  }
  return key;
}
/** The keys made so far: a library's every track says one of a few hundred genres. */
const keyed = new Map<string, string>();
const KEYED_MAX = 5_000;

/** Genres said in capitals, which MusicBrainz writes small. */
const CAPITALS: Record<string, string> = {
  "r&b": "R&B",
  idm: "IDM",
  edm: "EDM",
  ebm: "EBM",
  uk: "UK",
  us: "US",
  aor: "AOR",
  nwobhm: "NWOBHM",
};

/** A genre in a list: MusicBrainz's small letters as the app writes a label ("art rock" as
 *  "Art rock", "contemporary r&b" as "Contemporary R&B"); one with capitals of its own, as a file's
 *  tag has, as it stands. */
export function genreLabel(g: string): string {
  const name = g.trim();
  if (name !== name.toLowerCase()) return name;
  const said = name.replace(/[^\s/-]+/g, (word) => CAPITALS[word] ?? word);
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** The library's albums' genres as MusicBrainz has them, by the album copy's key: the ones known. */
export type LibraryGenres = Readonly<Record<string, readonly string[]>>;

const NONE: readonly string[] = [];

/** What a tag or a server says for a file with no genre, as genreKey has it: Asset's "(Unknown Genre)"
 *  (live, 117 albums) and its blank node's "Unknown". */
const NO_GENRE: ReadonlySet<string> = new Set(["", "unknown", "unknowngenre", "nogenre", "none"]);

/**
 * A LIBRARY'S GENRES, ONE RULE (0.20.0), for every list, filter, agent and export that reads them:
 * MusicBrainz's, which tell a library's albums apart, and the files' own tags, which someone may
 * have set with care: neither ever hides the other. A genre in both is one, in the tag's spelling.
 * MusicBrainz's come first, and a tag saying there is none is none.
 */
export function genresTogether(
  known: readonly string[],
  own: readonly string[] = NONE,
): readonly string[] {
  const tags = new Map<string, string>();
  for (const g of own) {
    const key = genreKey(g);
    if (!NO_GENRE.has(key) && !tags.has(key)) tags.set(key, g);
  }
  const all = new Map<string, string>();
  for (const g of known) {
    const key = genreKey(g);
    if (!NO_GENRE.has(key) && !all.has(key)) all.set(key, tags.get(key) ?? g);
  }
  for (const [key, g] of tags) if (!all.has(key)) all.set(key, g);
  return [...all.values()];
}

/** What MusicBrainz has for an album of the library, by its copy. */
const knownOf = (
  album: Pick<MediaNode, "copy"> | null | undefined,
  known: LibraryGenres,
): readonly string[] => (album?.copy && known[album.copy.key]) || NONE;

/** An album's genres (genresTogether). */
export const genresOfAlbum = (
  album: Pick<MediaNode, "genre" | "copy">,
  known: LibraryGenres,
): readonly string[] => genresTogether(knownOf(album, known), album.genre);

/** A track's: what MusicBrainz has for its album, and its own file's tags, never another track's. */
export const genresOfTrack = (
  track: Pick<MediaNode, "genre">,
  album: Pick<MediaNode, "copy"> | null,
  known: LibraryGenres,
): readonly string[] => genresTogether(knownOf(album, known), track.genre);

/** Whether genres hold one, by its key. */
export const hasGenre = (genres: readonly string[], key: string): boolean =>
  genres.some((g) => genreKey(g) === key);

const albumName = (title: string | null | undefined, artist: string | null | undefined): string =>
  `${nameKey(title)}|${nameKey(artist)}`;

/** Which of an album's genres another album of the library is of, by their keys: another copy of the
 *  same album is no other album. */
export function genresShared(
  genres: readonly string[],
  shown: { title: string | null; artist: string | null },
  albums: Iterable<Pick<MediaNode, "title" | "artist" | "albumArtist" | "genre" | "copy">>,
  known: LibraryGenres,
): ReadonlySet<string> {
  const left = new Set(genres.map(genreKey));
  const found = new Set<string>();
  const self = albumName(shown.title, shown.artist);
  for (const a of albums) {
    if (left.size === 0) break;
    if (albumName(a.title, a.artist) === self || albumName(a.title, a.albumArtist) === self)
      continue;
    const its = genresOfAlbum(a, known);
    for (const key of left)
      if (hasGenre(its, key)) {
        left.delete(key);
        found.add(key);
      }
  }
  return found;
}
