import { VOLUME_COUNT_MAX, type DisplayControlAnswer } from "@shared/displayControl";

/**
 * THE VOLUME A FINGER ASKS FOR (0.18.0, the remote's dial and the ring the level opens), the
 * window's slider's recipe (components/playback/VolumeCluster useVolumeSlider) for a ring that steps:
 * ONE ASKED LEVEL, DRAWN AT ONCE. The level the finger has asked for is its own number, the
 * streamer's level as the ask began plus the steps turned since, held between nothing and the
 * volume limit, and the ring draws it as the finger moves; the streamer's report is the faint mark.
 * After the lift it is held until the streamer reports exactly it, or HOLD_MS pass, then the report
 * is drawn again, so the number never steps back while the reports catch up.
 * WHAT IS OWED GOES IN ONE POST. The steps asked for and not yet sent go as one counted step change
 * (up to VOLUME_COUNT_MAX) at most every SEND_MS, the next once the last is answered: steps, never
 * a level, so main's one command path holds the limit as ever (decisions/0017, 0018). A busy
 * answer waits BUSY_MS and sends what is owed as it then stands; any other answer that isn't
 * "done" (nothing to do at the limit, a refusal, no answer) owes no more than went.
 * NO ANSWER IS NEVER TAKEN FOR QUIETER THAN IT MAY BE. A step up the app may have done, its answer
 * lost on the way, counts as done: taken for not done, the finger pushed on for it again and the
 * streamer ended as many steps louder than the ring said. A step down counts as not done. So what
 * is drawn is at or above where the streamer is, until its report says.
 * On Control Bus there is no level to ask from: the steps go as they are turned, nothing drawn in
 * place of the report.
 */

/** The fewest ms between two posts of a turn (the window's slider's throttle). */
export const SEND_MS = 150;
/** The longest the asked level is held after the lift for the streamer to report it. */
export const HOLD_MS = 2_000;
/** How long a busy answer waits before what is owed is sent again. */
export const BUSY_MS = 500;

export interface VolumeAsk {
  /** The level to draw in the report's place: while a finger is down, while steps are owed or on
   *  their way, and after the lift until the streamer reports it or HOLD_MS pass; null otherwise,
   *  and on Control Bus. */
  asked(): number | null;
  /** A finger is on the ring: nothing glides while one is. */
  held(): boolean;
  /** Steps asked for and not yet sent, up when positive. */
  owed(): number;
  /** A finger down on the ring. */
  press(): void;
  /** `n` steps more (a turn's detents, minus or plus, an arrow key), up when positive. A bump with
   *  no finger down is a tap's, its hold starting at once. */
  bump(n: number): void;
  /** The finger lifted: its hold starts. */
  lift(): void;
  /** The streamer's level and the volume limit as the line reports them. */
  report(level: number | null, limit: number | null): void;
  /** Gone: nothing owed, nothing more sent, an answer still on its way forgotten. */
  close(): void;
}

export interface AskDeps {
  /** One counted step change: `count` steps up or down. */
  send(up: boolean, count: number): Promise<DisplayControlAnswer | null>;
  /** Something to draw changed. */
  heard(): void;
  now?(): number;
  /** Run `fn` in `ms`; the answer cancels it. */
  later?(fn: () => void, ms: number): () => void;
}

export function volumeAsk(level: number | null, limit: number | null, deps: AskDeps): VolumeAsk {
  const now = deps.now ?? Date.now;
  const later =
    deps.later ??
    ((fn: () => void, ms: number): (() => void) => {
      const t = setTimeout(fn, ms);
      return () => clearTimeout(t);
    });
  let reported = level;
  let ceiling = limit ?? 100;
  /** An ask under way: from the first press or bump to its release. */
  let active = false;
  let down = false;
  /** The level the ask began from (null on Control Bus). */
  let base: number | null = null;
  /** Steps wanted since the ask began, and steps sent (or on their way), net, up positive. */
  let want = 0;
  let sent = 0;
  let flying = false;
  let lastSent = -Infinity;
  let liftedAt = -Infinity;
  /** Each close starts another life: an answer to a post from an earlier one changes nothing. */
  let life = 0;
  let cancelPump: (() => void) | null = null;
  let cancelHold: (() => void) | null = null;

  const clampWant = (): void => {
    if (base != null) want = Math.max(0, Math.min(ceiling, base + want)) - base;
  };
  const release = (): void => {
    active = false;
    base = null;
    want = sent = 0;
    cancelHold?.();
    cancelHold = null;
    deps.heard();
  };
  /** Let the asked level go once nothing is owed, no finger is down and the streamer reports it
   *  (or the hold ran out). */
  const settle = (): void => {
    if (!active || down || flying || want !== sent) return;
    if (base == null || reported === base + want || now() - liftedAt >= HOLD_MS) {
      release();
      return;
    }
    if (!cancelHold)
      cancelHold = later(
        () => {
          cancelHold = null;
          settle();
        },
        Math.max(0, liftedAt + HOLD_MS - now()),
      );
  };
  const pump = (): void => {
    if (cancelPump || flying) return;
    const owe = want - sent;
    if (owe === 0) {
      settle();
      return;
    }
    const wait = lastSent + SEND_MS - now();
    if (wait > 0) {
      cancelPump = later(() => {
        cancelPump = null;
        pump();
      }, wait);
      return;
    }
    const up = owe > 0;
    const count = Math.min(Math.abs(owe), VOLUME_COUNT_MAX);
    const signed = up ? count : -count;
    const mine = life;
    flying = true;
    sent += signed;
    lastSent = now();
    void deps
      .send(up, count)
      .catch(() => null)
      .then((answer) => {
        if (mine !== life) return;
        flying = false;
        if (answer && "refused" in answer && answer.refused === "busy") {
          // not sent after all: owed again, after the wait
          sent -= signed;
          lastSent = now() + BUSY_MS - SEND_MS;
        } else if (!answer || !("done" in answer)) {
          // not done, or not known to be, and not to be asked again: owed no more than went
          if (answer || !up) sent -= signed;
          want = sent;
        }
        deps.heard();
        pump();
      });
  };
  const start = (): void => {
    if (active) return;
    active = true;
    base = reported;
    want = sent = 0;
  };
  return {
    asked: () => (active && base != null ? base + want : null),
    held: () => down,
    owed: () => want - sent,
    press: () => {
      start();
      down = true;
      deps.heard();
    },
    bump: (n) => {
      if (n === 0) return;
      start();
      want += n;
      clampWant();
      if (!down) liftedAt = now();
      deps.heard();
      pump();
    },
    lift: () => {
      if (!down) return;
      down = false;
      liftedAt = now();
      deps.heard();
      if (!flying && want === sent) settle();
    },
    report: (lvl, lim) => {
      reported = lvl;
      ceiling = lim ?? 100;
      clampWant();
      settle();
    },
    close: () => {
      life++;
      cancelPump?.();
      cancelPump = null;
      flying = false;
      down = false;
      if (active) release();
    },
  };
}
