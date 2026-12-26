import { afterEach, describe, expect, it, vi } from "vitest";
import type { DisplayControlAnswer } from "@shared/displayControl";
import { BUSY_RETRY_MS } from "./control";
import { lineInFront, saidPress } from "./pagePress";

const away: Array<() => void> = [];
/** A screen's line, and what was said on it. */
function line(): { said: string[]; gone(): void } {
  const said: string[] = [];
  const gone = lineInFront((text) => said.push(text));
  away.push(gone);
  return { said, gone };
}
afterEach(() => {
  for (const gone of away.splice(0)) gone();
  vi.useRealTimers();
});
const answers = (answer: DisplayControlAnswer | null) => () => Promise.resolve(answer);
const NO_ANSWER = "TastyTunes didn't answer.";

describe("a press the app didn't do", () => {
  it("says so on the line in front: a screen open over the display, else the display's own", async () => {
    const display = line();
    const search = line();
    await saidPress(answers(null));
    expect([display.said, search.said]).toEqual([[], [NO_ANSWER]]);
    search.gone();
    await saidPress(answers(null));
    expect([display.said, search.said]).toEqual([[NO_ANSWER], [NO_ANSWER]]);
  });

  it("says so where the reader is by the time the answer comes", async () => {
    const display = line();
    const search = line();
    let answer: (a: DisplayControlAnswer | null) => void = () => {};
    const pressed = saidPress(() => new Promise((r) => (answer = r)));
    search.gone();
    answer(null);
    await pressed;
    expect([display.said, search.said]).toEqual([[NO_ANSWER], []]);
  });

  it("is asked once more after a busy answer before it says so", async () => {
    vi.useFakeTimers();
    const display = line();
    const send = vi.fn(answers({ refused: "busy" }));
    const pressed = saidPress(send);
    await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS);
    expect(await pressed).toEqual({ refused: "busy" });
    expect(send).toHaveBeenCalledTimes(2);
    expect(display.said).toEqual(["TastyTunes is busy. Try again in a moment."]);
  });

  it("says nothing for one that was done", async () => {
    const display = line();
    await saidPress(answers({ done: true }));
    expect(display.said).toEqual([]);
  });
});
