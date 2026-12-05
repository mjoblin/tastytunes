/**
 * A SECOND SCREEN KEPT ON WHILE THE MUSIC PLAYS (0.18.0): a tablet showing what plays shouldn't
 * dim and lock in the middle of an album. The page holds its screen on while the music is going,
 * and for the two minutes after it stops (display/rest); once the page rests, or the streamer
 * sleeps and the page goes dark, it lets go, so a tablet left on can still sleep. A switch in the
 * page's Settings turns it off for this screen (a tablet on its battery), on by default. A browser
 * lets go of a hidden page's hold itself; it is taken again on return (display/useKeepAwake).
 */
export const holdsAwake = (f: {
  /** This screen's switch. */
  on: boolean;
  /** The page resting (the music stopped a while, nobody at it). */
  resting: boolean;
  /** The page dark (the streamer asleep, or the app lost). */
  dark: boolean;
}): boolean => f.on && !f.resting && !f.dark;

/** How the screen is held on: the browser's own lock, a silent video playing (a browser that
 *  offers no lock to a page on the local network's plain address), or not yet (the video waiting
 *  for a tap to start it). */
export type AwakeHow = "lock" | "video" | "waiting";

/** What the page says of its hold, in its Settings row (display/awake), only where it isn't holding
 *  with its switch on: waiting for a tap to start, or off until the music plays. Holding, the
 *  switch says it ("On now." beside it said it twice); with the switch off, nothing. */
export const awakeWords = (on: boolean, how: AwakeHow | null): string | null =>
  !on || how === "lock" || how === "video"
    ? null
    : how === "waiting"
      ? "Tap the page once to start it."
      : "Off until music plays.";

/** How many times a minute a stopped video is played again on its own before it waits for a tap. */
export const REPLAYS_A_MINUTE = 3;

/**
 * WHETHER A STOPPED VIDEO MAY BE PLAYED AGAIN UNASKED (0.18.0): a pause from outside is played
 * through at once (the hold kept), but not without end: where something keeps taking its sound away
 * (an iPad and a Mac passing headphones back and forth, each taking them as the other started), a
 * replay each time made the two fight over them. A few a minute, then it waits for a tap.
 */
export const mayReplay = (times: readonly number[], now: number): boolean =>
  times.filter((t) => now - t < 60_000).length < REPLAYS_A_MINUTE;
