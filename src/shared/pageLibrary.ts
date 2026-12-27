import type { LibraryFound } from "./libraryFind";
import type { MediaIndexPools, MediaNode } from "./model";
import type { TrackOrder } from "./trackOrder";

/**
 * A SECOND SCREEN'S LIBRARY, ASKED A PIECE AT A TIME (0.20.0). The window holds every library whole;
 * a page was sent the same, and its tracks are nine tenths of it: a large library made an iPad wait
 * at each opening for tracks it never showed. A page now gets the albums and the artists, and asks
 * for tracks as it comes to them: an album's when it opens, a stretch of the Tracks view as it
 * scrolls, what a search finds. Main answers each from the libraries it holds (media/pageLibrary), by
 * the rules the window goes by, so the two never disagree.
 */
export interface PageLibraryApi {
  /** Every library's albums and artists. */
  libraryShelf(): Promise<LibraryShelf[]>;
  /** Every track on an album of one of these titles, whichever album of the title it is on: all
   *  that the rules which find a copy, its tracks and the plays of each read (shared/model
   *  albumTracksOf). */
  libraryTitleTracks(titles: string[]): Promise<TitleTracks[]>;
  /** A stretch of every track, in an order, narrowed by words. */
  libraryTracks(ask: TracksAsk): Promise<TracksPage>;
  /** Where a track is among them all in an order, counted from 0; null when it isn't there. */
  libraryTrackPlace(order: TrackOrder, track: TrackId): Promise<number | null>;
  /** What typed words find, the closest first (shared/libraryFind). */
  libraryFind(typed: string, max?: number | null): Promise<LibraryFound>;
}

/** A library with its tracks left out: its albums say what a list says of their tracks (`copy`:
 *  how many, how long, and in what format where another copy is told from it by that). */
export type LibraryShelf = Omit<MediaIndexPools, "tracks"> & {
  /** The id its status goes to a page by (main's displayIndexes): which library is away. Not on the
   *  window's own pools, whose statuses go by the server itself. */
  statusId?: string;
};

/** One library's tracks of the titles asked for. */
export interface TitleTracks {
  udn: string;
  tracks: MediaNode[];
}

/** A track by its library and its id there. */
export interface TrackId {
  serverUdn: string;
  id: string;
}

export interface TracksAsk {
  /** Words to narrow by, each somewhere in the title, the artist, the album or the year. */
  find: string;
  order: TrackOrder;
  from: number;
  count: number;
}
/** The most tracks one ask is answered with. */
export const TRACKS_ASK_MAX = 500;

export interface TracksPage {
  /** The library's tracks, and how many of them the words match. */
  all: number;
  total: number;
  tracks: MediaNode[];
  /** Each letter's first track, for the letters down the side; none in an order they don't follow. */
  letters: Array<[string, number]> | null;
}
