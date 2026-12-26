/**
 * WHY THE PAGE IS DARK (0.17.0, Display on other screens): the page goes black while the streamer
 * sleeps, and while the app or the streamer is out of reach, and a touch says which, in one line
 * beside the TastyTunes mark (display/PageTransport's SleepControls). The app unheard covers the
 * computer asleep, the app quit, its switch for other screens off and an address that changed
 * (the page keeps asking the address it was opened at), so its line says what to check, and for
 * the last to open the address again. A page that failed and waits for the app says the same
 * (display/reload).
 */

/** The line for the app out of reach. */
export const APP_UNREACHABLE =
  "Can't reach TastyTunes. Check that it's running, the computer is awake and Second screen is on, or open its address again.";

/** What the page heard: the app, its connection to the streamer, and this screen's own Wake
 *  (allowed, unlocked, with Presets, playlists and power on; null otherwise). */
export interface DarkFacts {
  heard: boolean;
  connected: boolean;
  wake: "ready" | "unreachable" | null;
}

/** WHETHER THE DARK CLOSES WHAT WAS OPEN over the page (the list, Liner Notes, the Library): the
 *  streamer asleep, by its last word on its power, at once; the app or the streamer out of reach
 *  only once that has lasted (`lost`). A break of a few seconds is dark while it lasts and closes
 *  nothing, whichever line broke: the page's to the app, or the app's own to the streamer (0.20.0). */
export const darkCloses = (f: {
  heard: boolean;
  connected: boolean;
  powered: boolean;
  /** The app or the streamer out of reach a while (LOSS_CLOSES_MS). */
  lost: boolean;
}): boolean => (f.heard && !f.powered) || (!(f.heard && f.connected) && f.lost);

export type DarkCause = "app" | "streamer" | "asleep";

export function whyDark({ heard, connected, wake }: DarkFacts): { cause: DarkCause; line: string } {
  if (!heard) return { cause: "app", line: APP_UNREACHABLE };
  // where this screen has Wake, the line agrees with what its buttons can do
  if (wake === "unreachable")
    return {
      cause: "streamer",
      line: "TastyTunes can't reach the streamer. Wake it with its remote.",
    };
  if (wake === "ready" || connected) return { cause: "asleep", line: "The streamer is asleep." };
  return { cause: "streamer", line: "TastyTunes can't reach the streamer." };
}
