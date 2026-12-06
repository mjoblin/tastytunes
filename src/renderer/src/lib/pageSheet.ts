import { createContext } from "react";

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

/** THE START OF A SCREEN'S HEAD OVER THE PAGE (0.18.0): what the page puts before the screen's title
 *  (the back button, display/PageLiner SheetBack), the screens reading it from here so the window's
 *  own screens never import the page's. Nothing in the window. */
export const SheetHeadStart = createContext<React.ReactNode>(null);
