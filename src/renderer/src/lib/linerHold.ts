import type { LinerHold } from "@/store";

/** Whether two holds of Liner Notes are one subject (null: what plays, followed): the same album by
 *  its node, the same artist by name and id. */
export function sameHold(a: LinerHold | null, b: LinerHold | null): boolean {
  if (a == null || b == null) return a === b;
  if ("album" in a) return "album" in b && a.album.id === b.album.id;
  return "artist" in b && a.artist === b.artist && (a.mbid ?? null) === (b.mbid ?? null);
}
