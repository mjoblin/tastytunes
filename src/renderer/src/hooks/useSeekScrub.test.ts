import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hookOf } from "@/lib/__fixtures__/hookRuntime";

vi.mock("react", async () => (await import("@/lib/__fixtures__/hookRuntime")).fakeReact);
const app = vi.hoisted(() => ({ track: "" }));
vi.mock("@/store", () => ({ useStore: () => app.track }));

import { useSeekScrub } from "./useSeekScrub";

const seeks: number[] = [];
let at = { position: 0, duration: 300 };
let bar: () => ReturnType<typeof useSeekScrub>;
const draw = (position: number, duration = 300): ReturnType<typeof useSeekScrub> => {
  at = { position, duration };
  return bar();
};

beforeEach(() => {
  vi.useFakeTimers();
  app.track = "1|One";
  seeks.length = 0;
  bar = hookOf(() =>
    useSeekScrub(at.position, at.duration, (secs) => {
      seeks.push(secs);
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a seek bar let go", () => {
  /** The track playing on for `secs`, the position drawn four times a second. */
  const playOn = (from: number, secs: number): ReturnType<typeof useSeekScrub> => {
    let shown = draw(from);
    for (let t = 0.25; t <= secs; t += 0.25) {
      vi.advanceTimersByTime(250);
      shown = draw(from + t);
    }
    return shown;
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
    app.track = "2|Two";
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
