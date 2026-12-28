import type { MediaNode } from "@shared/model";
import { pageOffer } from "./pageOffer";

/**
 * AN ALBUM PLAYED FROM A SECOND SCREEN (0.18.0, the Liner Notes Album tab): the page offers it while
 * the app lets this screen start music (display/page: allowed, with Presets, playlists and power
 * on), and the Album tab's Play and the Track tab's read the offer here, so the screen's components
 * never reach into the page's own control (display/control; the mechanism is lib/pageOffer). In
 * the window, and on a page not allowed, there is no offer: null.
 */
export type AlbumPlay = (album: MediaNode, from: number | null) => Promise<AlbumPlayHeard>;

/** What came of a play: the app started it, said no, never answered, or the album's library (by its
 *  name) is off the network. */
export type AlbumPlayHeard = "done" | "refused" | "unheard" | { away: string };

const albumPlay = pageOffer<AlbumPlay>();

/** The page's offer, or none. */
export const offerAlbumPlay = albumPlay.offer;

/** The album play a second screen offers, or null where none is. */
export const useAlbumPlayHere = albumPlay.useHere;
