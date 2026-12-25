import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TapWait, TUNING_WINDOW_MS } from "./useTapWait";

describe("a tap's wait", () => {
  let waiting: string | null;
  let wait: TapWait<string>;
  const sent = (done: boolean) => () => Promise.resolve(done);

  beforeEach(() => {
    vi.useFakeTimers();
    waiting = null;
    wait = new TapWait<string>((w) => {
      waiting = w?.key ?? null;
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stands from the tap, through a done answer, until it lands", async () => {
    const answered = wait.tap("harbour", sent(true));
    expect(waiting).toBe("harbour");
    expect(await answered).toBe(true);
    expect(waiting).toBe("harbour");
    wait.end();
    expect(waiting).toBeNull();
  });

  it("gives up after the one wait when nothing lands, counted from the last tap", async () => {
    await wait.tap("harbour", sent(true));
    vi.advanceTimersByTime(TUNING_WINDOW_MS - 1);
    expect(waiting).toBe("harbour");
    // the same row tapped again waits afresh
    await wait.tap("harbour", sent(true));
    vi.advanceTimersByTime(TUNING_WINDOW_MS - 1);
    expect(waiting).toBe("harbour");
    vi.advanceTimersByTime(1);
    expect(waiting).toBeNull();
  });

  it("ends on its own refusal, never a later tap's, and stands on a done", async () => {
    expect(await wait.tap("harbour", sent(false))).toBe(false);
    expect(waiting).toBeNull();
    // the first refused while the second is on its way: the second waits on
    let refuse = (_done: boolean): void => {};
    const first = wait.tap("harbour", () => new Promise<boolean>((r) => (refuse = r)));
    await wait.tap("night signal", sent(true));
    refuse(false);
    await first;
    expect(waiting).toBe("night signal");
  });

  it("says nothing more once its screen has closed", async () => {
    await wait.tap("harbour", sent(true));
    wait.stop();
    waiting = "untouched";
    vi.advanceTimersByTime(TUNING_WINDOW_MS);
    expect(waiting).toBe("untouched");
  });
});
