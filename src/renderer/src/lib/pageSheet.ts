/**
 * THE TOP OF A SCREEN OVER A SECOND SCREEN'S PAGE (0.18.0): Liner Notes, the Library and Radio open
 * over the page with a close at the top right, 1rem down as the page's own corner buttons stand,
 * so opening one keeps the top line where it was. Each screen's head starts as far down, so its row
 * of 44 px controls (the title, the tabs, the search) sits level with the 44 px close: the heads
 * had started 2rem down, and the close looked high beside them. One home for both, so neither moves
 * alone.
 */

/** The close's place: below the safe area, 1rem down, as the page's corner buttons are. */
export const SHEET_CLOSE_TOP = "top-[calc(env(safe-area-inset-top,0px)+1rem)]";

/** A screen's head on the page: 1rem down too (the safe area is the host's own padding). */
export const SHEET_HEAD_TOP = "pt-4";

/** The gap between a head's controls on the page, across and between its wrapped rows (Liner
 *  Notes, the Library, Radio): 12px both ways, a finger's controls given the air (the window's
 *  toolbars stack theirs closer, Chrome's GAP_BETWEEN). */
export const SHEET_HEAD_GAP = "gap-3";

/** A round button of a head on the page (the Library's and the list's target, and rows or cards). */
export const SHEET_HEAD_DISC =
  "grid h-11 w-11 shrink-0 place-items-center rounded-full bg-panel/70 text-dim ring-1 ring-edge [-webkit-tap-highlight-color:transparent] motion-safe:active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100";

/** The column a screen over the page reads in (Liner Notes, Radio, Search): 820px at most, centered, the
 *  screens' one margin at the left at least (the way back hangs in it) and 2rem at the right. A
 *  phone's is narrower (styles.css). */
export const SHEET_COLUMN =
  "pl-[max(var(--sheet-side),calc((100%_-_820px)/2))] pr-[max(2rem,calc((100%_-_820px)/2))]";
/** Its head's: the column's, with room at the right for the page's close. */
export const SHEET_HEAD_COLUMN =
  "pl-[max(var(--sheet-side),calc((100%_-_820px)/2))] pr-[max(4.5rem,calc((100%_-_820px)/2))]";
/** The Library's column, its head's and its panel's alike (0.20.0): the screen's width less the way
 *  back's margin and the close's, so its covers keep nearly as many to a row, and the wash either
 *  side is still wide enough to tap (display/sheetClose). */
export const SHEET_WIDE_COLUMN = "pl-[var(--sheet-side)] pr-[4.5rem]";

/** A panel's frame on a second screen, one look for them all: a border and a deep shadow
 *  (styles.css page-lift-panel) over a blur, its ground by where it sits. */
const PANEL_FRAME = "rounded-2xl border border-edge backdrop-blur-md page-lift-panel";
/** On a screen's own dark ground (Liner Notes, Radio, Search, the Library, and Liner Notes in the
 *  window): the ground's wash shows through the glass. */
export const PANEL_ON_SHEET = `${PANEL_FRAME} bg-panel/60`;
/** Floating over the display (the list, the sleep timer, the scene panel): nearly solid, so the
 *  cover or a scene doesn't show through. */
export const PANEL_FLOATING = `${PANEL_FRAME} bg-panel/95`;
