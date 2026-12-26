import { useEffect, useRef, useState } from "react";
import { libraryHeartKey, type DisplayHeartAsk } from "@shared/displayControl";
import type { MediaNode } from "@shared/model";
import { pageOffer } from "./pageOffer";

/**
 * A HEART ON A SECOND SCREEN (0.20.0): what plays, or the album or track Liner Notes shows, made one
 * of the app's favorites or taken off them. The page offers it while the app lets this screen
 * control (display/page), with what the app says is a favorite already; its hearts, in the controls
 * and in Liner Notes alike, read the offer here (the mechanism is lib/pageOffer). In the window,
 * and on a page not allowed, there is no offer: null.
 */
export interface PageHearts {
  /** What plays, by the app's key for it, whether it is a favorite, and the library's copy of its
   *  album that is playing, by its key; null for nothing to heart. */
  playing: { key: string; on: boolean; album: string | null } | null;
  /** The library's favorites, each copy by its key (shared/displayControl libraryHeartKey). */
  library: ReadonlySet<string>;
  /** Made a favorite (`on`) or taken off them; whether the app did it. */
  give(on: boolean, ask: DisplayHeartAsk): Promise<boolean>;
}

const hearts = pageOffer<PageHearts>();

/** The page's offer, or none. */
export const offerHearts = hearts.offer;

/** The hearts a second screen offers, or null where none are. */
export const useHeartsHere = hearts.useHere;

/** What a heart is on: what plays, or an album or a track of the library. */
export type HeartOn = "playing" | MediaNode;

/** Which of the app's hearts it is, whether it is a favorite, and what a tap sends; null where it
 *  can't be one (nothing playing to heart, a track with no artist to be found again by). */
export function heartThere(
  h: PageHearts | null,
  of: HeartOn,
): { key: string; on: boolean; ask: DisplayHeartAsk } | null {
  if (!h) return null;
  if (of === "playing") {
    if (!h.playing) return null;
    const { key, on } = h.playing;
    return { key, on, ask: { playing: key } };
  }
  const { serverUdn: server, id } = of;
  if (!server || (!of.isContainer && !of.artist)) return null;
  const key = libraryHeartKey(server, id);
  return {
    key,
    on: h.library.has(key),
    ask: { kind: of.isContainer ? "album" : "track", server, id },
  };
}

/** How long a tap's own word stands once the app did it, for its line to say the same: it comes with
 *  the answer, so past this the line is right and the tap isn't (another heart of the same music
 *  still lights this copy). */
const TOLD_MS = 1_500;

/** One heart: as it stands, and its tap. A TAP SHOWS AT ONCE (decisions/0007), before the app's
 *  answer, and goes back if the app didn't do it; one at a time, so a double tap is one change. */
export function usePageHeart(of: HeartOn): { on: boolean; press(): void } | null {
  const here = useHeartsHere();
  const it = heartThere(here, of);
  const [tapped, setTapped] = useState<{ key: string; on: boolean } | null>(null);
  const asking = useRef(false);
  const mine = tapped != null && tapped.key === it?.key ? tapped : null;
  // the app's line has caught up: it is the line's word again
  const heard = mine != null && mine.on === it?.on;
  useEffect(() => {
    if (heard) setTapped(null);
  }, [heard]);
  useEffect(() => {
    if (!tapped) return;
    const t = window.setTimeout(() => !asking.current && setTapped(null), TOLD_MS);
    return () => window.clearTimeout(t);
  }, [tapped]);
  if (!here || !it) return null;
  const on = mine?.on ?? it.on;
  return {
    on,
    press() {
      if (asking.current) return;
      asking.current = true;
      setTapped({ key: it.key, on: !on });
      void here.give(!on, it.ask).then((done) => {
        asking.current = false;
        // a new object, so the wait above starts from the answer
        setTapped((was) => (done && was ? { ...was } : null));
      });
    },
  };
}
