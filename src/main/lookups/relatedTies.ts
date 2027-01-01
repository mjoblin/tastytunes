import { knownArtistId } from "./artistInfo";

/**
 * THE RELATED ARTISTS' PLACE IN THE LIBRARY (0.18.0), one home for both lookups: a related artist
 * is the library's when the names agree and, where both ids are known (theirs, and the one the app
 * already knows for the library's name, asking nothing), the ids agree too, so a namesake is never
 * marked as the library's. The library's first, each named as the library spells them (`spelled`,
 * shared/model libraryArtist; 0.20.0: MusicBrainz's curly Guns N’ Roses was missed), since the tab
 * holds them by that name (their Library page and chosen picture follow) and only the rest by id.
 */
export function relatedTies<T extends { name: string; mbid?: string | null }>(
  list: readonly T[],
  /** The library's name for an artist, null with nothing of theirs there. */
  spelled: (name: string) => string | null,
  knownId: (name: string) => string | null | undefined = knownArtistId,
): Array<T & { inLibrary: boolean; namesake: boolean }> {
  const marked = list.map((t) => {
    const name = spelled(t.name);
    if (!name) return { ...t, inLibrary: false, namesake: false };
    const known = t.mbid ? knownId(name) : null;
    const inLibrary = !known || known === t.mbid;
    return { ...t, ...(inLibrary && { name }), inLibrary, namesake: !inLibrary };
  });
  return [...marked.filter((t) => t.inLibrary), ...marked.filter((t) => !t.inLibrary)];
}
