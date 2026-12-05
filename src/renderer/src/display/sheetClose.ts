/**
 * CLOSING THE SCREENS OVER THE PAGE (0.18.0): Liner Notes, the Library and Radio share one host
 * (display/PageLiner), closed by its X alone, the close named by what it closes (a tap on the wash
 * around Liner Notes' panel had closed it too, till the full-width Library and Radio had none).
 */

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
