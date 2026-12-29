/** The name a Liner Notes tab is headed by (the track's, the album's, the artist's): one size for
 *  all three, so a tab's title reads as the same rank wherever you turn. */
export const LINER_TITLE =
  "font-display font-bold text-[34px] leading-[1.05] tracking-tight text-balance";

/** A tab's head as the Album tab lays it out: its picture in a column of its own (250 px at most)
 *  and what is said of it beside, where the window has room; stacked where it hasn't. The Album
 *  tab's cover and the Artist tab's picture alike, so the two are one size. */
export const LINER_LEAF =
  "grid gap-5 @min-[44rem]:grid-cols-[minmax(0,250px)_minmax(0,1fr)] items-start [&_p]:max-w-[660px]";

/** How wide a tab's written text runs in a panel dragged wider: no line longer than at the panel's
 *  own default, and beside a picture (LINER_LEAF) shorter still. */
export const TEXT_MEASURE = "[&_p]:max-w-[776px]";

/** The picture in that column: square, its corners and its shadow the album's sleeve's, lifted
 *  further on a second screen (styles.css, page-lift). */
export const LINER_SLEEVE =
  "relative aspect-square rounded-xl overflow-hidden ring-1 ring-edge2 shadow-[0_16px_40px_rgb(0_0_0/0.4)] page-lift-sleeve bg-raised";
