import { cx } from "@/lib/format";
import { EARLIER } from "./albumOrder";

/**
 * WHERE AN ORDER'S KNOWN PART ENDS (0.18.0): in Recently added, the albums the app knows arrived
 * lately first, then a quiet heading, then the rest by title (or the artists by name). Where a
 * server dates nothing, the app knows only what arrived since it first saw the server, and the
 * order read as a filter with every other album after it; the heading says where what it knows
 * ends. The sorts by what was measured or played end the same way, each in its own words
 * (albumOrder knownPart). The Library's albums and artists, in the window and on a second screen
 * alike (shared/recentlyAdded knownEnd).
 */
export function SortBreak({
  of,
  words = of === "albums" ? EARLIER : "Earlier, by name",
  className,
  style,
}: {
  of: "albums" | "artists";
  /** What the rest is, and its order. */
  words?: string;
  className?: string;
  style?: React.CSSProperties;
}): React.JSX.Element {
  return (
    <div
      data-sort-break={of}
      className={cx("microlabel text-dim pt-3 pb-2.5", className)}
      style={style}
    >
      {words}
    </div>
  );
}

/** The heading's height above a row, for a windowed grid's first guess (then measured). */
export const SORT_BREAK_H = 40;
