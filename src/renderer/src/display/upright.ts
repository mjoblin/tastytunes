import { useSyncExternalStore } from "react";

/** An upright phone (styles.css's upright phone, the same query): the remote layout's place, and
 *  where the buttons under the transport share one row (display/PageTransport). */
export const UPRIGHT = "(max-width: 520px) and (orientation: portrait)";
/** A phone either way up: the page's phone rules' width, or a height with no room to spare. */
const PHONE = "(max-width: 520px), (orientation: landscape) and (max-height: 500px)";

/** Whether the page matches a media query, as it turns. */
export const useQuery = (query: string): boolean =>
  useSyncExternalStore(
    (l) => {
      const q = window.matchMedia(query);
      q.addEventListener("change", l);
      return () => q.removeEventListener("change", l);
    },
    () => window.matchMedia(query).matches,
    // drawn away from a browser (a render to text, the unit tests): not a phone
    () => false,
  );

export const useUpright = (): boolean => useQuery(UPRIGHT);

/** For what a phone lays out in another order, not only smaller: a screen's second row of controls
 *  scrolls with its list there, with no room to keep it in sight (display/PageReleases). */
export const usePhone = (): boolean => useQuery(PHONE);
