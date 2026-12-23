import { useSyncExternalStore } from "react";

/** An upright phone (styles.css's upright phone, the same query): the remote layout's place, and
 *  where the buttons under the transport share one row (display/PageTransport). */
export const UPRIGHT = "(max-width: 520px) and (orientation: portrait)";

export function useUpright(): boolean {
  return useSyncExternalStore(
    (l) => {
      const q = window.matchMedia(UPRIGHT);
      q.addEventListener("change", l);
      return () => q.removeEventListener("change", l);
    },
    () => window.matchMedia(UPRIGHT).matches,
    // drawn away from a browser (a render to text, the unit tests): not a phone
    () => false,
  );
}
