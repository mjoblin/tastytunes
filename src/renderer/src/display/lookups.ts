/**
 * A SECOND SCREEN'S LOOKUPS TAKE THEIR TURN (0.20.0). A browser asks one address at most six things at
 * a time, the live channel one of them, and the rest wait in line. The reads that may ask the internet
 * (shared/pageReads, "counted") can each be out for seconds, MusicBrainz answering one a second, and a
 * Library with forty albums without a cover asked for all forty at once: an album opened from it had no
 * tracks and no Play until they were through, and a button pressed waited behind them too. So few of
 * them are out at a time, and what the app answers from what it holds, the pictures and the buttons
 * always have a way through. THE LAST ASKED GOES FIRST: it is for what the screen shows now, and the
 * covers of a list left behind can wait.
 */
export const LOOKUPS_AT_ONCE = 3;

let out = 0;
const waiting: Array<() => void> = [];

/** `ask`, once there is a place for it; its place is the next one's when it ends, however it does. */
export async function inTurn<T>(ask: () => Promise<T>): Promise<T> {
  if (out < LOOKUPS_AT_ONCE) out++;
  else await new Promise<void>((go) => waiting.push(go));
  try {
    return await ask();
  } finally {
    const next = waiting.pop();
    if (next) next();
    else out--;
  }
}
