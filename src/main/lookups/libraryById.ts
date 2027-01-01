import { libraryArtist, type MediaIndexPools } from "@shared/model";
import { knownArtistIds } from "./artistInfo";
import { artistByAlbums } from "./libraryArtist";

/**
 * THE LIBRARY'S ARTIST OF A MUSICBRAINZ ID (0.20.0), by the library's own name for them: a service can
 * name an artist another way altogether (a new name, a band's later one, a letter with its own mark),
 * which no spelling joins and the id does. The ids are the ones already known for the library's names
 * (lookups/artistInfo), so nothing is asked; the albums have the last word on whose a name is
 * (lookups/libraryArtist). Of two names the library has one artist under, the one with more albums.
 *
 * Made for one answer at a time, and the ids read only once an id is asked about: what is known grows
 * as the app runs.
 */
export function libraryById(
  pools: readonly MediaIndexPools[],
  known: () => Iterable<readonly [name: string, id: string]> = knownArtistIds,
  albumsSay: (name: string) => { id: string } | null = artistByAlbums,
): (mbid: string | null | undefined) => string | null {
  let named: Map<string, Array<{ name: string; albums: number }>> | null = null;
  const read = (): NonNullable<typeof named> => {
    const out: NonNullable<typeof named> = new Map();
    for (const [name, id] of known()) {
      const theirs = libraryArtist(pools, name);
      if (!theirs) continue;
      const one = { name: theirs.name, albums: theirs.albums.length };
      out.set(
        id,
        [...(out.get(id) ?? []), one].sort((a, b) => b.albums - a.albums),
      );
    }
    return out;
  };
  return (mbid) => {
    if (!mbid) return null;
    named ??= read();
    const held = named.get(mbid)?.find(({ name }) => {
      const say = albumsSay(name);
      return !say || say.id === mbid;
    });
    return held?.name ?? null;
  };
}
