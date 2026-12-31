import type { MediaNode } from "@shared/model";
import { pageOffer } from "./pageOffer";

/**
 * AN ALBUM OR A TRACK PLAYED FROM A SECOND SCREEN (0.18.0): the page offers it while the app lets
 * this screen start music (display/page: allowed, with Presets, playlists and power on), and Liner
 * Notes' Play album and Play now read the offer here, so the screen's components never reach into
 * the page's own control (display/control; the mechanism is lib/pageOffer). An album replaces the
 * queue and a track joins it, as in the window. There, and on a page not allowed, there is no
 * offer: null.
 */
export type PagePlay = (of: MediaNode) => Promise<PlayHeard>;

/** What came of a play: the app started it, said no, never answered, or its library (by its name)
 *  is off the network. */
export type PlayHeard = "done" | "refused" | "unheard" | { away: string };

const play = pageOffer<PagePlay>();

/** The page's offer, or none. */
export const offerPlay = play.offer;

/** The play a second screen offers, or null where none is. */
export const usePlayHere = play.useHere;

/** A TRACK ADDED TO THE END OF THE QUEUE FROM ITS PAGE THERE (0.20.0), offered as the play is, under
 *  the same switch. "done" once the queue is seen to have it, "late" when it never is. */
export type PageAdd = (track: MediaNode) => Promise<PlayHeard | "late">;

const add = pageOffer<PageAdd>();
export const offerAdd = add.offer;
export const useAddHere = add.useHere;
