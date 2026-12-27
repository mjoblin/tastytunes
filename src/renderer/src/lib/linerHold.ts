import { nameKey, trackNames } from "@shared/keys";
import { deriveNowPlaying } from "@shared/nowPlaying";
import type { LinerHold } from "@/store";

/** Whether two holds of Liner Notes are one subject (null: what plays, followed): the same album by
 *  its node, the same artist by name and id, the same track by its names. */
export function sameHold(a: LinerHold | null, b: LinerHold | null): boolean {
  if (a == null || b == null) return a === b;
  if ("album" in a) return "album" in b && a.album.id === b.album.id;
  if ("track" in a) return "track" in b && trackNames(a.track) === trackNames(b.track);
  return "artist" in b && a.artist === b.artist && (a.mbid ?? null) === (b.mbid ?? null);
}

/**
 * AN ARTIST OPENED WHO IS THE ONE PLAYING IS FOLLOWED, NOT HELD (0.20.0), as an album or a track that
 * plays is (useLinerSubject): null then. Their page opened from the Library while they played stood
 * held, its Album and Track tabs dimmed and its mark unlit, though it showed what was playing.
 * Decided as it opens and only then: a page being read isn't taken along with the music because one
 * of its artist's songs came up. Not an artist opened by their id, who may be a namesake.
 */
export function heldUnlessPlaying(
  hold: LinerHold | null,
  playing: Parameters<typeof deriveNowPlaying>,
): LinerHold | null {
  if (hold == null || !("artist" in hold) || hold.mbid) return hold;
  const artist = deriveNowPlaying(...playing).track?.artist;
  return artist && nameKey(artist) === nameKey(hold.artist) ? null : hold;
}

/** What a hold is called: the album's title, the artist's name or the track's title. */
export const holdName = (h: LinerHold): string =>
  "album" in h ? h.album.title : "track" in h ? h.track.title : h.artist;
