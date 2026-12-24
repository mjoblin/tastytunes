import { nameKey } from "@shared/keys";
import type { LinerHold } from "@/store";

/** Whether two holds of Liner Notes are one subject (null: what plays, followed): the same album by
 *  its node, the same artist by name and id, the same track by its names. */
export function sameHold(a: LinerHold | null, b: LinerHold | null): boolean {
  if (a == null || b == null) return a === b;
  if ("album" in a) return "album" in b && a.album.id === b.album.id;
  if ("track" in a) return "track" in b && trackNames(a.track) === trackNames(b.track);
  return "artist" in b && a.artist === b.artist && (a.mbid ?? null) === (b.mbid ?? null);
}

/** A track's names as one key: its artist, its album and its title. */
export const trackNames = (t: {
  title: string | null;
  artist: string | null;
  album: string | null;
}): string => [t.artist, t.album, t.title].map((n) => nameKey(n)).join("|");

/** What a hold is called: the album's title, the artist's name or the track's title. */
export const holdName = (h: LinerHold): string =>
  "album" in h ? h.album.title : "track" in h ? h.track.title : h.artist;
