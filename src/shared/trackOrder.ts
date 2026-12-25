import { type MediaNode, nameSortKey, trackPosition } from "./model";

/** The orders a library's tracks take from what the library says of them alone. */
export const TRACK_ORDERS = ["title", "artist", "album", "year"] as const;
export type TrackOrder = (typeof TRACK_ORDERS)[number];

/** Nothing said, after everything said. */
const LAST = "\uffff";
/** One collator: a sort of a large library asks hundreds of thousands of times, and localeCompare
 *  finds its own each time. */
const { compare } = new Intl.Collator();

export const byTrackTitle = (a: MediaNode, b: MediaNode): number =>
  compare(a.title, b.title) || compare(a.artist ?? "", b.artist ?? "");

/** An album's own running order, the albums by title (the disc and its place live in
 *  trackPosition). */
const byAlbum = (a: MediaNode, b: MediaNode): number =>
  compare(a.album ?? LAST, b.album ?? LAST) ||
  (trackPosition(a) ?? 0) - (trackPosition(b) ?? 0) ||
  byTrackTitle(a, b);

/** The comparator for an order: one home for the window's Tracks view and a second screen's. */
export function trackComparator(order: TrackOrder): (a: MediaNode, b: MediaNode) => number {
  switch (order) {
    case "artist":
      return (a, b) =>
        compare(nameSortKey(a.artist ?? LAST), nameSortKey(b.artist ?? LAST)) || byAlbum(a, b);
    case "album":
      return byAlbum;
    case "year":
      return (a, b) => compare(b.year ?? "", a.year ?? "") || byAlbum(a, b);
    case "title":
      return byTrackTitle;
  }
}
