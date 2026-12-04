/**
 * CLOSING THE SCREENS OVER THE PAGE (0.18.0): Liner Notes, the Library and Radio share one host
 * (display/PageLiner), its close named by what it closes, and a tap on the wash around a panel
 * closing it, never one on a panel, its header or a control.
 */

/** What a tap inside the host keeps the screen open on (an element within any of these). */
export const SHEET_KEEPS =
  "[data-liner-panel], [data-page-library], [data-page-radio], header, button, a, input, [role=slider]";

/** What the page says when the screen over it failed and closed (its boundary, PageLiner): the
 *  window's own words for a surface that failed ("Couldn't show"), by the screen's name. */
export function sheetFailedLine(screen: string): string {
  return screen === "library"
    ? "Couldn't show the Library."
    : screen === "radio"
      ? "Couldn't show Radio."
      : "Couldn't show Liner Notes.";
}

/** The close's name, by the screen it closes. */
export function sheetCloseLabel(screen: string): string {
  return screen === "library"
    ? "Close Library"
    : screen === "radio"
      ? "Close Radio"
      : "Close Liner Notes";
}
