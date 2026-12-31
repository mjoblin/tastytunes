/**
 * A ROW SLID ASIDE (0.20.0, display/SwipeRow): how far it goes with a finger, and whether it stays,
 * as a list on an iPad does it. The row moves only once a finger is plainly going across; one going
 * along scrolls the list, as ever.
 */

/** How far a row left open stands aside: its button (76px) and the 8px between them. */
export const ASIDE_PX = 84;
export const ASIDE_GAP_PX = 8;
/** How far a finger goes before it is taken as going across or along. */
export const AXIS_PX = 8;
/** A flick's speed, in px a ms: past it, which way it went decides. */
export const FLICK = 0.35;

/** Which way a finger is going, or null while that isn't plain yet. */
export const axisOf = (dx: number, dy: number): "across" | "along" | null =>
  Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_PX
    ? null
    : Math.abs(dx) > Math.abs(dy)
      ? "across"
      : "along";

/** How far aside the row is for a finger `dx` from where it took hold of it, open or shut then:
 *  under the finger, never right of its place, and slower past the button's whole width. */
export function asideAt(dx: number, open: boolean): number {
  const at = (open ? ASIDE_PX : 0) - dx;
  if (at <= 0) return 0;
  return at <= ASIDE_PX ? at : ASIDE_PX + (at - ASIDE_PX) / 3;
}

/** Whether it stays open as the finger lifts, `speed` in px a ms, below zero for the left. */
export const staysOpen = (aside: number, speed: number): boolean =>
  Math.abs(speed) >= FLICK ? speed < 0 : aside > ASIDE_PX / 2;
