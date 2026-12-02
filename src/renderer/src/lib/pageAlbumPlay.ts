import { useSyncExternalStore } from "react";
import type { MediaNode } from "@shared/model";

/**
 * AN ALBUM PLAYED FROM A SECOND SCREEN (0.18.0, the Liner Notes Album tab): the page offers it while
 * the app lets this screen start music (display/page: allowed, with Presets, playlists and power
 * on), and the Album tab's Play and its track rows read the offer here, so the screen's components
 * never reach into the page's own control (display/control). In the window, and on a page not
 * allowed, there is no offer: null.
 */
export type AlbumPlay = (album: MediaNode, from: number | null) => Promise<AlbumPlayHeard>;

/** What came of a play: the app started it, said no, or never answered. */
export type AlbumPlayHeard = "done" | "refused" | "unheard";

let offered: AlbumPlay | null = null;
const heard = new Set<() => void>();

/** The page's offer, or none. */
export function offerAlbumPlay(play: AlbumPlay | null): void {
  if (offered === play) return;
  offered = play;
  for (const l of heard) l();
}

/** The album play a second screen offers, or null where none is. */
export function useAlbumPlayHere(): AlbumPlay | null {
  return useSyncExternalStore(
    (l) => {
      heard.add(l);
      return () => heard.delete(l);
    },
    () => offered,
  );
}
