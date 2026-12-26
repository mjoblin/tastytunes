import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { MediaNode } from "@shared/model";
import type { TrackOrder } from "@shared/trackOrder";
import { useReadyIndexSig } from "@/hooks/useIndexPools";
import { pageShelves } from "@/lib/pageLibrary";
import { PageTracks, type TracksHeld } from "./pageTracks";

/** The page's one list, kept while the page lives: returned to, it is where it was. */
let list: PageTracks | null = null;
const theList = (): PageTracks | null => {
  const shelves = pageShelves();
  return shelves ? (list ??= new PageTracks(shelves.reads.libraryTracks)) : null;
};

/** The typing pauses this long before its words are asked for. */
const TYPED_MS = 150;
const AGAIN_MS = 3_000;
const unheard = (): (() => void) => () => {};
const none = (): null => null;

/** The list, turned to these words and this order while `on`; null until its first stretch is in.
 *  `at` a place's track, null while its stretch is on its way; `need` asks for that stretch. */
export function usePageTracks(
  find: string,
  order: TrackOrder,
  on: boolean,
): { held: TracksHeld | null; at(i: number): MediaNode | null; need(i: number): Promise<void> } {
  const tracks = theList();
  const now = tracks?.now ?? none;
  const held = useSyncExternalStore(tracks?.subscribe ?? unheard, now, now);
  const sig = useReadyIndexSig();
  const words = find.trim();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!on || !tracks) return;
    let stale = false;
    const ask = (): void => {
      tracks.show(sig, words, order).catch(() => {
        if (!stale) t = setTimeout(() => setAttempt((n) => n + 1), AGAIN_MS);
      });
    };
    let t: ReturnType<typeof setTimeout> | undefined;
    if (words) t = setTimeout(ask, TYPED_MS);
    else ask();
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [on, tracks, sig, words, order, attempt]);
  const at = useCallback((i: number) => tracks?.at(i) ?? null, [tracks]);
  const need = useCallback((i: number) => tracks?.need(i) ?? Promise.resolve(), [tracks]);
  return { held, at, need };
}

/** Where a track is in an order of the whole list: null until it is known, -1 when it isn't there. */
export function useTrackPlace(track: MediaNode | null, order: TrackOrder): number | null {
  const sig = useReadyIndexSig();
  const udn = track?.serverUdn;
  const id = track?.id;
  const key = udn && id ? `${sig}\n${order}\n${udn}\n${id}` : null;
  const [found, setFound] = useState<{ key: string; at: number } | null>(null);
  useEffect(() => {
    if (!key || !udn || !id) return;
    let stale = false;
    const say = (at: number | null): void => {
      if (!stale) setFound({ key, at: at ?? -1 });
    };
    pageShelves()
      ?.reads.libraryTrackPlace(order, { serverUdn: udn, id })
      .then(say, () => say(null));
    return () => {
      stale = true;
    };
  }, [key, order, udn, id]);
  return key && found?.key === key ? found.at : null;
}
