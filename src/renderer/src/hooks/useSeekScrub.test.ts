import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A hook run by hand, there being no DOM here: its state kept by call order, and each effect run
// again (the last one cleaned up first) only when what it depends on changes, as React does.
const h = vi.hoisted(() => {
  type Effect = { deps: unknown[]; clean?: void | (() => void) };
  let cells: unknown[] = [];
  let at = 0;
  let due: (() => void)[] = [];
  return {
    track: "",
    reset: () => void (cells = []),
    run: <T>(hook: () => T): T => {
      at = 0;
      due = [];
      const got = hook();
      for (const effect of due) effect();
      return got;
    },
    useState: (init: unknown) => {
      const i = at++;
      if (!(i in cells)) cells[i] = init;
      const set = (v: unknown): void =>
        void (cells[i] = typeof v === "function" ? (v as (was: unknown) => unknown)(cells[i]) : v);
      return [cells[i], set];
    },
    useEffect: (effect: () => void | (() => void), deps: unknown[]) => {
      const i = at++;
      const was = cells[i] as Effect | undefined;
      if (was?.deps.every((d, n) => Object.is(d, deps[n]))) return;
      due.push(() => {
        was?.clean?.();
        cells[i] = { deps, clean: effect() };
      });
    },
  };
});
vi.mock("react", () => ({ useState: h.useState, useEffect: h.useEffect }));
vi.mock("@/store", () => ({ useStore: () => h.track }));

import { useSeekScrub } from "./useSeekScrub";

const seeks: number[] = [];
/** The bar drawn: drawn again where an effect has just changed what it shows. */
const draw = (position: number, duration = 300): ReturnType<typeof useSeekScrub> => {
  const once = (): ReturnType<typeof useSeekScrub> =>
    h.run(() => useSeekScrub(position, duration, (secs) => void seeks.push(secs)));
  once();
  return once();
};

beforeEach(() => {
  vi.useFakeTimers();
  h.reset();
  h.track = "1|One";
  seeks.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a seek bar let go", () => {
  /** The track playing on for `secs`, the position drawn four times a second. */
  const playOn = (from: number, secs: number): ReturnType<typeof useSeekScrub> => {
    let bar = draw(from);
    for (let t = 0.25; t <= secs; t += 0.25) {
      vi.advanceTimersByTime(250);
      bar = draw(from + t);
    }
    return bar;
  };

  it("holds where it was let go until the streamer's playhead arrives", () => {
    draw(200).slider.onCommit(0.1);
    expect(seeks).toEqual([30]);
    expect(playOn(200, 1).shownPosition).toBe(30);
    expect(draw(31).shownPosition).toBe(31);
    // arrived, so it follows the playhead from there
    expect(draw(40).shownPosition).toBe(40);
  });

  it("shows the playhead again after 3 seconds of a seek the streamer ignored", () => {
    draw(200).slider.onCommit(0.1);
    expect(playOn(200, 2.75).shownPosition).toBe(30);
    expect(playOn(202.75, 0.5).shownPosition).toBe(203.25);
  });
});

describe("a drag on a seek bar", () => {
  it("shows where it is, and seeks there when let go in the same track", () => {
    draw(200).slider.onScrub(0.5);
    draw(201).slider.onScrub(0.9);
    expect(draw(202).shownPosition).toBe(270);
    draw(202).slider.onCommit(0.9);
    expect(seeks).toEqual([270]);
  });

  it("seeks nothing when the track it began in has given way to the next", () => {
    draw(295).slider.onScrub(0.9);
    draw(299).slider.onScrub(0.8);
    h.track = "2|Two";
    draw(1, 240).slider.onScrub(0.7);
    draw(1, 240).slider.onCommit(0.7);
    expect(seeks).toEqual([]);
    expect(draw(2, 240).shownPosition).toBe(2);
    // the next drag is the new track's own
    draw(3, 240).slider.onScrub(0.5);
    draw(3, 240).slider.onCommit(0.5);
    expect(seeks).toEqual([120]);
  });
});
