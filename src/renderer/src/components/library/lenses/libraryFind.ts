import type { MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import { matchesFilter } from "@/lib/format";
import type { LensArtist, LensIndex } from "./useLensIndex";

/**
 * AN ARTIST OR AN ALBUM OF THE LIBRARY, BY WHAT IS TYPED (0.18.0): the Liner Notes screen's own
 * find (components/liner/LinerFind) and the command palette's Liner Notes results, one home. The
 * Library's own matching (matchesFilter), the closest first: a name that starts with what is typed,
 * then one with a word that does, then any other match, each by name (an album by its title before
 * one found by its artist alone). An album named once however
 * many copies the library holds (the first with a picture); artists with an album or a track.
 */

/** How close a name is to what is typed: 0 it starts with it, 1 a word of it does, 2 otherwise. */
function closeness(name: string, q: string): number {
  const n = nameKey(name);
  if (n.startsWith(q)) return 0;
  return n.split(/[\s\-–—/&,.()]+/).some((w) => w.startsWith(q)) ? 1 : 2;
}

export function findInLibrary(
  index: Pick<LensIndex, "artists" | "albums">,
  typed: string,
  max = 5,
): { artists: LensArtist[]; albums: MediaNode[] } {
  const q = nameKey(typed.trim());
  if (!q) return { artists: [], albums: [] };
  const artists = index.artists
    .filter((a) => matchesFilter(typed, [a.name]))
    .map((a) => ({ a, c: closeness(a.name, q) }))
    .sort((x, y) => x.c - y.c || x.a.name.localeCompare(y.a.name))
    .slice(0, max)
    .map((x) => x.a);
  const seen = new Map<string, number>();
  const albums: MediaNode[] = [];
  for (const a of index.albums
    .filter((a) => matchesFilter(typed, [a.title, a.artist]))
    // an album whose own title matches before one found by its artist alone
    .map((a) => ({
      a,
      c: matchesFilter(typed, [a.title]) ? closeness(a.title, q) : 3 + closeness(a.artist ?? "", q),
    }))
    .sort((x, y) => x.c - y.c || x.a.title.localeCompare(y.a.title))) {
    const key = `${nameKey(a.a.title)}|${nameKey(a.a.artist)}`;
    const at = seen.get(key);
    if (at != null) {
      if (!albums[at].artUrl && a.a.artUrl) albums[at] = a.a;
      continue;
    }
    if (albums.length === max) continue;
    seen.set(key, albums.length);
    albums.push(a.a);
  }
  return { artists, albums };
}
