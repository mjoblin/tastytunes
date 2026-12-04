import type { NavEntry } from "@/store";

/**
 * A SIDEWAYS SWIPE OVER THE PAGE'S SCREENS (0.18.0): Liner Notes, the Library and Radio sit over the page
 * on one history (display/PageLiner), and a swipe steps through it as the window's Command-arrows
 * do, a finger moving right going back. It stays among them: back from the first of them
 * closes them, back to the display they opened over, and forward goes only to one of them.
 */

/** Whether a history step is one of the screens over the page. */
export const overPage = (e: NavEntry | undefined): boolean =>
  e?.screen === "liner-notes" || e?.screen === "library" || e?.screen === "radio";

/** What a swipe of `dx` pixels does, given the steps either side of where the screen stands. */
export function swipeStep(
  dx: number,
  back: NavEntry | undefined,
  forward: NavEntry | undefined,
): "back" | "close" | "forward" | null {
  if (dx > 0) return overPage(back) ? "back" : "close";
  if (dx < 0 && overPage(forward)) return "forward";
  return null;
}
