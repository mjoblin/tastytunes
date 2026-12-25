import { useEffect, useState } from "react";

/**
 * How long a tap's "on its way" survives without what it asked for landing: a dead stream, a recall
 * that loaded nothing, a preset whose content its server no longer has. ONE number for the window
 * and a second screen alike; what says a recall came to nothing (main/device/recallWatch) is sized
 * inside it.
 */
export const TUNING_WINDOW_MS = 15_000;

/**
 * A TAP'S WAIT, IN ONE HOME (0.19.0; a second screen's four had shared one since 0.18.0, the
 * window's stations and its preset lamp each keeping their own state and timer). A station, a
 * preset, a favorite or a playlist tapped shows it is on its way until what it asked for has
 * landed, since the streamer answers a play at once and starts it seconds later. It gives up after
 * TUNING_WINDOW_MS, counted from the last tap, and stops at once when the ask wasn't done: refused,
 * failed, or never answered.
 */
export function useTapWait<K>(
  /** Whether what was asked for has landed (the station plays, the preset lights). */
  landed: (key: K) => boolean,
): {
  /** What was tapped and is on its way, or null. */
  tapped: K | null;
  /** Marks `key` tapped and sends: whether it was done, after which a refusal has already ended
   *  the wait. */
  tap(key: K, send: () => Promise<boolean>): Promise<boolean>;
} {
  const [waiting, setWaiting] = useState<Tap<K> | null>(null);
  const [wait] = useState(() => new TapWait<K>(setWaiting));
  const hasLanded = waiting != null && landed(waiting.key);
  useEffect(() => {
    if (hasLanded) wait.end();
  }, [hasLanded, waiting, wait]);
  useEffect(() => () => wait.stop(), [wait]);
  return { tapped: waiting?.key ?? null, tap: (key, send) => wait.tap(key, send) };
}

/** One tap, its own object: the same row tapped again waits afresh. */
interface Tap<K> {
  key: K;
}

/** The wait itself, apart from React: the last tap, its clock, and whose answer may end it. */
export class TapWait<K> {
  private last: Tap<K> | null = null;
  private clock: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly changed: (waiting: Tap<K> | null) => void) {}

  async tap(key: K, send: () => Promise<boolean>): Promise<boolean> {
    const asked = { key };
    this.last = asked;
    this.changed(asked);
    clearTimeout(this.clock);
    this.clock = setTimeout(() => this.end(), TUNING_WINDOW_MS);
    const done = await send();
    // a refusal ends its own tap's wait, never a later one's, which is on its way
    if (!done && this.last === asked) this.end();
    return done;
  }

  /** It landed, it was refused, or it never came. */
  end(): void {
    this.stop();
    this.last = null;
    this.changed(null);
  }

  /** The clock alone, for a screen that closes. */
  stop(): void {
    clearTimeout(this.clock);
  }
}
