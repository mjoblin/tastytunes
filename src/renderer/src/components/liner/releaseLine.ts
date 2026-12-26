import type { NewRelease } from "@shared/model";
import { fmtCalendarDay } from "@/lib/format";

/** "New album January 15" for one on its way, "New album out December 18" for one that is here. */
export const releaseLine = (r: Pick<NewRelease, "ep" | "out" | "date">): string =>
  `New ${r.ep ? "EP" : "album"} ${r.out ? "out " : ""}${fmtCalendarDay(r.date)}`;
