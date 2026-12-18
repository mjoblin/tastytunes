// Cover Art Archive fallback: front cover for an album the media server
// offers no art for. Rides the SAME identifier the album-context panel
// already resolves (the MusicBrainz release-group), so the missing-art case
// is fillable with no new account, key, or privacy story beyond adding
// coverartarchive.org beside musicbrainz.org in the table. Server art always
// wins — this is only consulted when there is none. Cached as a data URL in
// the bounded disk LRU, INCLUDING definitive misses (a release group with no
// cover, or no MB match at all), so an artless album is not re-asked on
// every render. Gated by settings.artistInfo at the IPC layer, like the
// context lookups themselves.
import { fetchAlbumInfo } from "./albumInfo";
import { DiskCache } from "./diskCache";
import { archiveFetch, CAA } from "./servicePause";
import { albumInfoKnown, albumKey } from "./albumInfo";

/** Bounded low: entries are whole images as data URLs (~100 KB each). */
const CACHE_MAX = 120;
const cache = new DiskCache<string | null>("coverart", CACHE_MAX);

/** Whether the album's cover has a verdict: a cover kept, or a definitive none (MusicBrainz knows
 *  no such album, or the archive has no cover for it). A null fetchCoverArt answered without one is
 *  a failed ask (MusicBrainz busy, the archive slow), worth asking again. */
export function coverArtSettled(artist: string, album: string): boolean {
  const key = albumKey(artist, album);
  if (!cache.has(key)) return false;
  // A MISS HERE IS ONLY A VERDICT IF THE ALBUM CACHE HAS ONE TOO. Until
  // 2026-09-12 a null from fetchAlbumInfo was mirrored as a definitive miss
  // whether it was "MB knows no such album" or "the search never got an
  // answer" (a 503, a timeout), so one bad second became a permanent blank
  // (found on the History screen's Elsewhere art: albums absent from the
  // album cache, null here). A null without an album verdict is that
  // residue, and is asked again.
  return cache.get(key) != null || albumInfoKnown(artist, album);
}

export async function fetchCoverArt(artist: string, album: string): Promise<string | null> {
  const key = albumKey(artist, album);
  if (coverArtSettled(artist, album)) return cache.get(key) ?? null;
  const info = await fetchAlbumInfo(artist, album, false);
  const mbid = info?.musicbrainzUrl?.split("/").at(-1) ?? null;
  if (mbid == null) {
    // fetchAlbumInfo caches its own definitive misses: mirror its verdict only
    // when it reached one, a search that failed is nobody's verdict
    if (albumInfoKnown(artist, album)) cache.set(key, null);
    return null;
  }
  try {
    const res = await archiveFetch(`${CAA}/release-group/${mbid}/front-500`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res) return null; // the archive's pause too long to wait out: asked next time
    if (res.status === 404) {
      cache.set(key, null); // definitive: MB knows the album, the archive has no cover
      return null;
    }
    if (!res.ok) return null; // transient — retry next time, never cached
    const type = res.headers.get("content-type") ?? "image/jpeg";
    const buf = Buffer.from(await res.arrayBuffer());
    const url = `data:${type};base64,${buf.toString("base64")}`;
    cache.set(key, url);
    return url;
  } catch {
    return null; // network trouble is never a verdict
  }
}
