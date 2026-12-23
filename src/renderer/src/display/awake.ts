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
 *  offers no lock to a page on the local network's plain address), not yet (the video waiting for
 *  a tap to start it), or never on this page (a browser that can't play the video: no tap cures
 *  it). */
export type AwakeHow = "lock" | "video" | "waiting" | "unable";

/** What the page says of its hold, in its Settings row (display/awake), only where it isn't holding
 *  with its switch on: waiting for a tap to start, or a browser that can't. Holding, the switch says
 *  it ("On now." beside it said it twice); with the switch off, nothing; and nothing with no hold
 *  wanted (the music stopped): the row is seen only with the panel open, an open panel is someone
 *  at the page, and that takes the hold again, so "off until music plays" was never seen. A
 *  computer sees the wait only after the replay cap trips, and nobody taps one: it says click. */
export const awakeWords = (on: boolean, how: AwakeHow | null, touchScreen = true): string | null =>
  !on
    ? null
    : how === "waiting"
      ? `${touchScreen ? "Tap" : "Click"} the page once to start it.`
      : how === "unable"
        ? "This browser can't keep the screen on. Set the screen to stay on in this device's settings instead."
        : null;

/** The cue on the page itself (display/PageAwake AwakeCue): while the hold waits for a tap and the
 *  music plays, and only on a touch screen. A computer's sleep is its own setting and nobody taps
 *  one (its first click still starts the hold, unasked); a screen with no pointer at all would show
 *  it for as long as the music played. */
export const cueShows = (how: AwakeHow | null, going: boolean, touchScreen: boolean): boolean =>
  how === "waiting" && going && touchScreen;

/** What a refused start of the video means (its play()'s rejection, by name): "not allowed" yet is
 *  the browser wanting a tap first ("touch"); cut short by a pause or a new source is no refusal,
 *  that pause's own event says the rest ("interrupted"); anything else (a browser built without its
 *  codecs, a policy that blocks it) no tap cures ("unable"). */
export const refusal = (name: string | undefined): "touch" | "interrupted" | "unable" =>
  name === "NotAllowedError" ? "touch" : name === "AbortError" ? "interrupted" : "unable";

/** THE VIDEO'S FILE, picked once when it is made (display/useKeepAwake). Where the browser lets the
 *  page call its sound ambient (Safari's navigator.audioSession), a minute, stepped back once near
 *  its end: Safari holds the screen only for a video playing on, never looping or ended. Everywhere
 *  else, two seconds: a Chromium browser makes a video with sound that runs longer than five seconds
 *  a player with the device's whole audio focus (a media notification with a pause button for a
 *  silence, other sound paused, the keyboard's Play key taken), and treats five or less as a passing
 *  sound; its screen is held by any video playing with sound on a page in front, stepping back or
 *  not. `stepBackS`: how long before its end it goes back to its start. */
export const videoFile = (ambient: boolean): { long: boolean; stepBackS: number } =>
  ambient ? { long: true, stepBackS: 1.5 } : { long: false, stepBackS: 1 };

/** How many times a minute a stopped video is played again on its own before it waits for a tap. */
export const REPLAYS_A_MINUTE = 3;

/**
 * WHETHER A STOPPED VIDEO MAY BE PLAYED AGAIN UNASKED (0.18.0): a pause from outside is played
 * through at once (the hold kept), but not without end: where something keeps taking its sound away
 * (an iPad and a Mac passing headphones back and forth, each taking them as the other started), a
 * replay each time made the two fight over them. A few a minute, then it waits for a tap.
 */
export const mayReplay = (times: readonly number[], now: number): boolean =>
  lastMinute(times, now).length < REPLAYS_A_MINUTE;

/** The replays kept with one more made `now`: the last minute's alone. */
export const replayed = (times: readonly number[], now: number): number[] => [
  ...lastMinute(times, now),
  now,
];

const MINUTE_MS = 60_000;
const lastMinute = (times: readonly number[], now: number): number[] =>
  times.filter((t) => now - t < MINUTE_MS);
