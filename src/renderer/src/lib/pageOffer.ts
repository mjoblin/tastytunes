import { useSyncExternalStore } from "react";

/**
 * A SECOND SCREEN'S OFFER (0.18.0): something only a page on another screen can do, and only while
 * the app lets it (an album played, a seek), offered by the page (display/page) and read by the
 * screen's components, so they never reach into the page's own control (display/control). In the
 * window, and on a page not allowed, there is no offer: null. One home for the mechanism; each
 * offer is its own module (lib/pageAlbumPlay, lib/pageSeek).
 */
export function pageOffer<T>(): {
  offer(value: T | null): void;
  current(): T | null;
  useHere(): T | null;
} {
  let offered: T | null = null;
  const heard = new Set<() => void>();
  const subscribe = (l: () => void): (() => void) => {
    heard.add(l);
    return () => heard.delete(l);
  };
  const now = (): T | null => offered;
  return {
    current: now,
    offer(value) {
      if (offered === value) return;
      offered = value;
      for (const l of heard) l();
    },
    useHere(): T | null {
      return useSyncExternalStore(subscribe, now, now);
    },
  };
}
