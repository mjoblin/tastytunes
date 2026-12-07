import type { AlbumInfo } from "@shared/model";
import { yearsAgoToday } from "@shared/yearsAgo";

/**
 * Whether the Album tab's notes say the album's facts line (its year, kind and label): for an album
 * the library lacks (a library copy's year and label are in the head and its etched line, so each
 * thing is said once), and for any album on the day it came out, its anniversary said there (as Now
 * Playing's drawer said it before its notes tabs went to Liner Notes).
 */
export function showsAlbumFacts(
  hasCopy: boolean,
  info: Pick<AlbumInfo, "year" | "wikidataFacts">,
  now: Date = new Date(),
): boolean {
  if (!hasCopy) return true;
  return (
    yearsAgoToday(info.wikidataFacts?.released, info.year ? Number(info.year) : null, now) != null
  );
}
