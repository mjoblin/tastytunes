import { useSyncExternalStore } from "react";

/**
 * THE FADER'S RULES (0.18.0-rc.5, display/VolumeFader), apart from the page so they can be tested:
 * where a screen has the room for it, and how a finger's travel along it becomes notches.
 */

/** A screen tall enough for the fader: both iPads, either way up, and a computer's window; not a
 *  phone on its side (about 400 points tall), which keeps the capsule in the row, nor a phone held
 *  upright, which has its own layout. */
export const FADER_ROOM = "(min-height: 600px)";

export function useFaderRoom(): boolean {
  return useSyncExternalStore(
    (l) => {
      const q = window.matchMedia(FADER_ROOM);
      q.addEventListener("change", l);
      return () => q.removeEventListener("change", l);
    },
    () => window.matchMedia(FADER_ROOM).matches,
    // drawn away from a browser (a render to text, the unit tests): no room
    () => false,
  );
}

/** The least travel a notch takes, however low the ceiling and long the fader. */
export const MIN_NOTCH_PX = 2;

/**
 * A finger's travel along the fader, in points up from where it last counted (down is negative), as
 * whole notches and what is left over to count with the next move. The fader's whole length is the
 * whole range, nothing to the ceiling (the volume limit, else 100), so a notch is the length over
 * the ceiling. The level moves with the finger from where it was: a touch never jumps it.
 */
export function faderNotches(
  travel: number,
  length: number,
  ceiling: number,
): { notches: number; rest: number } {
  const per = Math.max(MIN_NOTCH_PX, length / Math.max(1, ceiling));
  const notches = Math.trunc(travel / per);
  return { notches, rest: travel - notches * per };
}
