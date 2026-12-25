import { describe, expect, it } from "vitest";
import { LINE_PX, VERSE_GAP, WINDOW_PX, lyricWindow } from "./lyricWindow";

/** Forty lines, one row each. */
const tops = Array.from({ length: 40 }, (_, i) => i * LINE_PX);
const foot = 40 * LINE_PX;

describe("the following lyrics' window", () => {
  it("fades no edge at the song's start or end, only where lines go on past it", () => {
    // the first lines, and before any is sung: nothing above, more below
    for (const at of [-1, 0, 2])
      expect(lyricWindow(tops, foot, at)).toEqual({ offset: 0, fadeTop: false, fadeFoot: true });
    // mid-song: lines past both edges, two of them over the sung one
    expect(lyricWindow(tops, foot, 10)).toEqual({
      offset: 8 * LINE_PX,
      fadeTop: true,
      fadeFoot: true,
    });
    // the last lines: the window stays full, with no fade at the foot
    for (const at of [36, 39])
      expect(lyricWindow(tops, foot, at)).toEqual({
        offset: foot - WINDOW_PX,
        fadeTop: true,
        fadeFoot: false,
      });
    // a song shorter than the window fades neither
    expect(lyricWindow(tops.slice(0, 5), 5 * LINE_PX, 1)).toEqual({
      offset: 0,
      fadeTop: false,
      fadeFoot: false,
    });
  });

  it("keeps the sung line in view past long lines and between verses, opening on a whole one", () => {
    // every line two rows long, a verse at each
    const tall = Array.from({ length: 20 }, (_, i) => i * (2 * LINE_PX + VERSE_GAP));
    const end = 20 * (2 * LINE_PX + VERSE_GAP);
    for (let at = 0; at < 20; at++) {
      const { offset } = lyricWindow(tall, end, at);
      expect(tall[at] - offset).toBeGreaterThanOrEqual(0);
      expect(tall[at] + 2 * LINE_PX - offset).toBeLessThanOrEqual(WINDOW_PX);
      if (offset < end - WINDOW_PX) expect(tall).toContain(offset);
    }
  });

  it("stands at the top before the lines are measured", () => {
    expect(lyricWindow([], 0, 5)).toEqual({ offset: 0, fadeTop: false, fadeFoot: false });
  });
});
