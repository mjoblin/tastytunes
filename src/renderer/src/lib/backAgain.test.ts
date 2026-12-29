import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { picturesFrom, SCOUT_MS, WAKE_APART_MS } from "./backAgain";

// its waiting is the window's, so each test has a window of its own
let { isBack, heardFrom, whenBack } = await import("./backAgain");

/** An ask that fails until `answers`, waiting again each time as a view does. */
function waiting(service: "musicbrainz" | "lrclib", answers: () => boolean) {
  let asked = 0;
  let got = false;
  let leave = (): void => {};
  const ask = (): void => {
    asked++;
    if (!answers()) return void (leave = whenBack(service, ask));
    got = true;
    heardFrom(service);
  };
  leave = whenBack(service, ask);
  return { asked: () => asked, got: () => got, leave: () => leave() };
}

let stop: Array<() => void> = [];
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  ({ isBack, heardFrom, whenBack } = await import("./backAgain"));
  stop = [];
});
afterEach(() => {
  for (const s of stop) s();
  vi.useRealTimers();
});

describe("what went unanswered, asked for again once its service answers", () => {
  it("asks one thing at a time of a service that is down, the longest waiting first", () => {
    const all = [0, 1, 2].map(() => waiting("musicbrainz", () => false));
    stop = all.map((a) => a.leave);
    vi.advanceTimersByTime(SCOUT_MS);
    expect(all.map((a) => a.asked())).toEqual([1, 0, 0]);
    vi.advanceTimersByTime(SCOUT_MS * 3);
    expect(all.map((a) => a.asked())).toEqual([2, 1, 1]);
  });

  it("asks for all of it as soon as one is answered", () => {
    let up = false;
    const all = [0, 1, 2, 3].map(() => waiting("musicbrainz", () => up));
    vi.advanceTimersByTime(SCOUT_MS);
    up = true;
    expect(all.some((a) => a.got())).toBe(false);
    vi.advanceTimersByTime(SCOUT_MS);
    expect(all.every((a) => a.got())).toBe(true);
    // and nothing is left asking
    expect(vi.getTimerCount()).toBe(0);
  });

  it("hears an answer someone else had, and one service's says nothing of another's", () => {
    let up = false;
    const notes = waiting("musicbrainz", () => up);
    const words = waiting("lrclib", () => up);
    stop = [words.leave];
    up = true;
    heardFrom("musicbrainz");
    expect([notes.got(), words.got()]).toEqual([true, false]);
  });

  it("never goes round with answers while one thing keeps failing", () => {
    const stuck = waiting("musicbrainz", () => false);
    stop = [stuck.leave];
    for (let i = 0; i < 50; i++) heardFrom("musicbrainz");
    expect(stuck.asked()).toBe(1);
    vi.advanceTimersByTime(WAKE_APART_MS);
    heardFrom("musicbrainz");
    expect(stuck.asked()).toBe(2);
  });

  it("asks for everything at once when the way out is back", () => {
    let up = false;
    const all = [waiting("musicbrainz", () => up), waiting("lrclib", () => up)];
    up = true;
    isBack();
    expect(all.every((a) => a.got())).toBe(true);
  });

  it("keeps one server's pictures apart from another's, by the address behind them", () => {
    expect(picturesFrom("http://192.0.2.7:26125/aa/1/cover.jpg?size=200")).toBe(
      "pictures 192.0.2.7:26125",
    );
    const u = encodeURIComponent("http://192.0.2.7:26125/aa/1/cover.jpg");
    expect(picturesFrom(`tt-art://thumb/card/x?u=${u}`)).toBe("pictures 192.0.2.7:26125");
    expect(picturesFrom(`/api/picture?u=${u}&size=thumb`)).toBe("pictures 192.0.2.7:26125");
    expect(picturesFrom("/art/0123456789abcdef01234567")).toBe("pictures app");
    let asked = 0;
    stop = [
      whenBack("pictures 192.0.2.7:26125", () => asked++),
      whenBack("pictures app", () => asked++),
    ];
    const notes = waiting("musicbrainz", () => false);
    stop.push(notes.leave);
    stop.push(whenBack("library", () => asked++));
    isBack("near");
    expect([asked, notes.asked()]).toEqual([3, 0]);
  });

  it("lets go of what is no longer shown", () => {
    const gone = waiting("musicbrainz", () => false);
    gone.leave();
    expect(vi.getTimerCount()).toBe(0);
    isBack();
    expect(gone.asked()).toBe(0);
  });
});
