/**
 * CLOSING THE SCREENS OVER THE PAGE (0.18.0): Liner Notes, the Library, Radio and Search share one host
 * (display/PageLiner), each closed by its X, the close named by what it closes; and the screens in
 * the panel (Liner Notes, Radio, Search) by a tap on the wash around it too, never one on the panel, its
 * head, Radio's categories and their open list, the bar below or a control. The full-width Library
 * has no wash around it.
 */

/** The screens a tap on the wash around their panel closes, as their X does. */
const WASHED: ReadonlySet<string> = new Set(["liner-notes", "radio", "search"]);
export const closesOnWash = (screen: string): boolean => WASHED.has(screen);

/** What a tap inside the host keeps the screen open on (an element within any of these). */
export const SHEET_KEEPS =
  "[data-liner-panel], [data-page-library], [data-page-radio-panel], [data-page-radio-chips], [data-page-search-panel], [data-page-sheet-bar], header, button, a, input, [role=slider]";

/** Each screen by the name a sentence gives it. */
const NAMES: Record<string, string> = {
  library: "the Library",
  radio: "Radio",
  search: "Search",
};
const nameOf = (screen: string): string => NAMES[screen] ?? "Liner Notes";

/** What the page says when the screen over it failed and closed (its boundary, PageLiner): the
 *  window's own words for a surface that failed ("Couldn't show"), by the screen's name. */
export const sheetFailedLine = (screen: string): string => `Couldn't show ${nameOf(screen)}.`;

/** The close's name, by the screen it closes. */
export const sheetCloseLabel = (screen: string): string =>
  `Close ${nameOf(screen).replace(/^the /, "")}`;
