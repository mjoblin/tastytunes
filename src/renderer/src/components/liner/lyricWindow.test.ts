import { describe, expect, it } from "vitest";
import { lyricWindow } from "./lyricWindow";

describe("the following lyrics' window", () => {
  it("fades no edge at the song's start or end, only where lines go on past it", () => {
    // the first lines: nothing above, more below
    expect(lyricWindow(0, 40)).toEqual({ top: 0, fadeTop: false, fadeFoot: true });
    expect(lyricWindow(2, 40)).toEqual({ top: 0, fadeTop: false, fadeFoot: true });
    // mid-song: lines past both edges
    expect(lyricWindow(10, 40)).toEqual({ top: 8, fadeTop: true, fadeFoot: true });
    // the last line inside the window: no fade at the foot
    expect(lyricWindow(36, 40)).toEqual({ top: 34, fadeTop: true, fadeFoot: false });
    expect(lyricWindow(39, 40)).toEqual({ top: 37, fadeTop: true, fadeFoot: false });
    // a song shorter than the window fades neither
    expect(lyricWindow(1, 5)).toEqual({ top: 0, fadeTop: false, fadeFoot: false });
  });
});
