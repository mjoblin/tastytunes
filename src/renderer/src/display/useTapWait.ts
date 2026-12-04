import { useEffect, useState } from "react";
import type { DisplayControlAnswer } from "@shared/displayControl";
import { wasDone } from "./control";

/**
 * A TAP'S WAIT ON A SECOND SCREEN (0.18.0): a row tapped (a playlist, a preset, a favorite, a
 * station) shows it is on its way until what it asked for has landed, gives up after a while (a
 * dead stream, a recall that loaded nothing), and stops at once on an answer that isn't "done" (a
 * refusal, or no answer at all). One home for the page's four, which each wrote it out with its own
 * state and timer. How long it waits is the caller's: Radio's station the window's one number
 * (hooks/useStationTuning TUNING_WINDOW_MS), the list's rows ROW_TAP_WAIT_MS.
 */
export function useTapWait<K>(
  /** Whether what was asked for has landed (the station plays, the preset lights). */
  landed: (key: K) => boolean,
  waitMs: number,
): {
  /** What was tapped and is on its way, or null. */
  tapped: K | null;
  /** Marks `key` tapped and sends: its answer, after which a refusal has already ended the wait. */
  tap(
    key: K,
    send: () => Promise<DisplayControlAnswer | null>,
  ): Promise<DisplayControlAnswer | null>;
} {
  const [tapped, setTapped] = useState<K | null>(null);
  const hasLanded = tapped != null && landed(tapped);
  useEffect(() => {
    if (tapped == null) return;
    if (hasLanded) {
      setTapped(null);
      return;
    }
    const t = setTimeout(() => setTapped(null), waitMs);
    return () => clearTimeout(t);
  }, [tapped, hasLanded, waitMs]);
  const tap = (
    key: K,
    send: () => Promise<DisplayControlAnswer | null>,
  ): Promise<DisplayControlAnswer | null> => {
    setTapped(key);
    return send().then((answer) => {
      setTapped((waiting) => waitingAfter(waiting, key, wasDone(answer)));
      return answer;
    });
  };
  return { tapped, tap };
}

/** What is still waiting once a tap's answer comes: a refusal ends its own tap's wait, never a
 *  later one's (a second preset tapped before the first was refused kept spinning no longer, though
 *  it was on its way). */
export const waitingAfter = <K>(waiting: K | null, key: K, done: boolean): K | null =>
  done || waiting !== key ? waiting : null;

/** How long a tapped row of the list (a playlist, a preset, a favorite) shows it is on its way
 *  before giving up: the dead recall's clock (main/device/recallWatch DEAD_RECALL_MS), counted
 *  from the tap. The window's rows wait its one number, TUNING_WINDOW_MS (15 s); the page's moving
 *  to it would change how long they wait, so it is not part of the one home. */
export const ROW_TAP_WAIT_MS = 8_000;
