/**
 * CLOSING THE SCREENS OVER THE PAGE (0.18.0): Liner Notes, the Library, Radio and Search share one host
 * (display/PageLiner), each closed by its X, the close named by what it closes, and by a tap on the
 * wash around its panel too, never one on the panel, its head, Radio's categories and their open
 * list, the bar below, a control, or the queue open over it (which that tap closes). A phone's Library is a panel the screen's whole width
 * (display/SheetPanel), so it has no wash to tap.
 */

/** What a tap inside the host keeps the screen open on (an element within any of these). */
export const SHEET_KEEPS =
  "[data-liner-panel], [data-page-library-panel], [data-page-radio-panel], [data-page-radio-chips], [data-page-search-panel], [data-page-list-panel], [data-page-sheet-bar], [data-page-sheet-queue], header, button, a, input, [role=slider]";

/** Each screen by the name a sentence gives it. */
const NAMES: Record<string, string> = {
  library: "the Library",
  radio: "Radio",
  search: "Search",
  list: "the list",
};
const nameOf = (screen: string): string => NAMES[screen] ?? "Liner Notes";

/** What the page says when the screen over it failed and closed (its boundary, PageLiner): the
 *  window's own words for a surface that failed ("Couldn't show"), by the screen's name. */
export const sheetFailedLine = (screen: string): string => `Couldn't show ${nameOf(screen)}.`;

/** The close's name, by the screen it closes (the list's as its button and its panel say it). */
export const sheetCloseLabel = (screen: string): string =>
  screen === "list" ? "Close the list" : `Close ${nameOf(screen).replace(/^the /, "")}`;
