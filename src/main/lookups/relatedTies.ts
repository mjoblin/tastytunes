import { knownArtistId } from "./artistInfo";

/**
 * THE RELATED ARTISTS' PLACE IN THE LIBRARY (0.18.0), one home for both lookups: a related artist
 * is the library's when the names agree and, where both ids are known (theirs, and the one the app
 * already knows for the library's name, asking nothing), the ids agree too, so a namesake is never
 * marked as the library's. One the names don't settle is the library's by id alone (`byId`,
 * lookups/libraryById; 0.20.0: an artist known by a new name, or a band by its later one). The
 * library's first, each named as the library spells them (`spelled`, shared/model libraryArtist;
 * 0.20.0: MusicBrainz's curly Guns N’ Roses was missed), since the tab holds them by that name (their
 * Library page and chosen picture follow) and only the rest by id.
 */
export function relatedTies<T extends { name: string; mbid?: string | null }>(
  list: readonly T[],
  /** The library's name for an artist, null with nothing of theirs there. */
  spelled: (name: string) => string | null,
  /** The library's name for the artist of a MusicBrainz id, null the same way. */
  byId: (mbid: string | null | undefined) => string | null,
  knownId: (name: string) => string | null | undefined = knownArtistId,
): Array<T & { inLibrary: boolean; namesake: boolean }> {
  const marked = list.map((t) => {
    const named = spelled(t.name);
    const known = named && t.mbid ? knownId(named) : null;
    const name = named && (!known || known === t.mbid) ? named : byId(t.mbid);
    return { ...t, ...(name && { name }), inLibrary: name != null, namesake: !name && !!named };
  });
  return [...marked.filter((t) => t.inLibrary), ...marked.filter((t) => !t.inLibrary)];
}
