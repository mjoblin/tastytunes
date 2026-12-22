import type { NavEntry } from "@/store";
import { isPageSheet } from "./layers";

/**
 * A SIDEWAYS SWIPE OVER THE PAGE'S SCREENS (0.18.0): Liner Notes, the Library and Radio sit over the page
 * on one history (display/PageLiner), and a swipe steps through it as the window's Command-arrows
 * do, a finger moving right going back. It stays among them: back from the first of them
 * closes them, back to the display they opened over, and forward goes only to one of them.
 */

/** Whether a history step is one of the screens over the page (display/layers names them). */
export const overPage = (e: NavEntry | undefined): boolean => e != null && isPageSheet(e.screen);

/** The steps back within the screens over the page before a step back closes them: the history's
 *  own steps among them, newest first (as a swipe back walks them). */
export function stepsWithin(stack: readonly NavEntry[]): number {
  let n = 0;
  for (let i = stack.length - 1; i >= 0 && overPage(stack[i]); i--) n++;
  return n;
}

/** What takes a finger's sideways slide itself, so a swipe never begins on it: a slider, a field, and
 *  anything flipped through by sliding along it (`data-own-slide`: the album's row of covers). */
export const OWN_SLIDE = "[role=slider], input, [data-own-slide]";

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
