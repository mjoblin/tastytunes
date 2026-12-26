import { useEffect, useState } from "react";
import { playKey, type RecentTrack } from "@shared/model";
import { tt } from "@/api";
import { useStore } from "@/store";

/** A failed ask is made again after this long. */
const AGAIN_MS = 3_000;

/**
 * THE RECENT LIST ON A SECOND SCREEN (0.20.0, display/PageSearch): asked of the app where it lets this
 * screen have the plays (display/pageSettings listeningAllowedHere), and again as the music moves on,
 * since each new play is a line of it. Null where the screen may not have it, or until it is in.
 */
export function usePageRecents(): RecentTrack[] | null {
  const allowed = useStore((s) => s.settings.listeningRecord && s.settings.showListeningHistory);
  const playing = useStore((s) => {
    const md = s.playState?.metadata;
    return md ? `${md.station ?? ""}|${playKey(md.title, md.artist, md.album)}` : "";
  });
  const [got, setGot] = useState<RecentTrack[] | null>(null);
  useEffect(() => {
    if (!allowed) return setGot(null);
    let stale = false;
    let t: ReturnType<typeof setTimeout>;
    const ask = (): void => {
      tt.getRecents().then(
        (list) => {
          if (!stale) setGot(list);
        },
        () => {
          if (!stale) t = setTimeout(ask, AGAIN_MS);
        },
      );
    };
    ask();
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [allowed, playing]);
  return got;
}
