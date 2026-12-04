import type { DisplayControlAnswer } from "@shared/displayControl";

/**
 * THE VOLUME RING'S STEPS (0.18.0, display/VolumeRing): a turn owes a step for each stretch of
 * travel, and they go out one at a time, each once the one before was answered. At the route's own
 * budget for volume steps (displayServer: 8 a second down, 4 up, their own, so a turn never takes
 * Pause's place); a busy answer waits and asks again; any other answer that isn't "done" (nothing to
 * do at the volume limit, a refusal) ends the turn. EACH CLOSE STARTS ANOTHER TURN, and an answer
 * to a step sent in an earlier one changes nothing: closed with a step on its way, its "done" once
 * took one off what was owed, nothing, and one step the other way went out after the ring had gone.
 */

export const STEP_DOWN_MS = 125;
export const STEP_UP_MS = 250;
export const BUSY_MS = 500;

export interface VolumeSteps {
  /** The steps owed now: up when positive. */
  owed(): number;
  /** Owe this many from now on, and send them. */
  owe(n: number): void;
  /** The ring closed or went: nothing owed, and the step on its way forgotten. */
  close(): void;
}

export function volumeSteps(
  ask: (up: boolean) => Promise<DisplayControlAnswer | null>,
  heard: (owed: number) => void,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): VolumeSteps {
  let owed = 0;
  let sending = false;
  let turn = 0;
  const set = (n: number): void => {
    owed = n;
    heard(n);
  };
  const send = async (): Promise<void> => {
    if (sending) return;
    sending = true;
    const mine = turn;
    try {
      while (owed !== 0 && turn === mine) {
        const up = owed > 0;
        const answer = await ask(up);
        if (turn !== mine) break;
        if (answer && "done" in answer) {
          set(owed - (up ? 1 : -1));
          await wait(up ? STEP_UP_MS : STEP_DOWN_MS);
        } else if (answer && "refused" in answer && answer.refused === "busy") {
          await wait(BUSY_MS);
        } else {
          set(0);
        }
      }
    } finally {
      if (turn === mine) sending = false;
    }
  };
  return {
    owed: () => owed,
    owe: (n) => {
      set(n);
      void send();
    },
    close: () => {
      turn++;
      sending = false;
      set(0);
    },
  };
}
