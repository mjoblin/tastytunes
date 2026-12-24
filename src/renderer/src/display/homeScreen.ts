/**
 * THE PAGE AS AN APP OF ITS OWN: added to a tablet's or phone's Home Screen, it opens full screen
 * with no browser around it (display.html, the display server's description). One home for whether
 * it is one now, and whether to say it can be (display/HomeScreenHint).
 */

/** Safari's own word for it, on an iPad or iPhone alone: true opened from the Home Screen, false in
 *  a browser there, and undefined everywhere else. */
const fromHomeScreen = (): boolean | undefined =>
  (navigator as Navigator & { standalone?: boolean }).standalone;

/** Opened from the Home Screen: there is no browser to leave, so full screen has nothing to add. */
export const standalone = (): boolean =>
  typeof window !== "undefined" &&
  (window.matchMedia?.("(display-mode: standalone)").matches === true || fromHomeScreen() === true);

/** Whether to say the page can be added: in an iPad's or iPhone's browser, not yet opened from the
 *  Home Screen. Nowhere else: what another device's Home Screen makes of a page on the local
 *  network's plain address isn't known, and a computer has none. */
export const canJoinHomeScreen = (
  told: boolean | undefined = fromHomeScreen(),
  touches: number = navigator.maxTouchPoints,
): boolean => told === false && touches > 1;
