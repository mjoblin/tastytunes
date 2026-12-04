import { describe, expect, it } from "vitest";
import type { DisplayControlAnswer } from "@shared/displayControl";
import { BUSY_MS, STEP_DOWN_MS, STEP_UP_MS, volumeSteps } from "./volumeSteps";

/** A route that answers each step when told, and the waits the steps took. */
function rig() {
  const sent: Array<"up" | "down"> = [];
  const waits: number[] = [];
  let answer: ((a: DisplayControlAnswer | null) => void) | null = null;
  const owed: number[] = [];
  const steps = volumeSteps(
    (up) => {
      sent.push(up ? "up" : "down");
      return new Promise((r) => (answer = r));
    },
    (n) => owed.push(n),
    (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  );
  const reply = async (a: DisplayControlAnswer | null): Promise<void> => {
    const r = answer;
    answer = null;
    r?.(a);
    // let the loop run to its next ask
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { steps, sent, waits, owed, reply };
}

describe("the volume ring's steps", () => {
  it("sends what a turn owes one at a time, down faster than up", async () => {
    const { steps, sent, waits, reply } = rig();
    steps.owe(-2);
    await reply({ done: true });
    await reply({ done: true });
    expect(sent).toEqual(["down", "down"]);
    expect(waits).toEqual([STEP_DOWN_MS, STEP_DOWN_MS]);
    expect(steps.owed()).toBe(0);
    steps.owe(1);
    await reply({ done: true });
    expect(waits.at(-1)).toBe(STEP_UP_MS);
  });

  it("waits out a busy answer and asks again; stops at nothing to do (the limit)", async () => {
    const { steps, sent, waits, reply } = rig();
    steps.owe(3);
    await reply({ refused: "busy" });
    expect(waits).toEqual([BUSY_MS]);
    await reply({ done: true });
    await reply({ refused: "nothing" });
    expect(sent).toEqual(["up", "up", "up"]);
    expect(steps.owed()).toBe(0);
  });

  it("forgets a step on its way when the ring closes: nothing goes the other way after", async () => {
    const { steps, sent, reply } = rig();
    steps.owe(-5);
    expect(sent).toEqual(["down"]);
    steps.close();
    // the step sent before the close answers done: it takes nothing off, and nothing more goes
    await reply({ done: true });
    expect(steps.owed()).toBe(0);
    expect(sent).toEqual(["down"]);
    // a new turn after it starts afresh
    steps.owe(1);
    expect(sent).toEqual(["down", "up"]);
  });
});
