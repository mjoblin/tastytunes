/**
 * CLOSING THE SCREENS OVER THE PAGE (0.18.0): Liner Notes, the Library and Radio share one host
 * (display/PageLiner), each closed by its X, the close named by what it closes; and the screens in
 * the panel (Liner Notes, Radio) by a tap on the wash around it too, never one on the panel, its
 * head, Radio's categories and their open list, the bar below or a control. The full-width Library
 * has no wash around it.
 */

/** The screens a tap on the wash around their panel closes, as their X does. */
const WASHED: ReadonlySet<string> = new Set(["liner-notes", "radio"]);
export const closesOnWash = (screen: string): boolean => WASHED.has(screen);

/** What a tap inside the host keeps the screen open on (an element within any of these). */
export const SHEET_KEEPS =
  "[data-liner-panel], [data-page-library], [data-page-radio-panel], [data-page-radio-chips], [data-page-sheet-bar], header, button, a, input, [role=slider]";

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
