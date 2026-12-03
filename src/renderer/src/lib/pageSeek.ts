import { pageOffer } from "./pageOffer";

/**
 * A SEEK FROM A SECOND SCREEN (0.18.0, Liner Notes' lyrics following along): a lyric line touched
 * on a page goes to where it is sung, as a click on one does in the window, while the app lets the
 * screen steer (display/page offers it through its own seek, display/control seekTo). Elsewhere on
 * a page there is no offer, and the lines are words.
 */
export type PageSeek = (secs: number) => void;

const seek = pageOffer<PageSeek>();

/** The page's offer, or none. */
export const offerSeek = seek.offer;

/** The seek a second screen offers, or null where none is. */
export const useSeekHere = seek.useHere;
