import { isCompilation, type MediaIndexPools, type MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import * as mediaIndex from "../media/mediaIndex";
import { looseKey } from "./leadCredit";
import { matchedArtistsOf } from "./releaseAnswers";

/**
 * WHO THE LIBRARY'S ARTIST OF A NAME IS, BY THEIR ALBUMS (0.20.0). Artists share names, and a search
 * for one means whichever MusicBrainz puts first; the album someone owns says which they have. Every
 * album in the library matched to its release (data/albumMatches) has the release's own artist beside
 * it, by MusicBrainz's id, so the name on those albums is that artist's, asking no one: the one most
 * of the name's albums are by. Null with no album matched, none whose release credits anyone by the
 * name (a cast's record under "Original Cast"), or as many by one as by another (both are owned, and
 * the name alone can't say which). A server being read again counts by its last reading (poolsKept):
 * that often follows a launch, and its albums are no less owned meanwhile.
 */
export function artistByAlbums(
  name: string,
  pools: readonly MediaIndexPools[] = mediaIndex.poolsKept(),
  artistsOf: typeof matchedArtistsOf = matchedArtistsOf,
): { id: string; name: string } | null {
  const want = nameKey(name);
  if (!want) return null;
  const as = looseKey(name);
  const isName = (n: string | null | undefined): boolean =>
    !!n && (nameKey(n) === want || (as !== "" && looseKey(n) === as));
  // each person's albums, one release counted once however many servers hold it
  const theirs = new Map<string, { name: string; releases: Set<string> }>();
  for (const pool of pools)
    for (const album of albumsUnder(pool).get(want) ?? []) {
      const matched = album.copy && !isCompilation(album) ? artistsOf(album.copy) : null;
      const who = matched?.artists.find((a) => isName(a.name) || isName(a.as));
      if (!matched || !who) continue;
      const known = theirs.get(who.id);
      if (known) known.releases.add(matched.release);
      else theirs.set(who.id, { name: who.name, releases: new Set([matched.release]) });
    }
  const ranked = [...theirs].sort((a, b) => b[1].releases.size - a[1].releases.size);
  const [first, second] = ranked;
  if (!first || (second && second[1].releases.size === first[1].releases.size)) return null;
  return { id: first[0], name: first[1].name };
}

/** A pool's albums by their artist's name, made once a pool (one is replaced whole when its server is
 *  read again, never changed in place): the background pass asks for every name in the library. */
const byName = new WeakMap<MediaIndexPools, Map<string, MediaNode[]>>();
function albumsUnder(pool: MediaIndexPools): Map<string, MediaNode[]> {
  const known = byName.get(pool);
  if (known) return known;
  const made = new Map<string, MediaNode[]>();
  for (const album of pool.albums) {
    const key = nameKey(album.artist);
    const there = made.get(key);
    if (there) there.push(album);
    else made.set(key, [album]);
  }
  byName.set(pool, made);
  return made;
}
