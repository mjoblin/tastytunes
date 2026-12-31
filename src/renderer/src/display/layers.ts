/**
 * WHAT IS OPEN OVER THE PAGE, ONE HOME (0.18.0, Display on other screens): the page's own layers
 * (the scene panel, the list, the sleep timer's sheet, the volume ring), one at a time, opening one
 * closing another; and the screens over it (Liner Notes, the Library, Radio, Search), which are the store's
 * screen on the window's one history. The list alone opens over a screen too (PageSheetQueue), and
 * where the screens have their bar it is drawn as one of them (PageListScreen) while staying a layer:
 * closing it comes back to what it was opened over, and no step of the history leads to it. Back, the
 * touch rule, the resting screen, the keys and the line above the buttons each ask here whether
 * anything is open, and what. They each spelled it out before (the keys' list without the scene panel, Back's with it), and a new way to leave the page
 * had to know everything that could be open with nothing saying what that was.
 */

export type PageLayer = "panel" | "list" | "sleep" | "volume";
const PAGE_SHEETS = ["liner-notes", "library", "radio", "search"] as const;
export type PageSheet = (typeof PAGE_SHEETS)[number];

/** The layer after `which` is opened or closed: one at a time, a close leaving another alone. */
export const layerAfter = (
  was: PageLayer | null,
  which: PageLayer,
  open: boolean,
): PageLayer | null => (open ? which : was === which ? null : was);

/** Whether a layer is left open with nobody at the screen, as the screens over the page are: the list,
 *  which is one of them where they have their bar, open until it is closed (0.20.0; it closed after a
 *  minute, from when it was only a panel over the display). The others are a choice made and done, and
 *  let go (display/touch HOLD_IDLE_MS). */
export const staysOpen = (layer: PageLayer | null): boolean => layer === "list";

/** Whether a screen of the store is one of those over the page. */
export const isPageSheet = (screen: string): screen is PageSheet =>
  (PAGE_SHEETS as readonly string[]).includes(screen);

export interface PageLayers {
  /** The page's own layer open, or null. */
  layer: PageLayer | null;
  /** The screen over the page, or null. */
  sheet: PageSheet | null;
  /** Anything open over the page. */
  any: boolean;
  /** The arrow keys step tracks: nothing over the page but, as ever, the scene panel. */
  arrowsFree: boolean;
  /** Opens or closes one of the page's layers. */
  setLayer(which: PageLayer, open: boolean): void;
  /** Closes the page's layers (a minute with nobody at the screen, for all but the list; a screen opening over it). */
  closeLayers(): void;
  /** Opens a screen over the page, closing its layers. */
  openSheet(sheet: PageSheet): void;
  /** Closes the screen over the page, and the list over it, back to the display. */
  closeSheet(): void;
  /** Closes everything over the page, back to the display (the screen gone dark). */
  closeAll(): void;
}
