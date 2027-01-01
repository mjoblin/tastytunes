import { genresOfAlbum, genresOfTrack, type LibraryGenres } from "./genres";
import { albumFinder, type MediaIndexPools, type MediaNode } from "./model";

/** An album's genres and a track's, by the one rule (shared/genres). */
export interface GenreReader {
  album(a: MediaNode): readonly string[];
  track(t: MediaNode): readonly string[];
}

/** The reader over these libraries, `known` being what MusicBrainz has for their albums. An album
 *  from a listing, which carries no copy of its own, is read as the library's own of its id. */
export function genreReader(
  pools: ReadonlyArray<Pick<MediaIndexPools, "udn" | "albums">>,
  known: LibraryGenres,
): GenreReader {
  const albumOf = albumFinder(pools);
  const held = (a: MediaNode): MediaNode =>
    a.copy ? a : (pools.find((p) => p.udn === a.serverUdn)?.albums.find((x) => x.id === a.id) ?? a);
  // the tracks of an album mostly carry one tag: each answer is made once for them all
  const made = new Map<string, readonly string[]>();
  return {
    album: (a) => genresOfAlbum(held(a), known),
    track: (t) => {
      const album = albumOf(t);
      const same = [album?.copy?.key, ...(t.genre ?? [])].join("\n");
      let genres = made.get(same);
      if (!genres) made.set(same, (genres = genresOfTrack(t, album, known)));
      return genres;
    },
  };
}
