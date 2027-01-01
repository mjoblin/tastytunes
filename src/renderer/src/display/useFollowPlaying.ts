import { useCallback, useEffect, useRef } from "react";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { inView, scrollToTop } from "@/lib/scroll";
import { whileTouched } from "./sheetUse";
import { HOLD_IDLE_MS, onTouches, scrollsItself } from "./touch";

/**
 * THE QUEUE LEFT ALONE FOLLOWS WHAT PLAYS (0.20.0): it stays open until it is closed, so the playing
 * track went out of sight as the evening went on. HOLD_IDLE_MS after the last touch the list comes back
 * to it, if it is out of sight, and from then on at each new track, at the top with what comes next
 * below, as it opens. Never while someone is at it, nor with a row held. Its own gliding is no sign of
 * anyone there, so a screen left on it still rests (display/sheetUse).
 */
export function useFollowPlaying(
  /** The playing row's element. */
  row: React.RefObject<HTMLElement | null>,
  /** The playing track's id; the queue's own place in it where something else plays. */
  playing: number | null,
  /** The room over it at the top. */
  pad: number,
): void {
  const still = useReducedMotion();
  const alone = useRef(false);
  const follow = useCallback(
    (always: boolean): void => {
      const el = row.current;
      if (!el || el.closest("[data-ordering]") || (!always && inView(el))) return;
      scrollsItself();
      scrollToTop(el, pad, still ? "auto" : "smooth");
    },
    [row, pad, still],
  );
  useEffect(
    () =>
      whileTouched(
        (there) => {
          alone.current = !there;
          if (!there) follow(false);
        },
        onTouches,
        HOLD_IDLE_MS,
      ),
    [follow],
  );
  useEffect(() => {
    if (alone.current) follow(true);
  }, [playing, follow]);
}
