import { afterEach, describe, expect, it, vi } from "vitest";
import type { DisplayControl, DisplayControlAnswer } from "@shared/displayControl";
import {
  appNow,
  BUSY_RETRY_MS,
  hearControl,
  joined,
  POST_MS,
  pressed,
  pressWord,
  queueHeld,
  seekTo,
  steer,
  wasDone,
} from "./control";
import { sleepBadge, sleepCountdown } from "./sleepTimer";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A fetch that never answers, rejecting only when its signal ends it, as a browser's does. */
const unanswered = (): void => {
  vi.stubGlobal(
    "fetch",
    (_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("Aborted", "AbortError")),
        );
      }),
  );
};

/** The browser's own timeout, on the test's clock. */
const onTestClock = (): void => {
  vi.useFakeTimers();
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    const c = new AbortController();
    setTimeout(() => c.abort(new DOMException("The operation timed out.", "TimeoutError")), ms);
    return c.signal;
  });
};

describe("a control post", () => {
  it("gives up after POST_MS, answering as a post the app never got", async () => {
    onTestClock();
    unanswered();
    let answer: unknown = "pending";
    void steer("next").then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(POST_MS - 1);
    expect(answer).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(answer).toBeNull();
    expect(AbortSignal.timeout).toHaveBeenCalledWith(POST_MS);
  });

  it("a seek that timed out is not done", async () => {
    onTestClock();
    unanswered();
    const answer = seekTo(42);
    await vi.advanceTimersByTimeAsync(POST_MS);
    expect(await answer).toBeNull();
  });

  it("hands back the app's answer when it comes in time", async () => {
    vi.stubGlobal("fetch", () => Promise.resolve(new Response(JSON.stringify({ done: true }))));
    expect(await steer("toggle")).toEqual({ done: true });
  });

  it("was done only when the app says so: a refusal or no answer is not", () => {
    expect(wasDone({ done: true })).toBe(true);
    expect(wasDone({ refused: "nothing" })).toBe(false);
    expect(wasDone({ refused: "busy" })).toBe(false);
    expect(wasDone(null)).toBe(false);
  });
});

const MIN = 60_000;
/** The app's clock as a line goes out. */
const APP = 1_700_000_000_000;
const LINE: DisplayControl = {
  state: "allowed",
  volume: null,
  next: null,
  queue: null,
  presets: null,
  playlists: null,
  wake: null,
  resume: null,
  standby: true,
  sleep: { action: "standby", endOfTrack: true, armed: { firesAt: APP + 10 * MIN } },
};

describe("the app's clock on a screen", () => {
  it("counts the sleep timer by the app's clock on a page whose own is minutes behind", () => {
    // the page's clock says seven minutes earlier than the app's as the line arrives
    const page = APP - 7 * MIN;
    hearControl({ ...LINE, now: APP }, page);
    expect(appNow(page)).toBe(APP);
    // ten minutes left by the app, never the seventeen the page's clock would say
    expect(sleepBadge(APP + 10 * MIN, appNow(page))).toBe("10m");
    expect(sleepCountdown(APP + 10 * MIN, appNow(page + 30_000))).toBe("9:30");
  });

  it("and on one whose own is minutes ahead, which never shows the timer run out early", () => {
    const page = APP + 12 * MIN;
    hearControl({ ...LINE, now: APP }, page);
    expect(sleepBadge(APP + 10 * MIN, appNow(page))).toBe("10m");
    expect(sleepCountdown(APP + 10 * MIN, appNow(page + 9 * MIN))).toBe("1:00");
  });

  it("keeps the last word for a line without the clock", () => {
    hearControl({ ...LINE, now: APP }, APP - 3 * MIN);
    hearControl({ ...LINE }, APP);
    expect(appNow(APP)).toBe(APP + 3 * MIN);
  });

  it("is moved by no line the page makes for itself (its own word that it is asking)", async () => {
    hearControl({ ...LINE, state: "ask", now: APP }, APP - 5 * MIN);
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response(JSON.stringify({ refused: "asking" }))),
    );
    await steer("next");
    expect(appNow(APP)).toBe(APP + 5 * MIN);
  });
});

describe("a press's ask", () => {
  it("asks once more after a busy answer, and no more", async () => {
    vi.useFakeTimers();
    try {
      const answers: Array<DisplayControlAnswer | null> = [{ refused: "busy" }, { done: true }];
      let asked = 0;
      const got = pressed(() => Promise.resolve(answers[asked++] ?? null));
      await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS);
      expect(await got).toEqual({ done: true });
      expect(asked).toBe(2);
      // busy twice: said, not asked a third time
      asked = 0;
      const again = pressed(() => {
        asked++;
        return Promise.resolve({ refused: "busy" } as DisplayControlAnswer);
      });
      await vi.advanceTimersByTimeAsync(BUSY_RETRY_MS);
      expect(pressWord(await again)).toMatch(/busy/);
      expect(asked).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says a busy answer and no answer at all, and nothing for what the line already says", () => {
    expect(pressWord(null)).toBe("TastyTunes didn't answer.");
    expect(pressWord({ refused: "busy" })).toMatch(/busy/);
    expect(pressWord({ done: true })).toBeNull();
    expect(pressWord({ refused: "nothing" })).toBeNull();
    expect(pressWord({ refused: "volume" })).toBeNull();
  });

  it("says what a press did where nothing on the page shows it: the queue saved, or no room for it", () => {
    expect(pressWord({ done: true, saved: "Queue — Jul 24, 7:49 PM" })).toBe(
      "Saved as “Queue — Jul 24, 7:49 PM”",
    );
    expect(pressWord({ refused: "full", why: "There is no room." })).toBe("There is no room.");
  });
});

describe("a track added to the queue", () => {
  const rows = (titles: string[], from = 1): NonNullable<DisplayControl["queue"]> =>
    titles.map((title, i) => ({
      id: from + i,
      title,
      artist: null,
      album: null,
      art: null,
      duration: null,
      playing: false,
      parked: false,
    }));
  const queue = (titles: string[] | null): void =>
    hearControl({
      state: "allowed",
      volume: null,
      next: null,
      queue: titles && rows(titles),
      presets: null,
      playlists: null,
      wake: null,
      resume: null,
      standby: false,
      sleep: null,
    });
  afterEach(() => queue(null));

  it("is there once the app's line shows a row of that name it didn't have", async () => {
    vi.useFakeTimers();
    queue(["Low Water", "High Water"]);
    const had = queueHeld();
    let there: boolean | null = null;
    void joined("Low Water", had).then((is) => (there = is));
    await vi.advanceTimersByTimeAsync(3_000);
    // the copy it had already is not the one added, nor is another track
    expect(there).toBeNull();
    queue(["Low Water", "High Water", "Neap"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(there).toBeNull();
    queue(["Low Water", "High Water", "Neap", "Low Water"]);
    await vi.advanceTimersByTimeAsync(0);
    expect(there).toBe(true);
  });

  it("never came when it isn't seen in time, but for a queue whose end this screen isn't sent", async () => {
    vi.useFakeTimers();
    queue(["High Water"]);
    let there: boolean | null = null;
    void joined("Low Water", queueHeld()).then((is) => (there = is));
    await vi.advanceTimersByTimeAsync(31_000);
    expect(there).toBe(false);
    queue(Array.from({ length: 250 }, (_, i) => `Track ${i}`));
    there = null;
    void joined("Low Water", queueHeld()).then((is) => (there = is));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(there).toBe(true);
  });
});
