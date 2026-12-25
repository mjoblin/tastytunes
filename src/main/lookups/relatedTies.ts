import { nameKey } from "@shared/keys";
import { knownArtistId } from "./artistInfo";

/**
 * THE RELATED ARTISTS' PLACE IN THE LIBRARY (0.18.0), one home for both lookups: a related artist
 * is the library's when the names agree and, where both ids are known (theirs, and the one the app
 * already knows for the library's name, asking nothing), the ids agree too, so a namesake is never
 * marked as the library's. The library's first. The tab holds the library's by name (their
 * Library page and chosen picture follow) and only the rest by id.
 */
export function relatedTies<T extends { name: string; mbid?: string | null }>(
  list: readonly T[],
  library: ReadonlySet<string>,
  knownId: (name: string) => string | null | undefined = knownArtistId,
): Array<T & { inLibrary: boolean; namesake: boolean }> {
  const marked = list.map((t) => {
    if (!library.has(nameKey(t.name))) return { ...t, inLibrary: false, namesake: false };
    const known = t.mbid ? knownId(t.name) : null;
    const inLibrary = !known || known === t.mbid;
    return { ...t, inLibrary, namesake: !inLibrary };
  });
  return [...marked.filter((t) => t.inLibrary), ...marked.filter((t) => !t.inLibrary)];
}
