import { describe, expect, it } from "vitest";
import { awakeWords, cueShows, holdsAwake, mayReplay, refusal, replayed, videoFile } from "./awake";

const playing = { on: true, resting: false, dark: false };

describe("a second screen kept on", () => {
  it("is held on while the music goes, and for the while before the page rests", () => {
    expect(holdsAwake(playing)).toBe(true);
  });

  it("lets go once the page rests or goes dark, or with its switch off", () => {
    expect(holdsAwake({ ...playing, resting: true })).toBe(false);
    expect(holdsAwake({ ...playing, dark: true })).toBe(false);
    expect(holdsAwake({ ...playing, on: false })).toBe(false);
  });
});

describe("what the page says of keeping its screen on", () => {
  it("says it waits for a tap, or that this browser can't; nothing holding, unwanted or switched off", () => {
    expect(awakeWords(true, "video")).toBeNull();
    expect(awakeWords(true, "lock")).toBeNull();
    expect(awakeWords(true, "waiting")).toBe("Tap the page once to start it.");
    expect(awakeWords(true, "waiting", false)).toBe("Click the page once to start it.");
    expect(awakeWords(true, "unable")).toBe(
      "This browser can't keep the screen on. Set the screen to stay on in this device's settings instead.",
    );
    // no hold wanted (the music stopped): never seen, an open panel taking it again
    expect(awakeWords(true, null)).toBeNull();
    expect(awakeWords(false, "video")).toBeNull();
    expect(awakeWords(false, "unable")).toBeNull();
  });

  it("asks for a tap on the page only on a touch screen, while it waits and the music plays", () => {
    expect(cueShows("waiting", true, true)).toBe(true);
    expect(cueShows("waiting", true, false)).toBe(false);
    expect(cueShows("waiting", false, true)).toBe(false);
    expect(cueShows("unable", true, true)).toBe(false);
    expect(cueShows("video", true, true)).toBe(false);
  });
});

describe("a refused start of the video", () => {
  it("waits for a tap only when not allowed yet; a pause's cutting short is no refusal; else never", () => {
    expect(refusal("NotAllowedError")).toBe("touch");
    expect(refusal("AbortError")).toBe("interrupted");
    expect(refusal("NotSupportedError")).toBe("unable");
    expect(refusal(undefined)).toBe("unable");
  });
});

describe("the video's file", () => {
  it("is a minute where its sound can be ambient, else under five seconds, stepped back before its end", () => {
    expect(videoFile(true)).toEqual({ long: true, stepBackS: 1.5 });
    const short = videoFile(false);
    expect(short.long).toBe(false);
    expect(short.stepBackS).toBeGreaterThan(0);
    expect(short.stepBackS).toBeLessThan(2);
  });
});

describe("a stopped video played again unasked", () => {
  it("is played again a few times a minute, then waits for a tap", () => {
    const now = 1_000_000;
    expect(mayReplay([], now)).toBe(true);
    expect(mayReplay([now - 5_000, now - 2_000], now)).toBe(true);
    expect(mayReplay([now - 9_000, now - 5_000, now - 2_000], now)).toBe(false);
    // a minute on, the old ones no longer count
    expect(mayReplay([now - 70_000, now - 65_000, now - 2_000], now)).toBe(true);
  });

  it("keeps the last minute's replays with the new one", () => {
    const now = 1_000_000;
    expect(replayed([now - 70_000, now - 5_000], now)).toEqual([now - 5_000, now]);
    expect(replayed([], now)).toEqual([now]);
  });
});
