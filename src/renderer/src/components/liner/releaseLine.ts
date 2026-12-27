import type { NewRelease } from "@shared/model";
import { fmtCalendarDay } from "@/lib/format";

/** "New album January 15" for one on its way, "New album out December 18" for one that is here. */
export const releaseLine = (r: Pick<NewRelease, "ep" | "out" | "date">): string =>
  `New ${r.ep ? "EP" : "album"} ${r.out ? "out " : ""}${fmtCalendarDay(r.date)}`;

/** "Coming Jan 15", where an album's year goes on the shelf of an artist's albums: the month short,
 *  a cover's width having no room for a long one; the month alone where that is all that is known;
 *  the year for one a year off or more. */
export function comingLine(date: string, now = Date.now()): string {
  const [y, m, d] = date.split("-").map(Number);
  const today = new Date(now);
  const months = m ? (y - today.getFullYear()) * 12 + (m - 1 - today.getMonth()) : 12;
  if (months >= 12) return `Coming ${y}`;
  return `Coming ${new Date(y, m - 1, d || 1).toLocaleDateString(undefined, {
    month: "short",
    ...(d ? { day: "numeric" } : {}),
  })}`;
}
