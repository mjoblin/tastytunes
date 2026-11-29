import type { WdDate } from "./model";

/**
 * A DATE THAT FALLS TODAY (0.17.0-rc.5): how many years ago a song or an album came out, when
 * Wikidata dates it to the day and that day is today, and only when its year is the year the line
 * already states (two sources can disagree on the year; the line never says two things). Null
 * otherwise. No shelf and no notice: the line that states the date says it, and nothing else.
 */
export function yearsAgoToday(
  date: WdDate | null | undefined,
  statedYear: number | null,
  now: Date = new Date(),
  /** Another date the app holds for the same release (MusicBrainz's, "1997-01-29" or "1997"):
   *  when it has a day and it is another day, the two disagree, and nothing is said. */
  heldDate: string | null = null,
): number | null {
  if (!date || date.month == null || date.day == null) return null;
  if (statedYear == null || date.year !== statedYear) return null;
  const held = /^\d{4}-(\d{2})-(\d{2})/.exec(heldDate ?? "");
  if (held && (Number(held[1]) !== date.month || Number(held[2]) !== date.day)) return null;
  if (date.month !== now.getMonth() + 1 || date.day !== now.getDate()) return null;
  const years = now.getFullYear() - date.year;
  return years >= 1 ? years : null;
}
