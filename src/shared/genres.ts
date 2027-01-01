import { nameKey, searchFold } from "./keys";
import type { MediaNode } from "./model";

/** A genre as a filter compares it: folded and without its spaces, so "Hip Hop", "Hip-Hop" and
 *  "hiphop" are one genre (0.16.0: the filter was an exact match, and "Hip Hop" found nothing
 *  while "Hip-Hop" found six albums). One written in signs alone is itself. */
export const genreKey = (g: string): string => searchFold(g).replace(/\s+/g, "") || nameKey(g);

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

/** AN ALBUM'S GENRES (0.20.0), one answer for every list that reads them: MusicBrainz's where they
 *  are known, which tell a library's albums apart, else its files' own. */
export const genresOfAlbum = (
  album: Pick<MediaNode, "genre" | "copy">,
  known: LibraryGenres,
): readonly string[] => (album.copy && known[album.copy.key]) || album.genre || NONE;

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
