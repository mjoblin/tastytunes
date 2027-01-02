import { nameSortKey, type AppSettings, type MediaNode } from "@shared/model";

/** Sorts after every name. */
const LAST = "\uffff";

/**
 * A LISTING IN THE ORDER IT IS SHOWN, one home (0.20.0): the page of a server's folder, and what its
 * Play queues (useLibraryPlay folder), so a folder sorted by title plays by title. The sort is shared
 * by albums and loose tracks; what an item doesn't say falls back to its title, so folders stay sane.
 */
export function inListingOrder(
  list: MediaNode[],
  sort: AppSettings["librarySort"],
  reversed: boolean,
): MediaNode[] {
  const sorted =
    sort === "server"
      ? list
      : [...list].sort((a, b) => {
          if (sort === "artist")
            return (
              nameSortKey(a.artist ?? LAST).localeCompare(nameSortKey(b.artist ?? LAST)) ||
              a.title.localeCompare(b.title)
            );
          if (sort === "year")
            return (b.year ?? "").localeCompare(a.year ?? "") || a.title.localeCompare(b.title);
          return a.title.localeCompare(b.title);
        });
  return reversed ? [...sorted].reverse() : sorted;
}
