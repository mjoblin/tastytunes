// Cover Art Archive fallback: front cover for an album the media server
// offers no art for. Rides the SAME identifier the album-context panel
// already resolves (the MusicBrainz release-group), so the missing-art case
// is fillable with no new account, key, or privacy story beyond adding
// coverartarchive.org beside musicbrainz.org in the table. Server art always
// wins — this is only consulted when there is none. Cached as a data URL in
// the bounded disk LRU, INCLUDING definitive misses (a release group with no
// cover, or no MB match at all), so an artless album is not re-asked on
// every render. Gated by settings.albumArtLookup where it is asked for, and
// it asks what that switch names: MusicBrainz which album it is, and the
// archive for the picture. The album's notes, which ask Wikidata and
// Wikipedia too, are Liner notes' (albumInfo groupAlone).
import { join } from "node:path";
import { app } from "electron";
import { fetchAlbumInfo } from "./albumInfo";
import { registerCache } from "./diskCache";
import { EntryStore } from "./entryStore";
import { archiveFetch, CAA } from "./servicePause";
import { albumInfoKnown, albumKey } from "./albumInfo";
import { missStands } from "./missLife";
import { mbIdIn } from "@shared/mbid";
import { NOTES_UNANSWERED, type NotesUnanswered } from "@shared/model";

/** A cover (a data URL, about 90 KB) or a settled none, dated. */
type Kept = string | { none: number };
const isKept = (v: unknown): v is Kept =>
  (typeof v === "string" && v.startsWith("data:")) ||
  typeof (v as { none?: unknown } | null)?.none === "number";
/** A FILE EACH (lookups/entryStore, 0.18.0-rc.4): 120 in one file of 6 MB, rewritten whole on
 *  every answer, and full, its nones crowding out its covers, while a month of listening named
 *  some 700 albums and an AirPlay play's cover past the streamer (passingCover) asks here too. No
 *  size setting: Settings' cache row counts it and clears it. The old file's covers and nones move
 *  over on the first read. */
export const COVER_ART_MAX = 600;
const cache = new EntryStore<Kept, null>({
  dir: () => join(app.getPath("userData"), "cache"),
  name: "coverart",
  cap: COVER_ART_MAX,
  summarize: () => null,
  legacyFile: "coverart.json",
  fromLegacy: (v) => (v === null ? { none: 0 } : v),
  isValue: isKept,
});
registerCache(cache);
const NONE = (): Kept => ({ none: Date.now() });

/** The album's kept answer: its cover, null for a settled none, undefined for nothing to go on. */
function keptCover(artist: string, album: string): string | null | undefined {
  const kept = cache.get(albumKey(artist, album));
  if (kept == null) return undefined;
  if (typeof kept === "string") return kept;
  // a none past its life is no verdict: a new release's cover reaches the archive late
  if (!missStands(kept.none)) return undefined;
  // A MISS HERE IS ONLY A VERDICT IF THE ALBUM CACHE HAS ONE TOO. Until
  // 2026-09-12 a null from fetchAlbumInfo was mirrored as a definitive miss
  // whether it was "MB knows no such album" or "the search never got an
  // answer" (a 503, a timeout), so one bad second became a permanent blank
  // (found on the History screen's Elsewhere art: albums absent from the
  // album cache, null here). A none without an album verdict is that
  // residue, and is asked again.
  return albumInfoKnown(artist, album) ? null : undefined;
}

/** Whether the album's cover has a verdict: a cover kept, or a definitive none (MusicBrainz knows
 *  no such album, or the archive has no cover for it). A null fetchCoverArt answered without one is
 *  a failed ask (MusicBrainz busy, the archive slow), worth asking again. */
export function coverArtSettled(artist: string, album: string): boolean {
  return keptCover(artist, album) !== undefined;
}

export async function fetchCoverArt(artist: string, album: string): Promise<string | null> {
  const key = albumKey(artist, album);
  const known = keptCover(artist, album);
  if (known !== undefined) return known;
  const info = await fetchAlbumInfo(artist, album, false);
  const mbid = mbIdIn(info?.musicbrainzUrl, "release-group");
  if (mbid == null) {
    // fetchAlbumInfo caches its own definitive misses: mirror its verdict only
    // when it reached one, a search that failed is nobody's verdict
    if (albumInfoKnown(artist, album)) cache.set(key, NONE());
    return null;
  }
  try {
    const res = await archiveFetch(`${CAA}/release-group/${mbid}/front-500`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (!res) return null; // the archive's pause too long to wait out: asked next time
    if (res.status === 404) {
      cache.set(key, NONE()); // definitive: MB knows the album, the archive has no cover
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

/** What is known of the album's cover, asking no one: the cover, null for a settled none, or
 *  unanswered. */
export function coverArtHeld(artist: string, album: string): string | NotesUnanswered | null {
  const known = keptCover(artist, album);
  return known === undefined ? NOTES_UNANSWERED : known;
}

/** The album's cover for whoever shows it: null only for a settled none. An ask that never got its
 *  answer (MusicBrainz busy or dropping it from a crowded line, the archive slow) says so, to be made
 *  again: answered null, it had left the album without its cover until the app was started again. */
export async function coverArtAnswer(
  artist: string,
  album: string,
): Promise<string | NotesUnanswered | null> {
  return (await fetchCoverArt(artist, album)) ?? coverArtHeld(artist, album);
}
