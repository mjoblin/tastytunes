import { describe, expect, it } from "vitest";
import { SLEEP_DURATIONS } from "@shared/model";
import {
  badgeChangesIn,
  SHEET_MARGIN,
  SHEET_WIDTH,
  sheetBeside,
  SHEET_BESIDE_GAP,
  sheetPlace,
  sleepBadge,
  sleepChoices,
  sleepCountdown,
  sleepRefused,
  sleepThen,
} from "./sleepTimer";

const MIN = 60_000;
const NOW = 1_700_000_000_000;

describe("the moon's badge", () => {
  it("shows the minutes left, rounded up, or the end of the track", () => {
    expect(sleepBadge(NOW + 30 * MIN, NOW)).toBe("30m");
    expect(sleepBadge(NOW + 29 * MIN + 1, NOW)).toBe("30m");
    expect(sleepBadge(NOW + 22 * MIN + 30_000, NOW)).toBe("23m");
    expect(sleepBadge(NOW + 1, NOW)).toBe("1m");
    expect(sleepBadge(NOW - 5_000, NOW)).toBe("0m");
    expect(sleepBadge(null, NOW)).toBe("end");
  });

  it("changes once a minute, at the moment its minutes go down", () => {
    const firesAt = NOW + 22 * MIN + 30_000;
    const wait = badgeChangesIn(firesAt, NOW);
    expect(wait).toBe(30_000);
    expect(sleepBadge(firesAt, NOW + wait - 1)).toBe("23m");
    expect(sleepBadge(firesAt, NOW + wait)).toBe("22m");
    // from there, a whole minute to the next
    expect(badgeChangesIn(firesAt, NOW + wait)).toBe(MIN);
    // never sooner than a moment, never later than a minute, past the end too
    for (const left of [1, 59_999, MIN, MIN + 1, 0, -1, -MIN])
      expect(badgeChangesIn(NOW + left, NOW)).toBeGreaterThan(0);
    for (const left of [1, 59_999, MIN, MIN + 1, 0, -1, -MIN])
      expect(badgeChangesIn(NOW + left, NOW)).toBeLessThanOrEqual(MIN);
  });
});

describe("the sheet", () => {
  it("counts down as the window's timer does, or says End of track", () => {
    expect(sleepCountdown(NOW + 23 * MIN + 10_000, NOW)).toBe("23:10");
    expect(sleepCountdown(NOW + 9_000, NOW)).toBe("0:09");
    expect(sleepCountdown(NOW + 119 * MIN + 59_000, NOW)).toBe("1:59:59");
    expect(sleepCountdown(NOW - 3_000, NOW)).toBe("0:00");
    expect(sleepCountdown(null, NOW)).toBe("End of track");
  });

  it("says what the app will do then, by its own setting", () => {
    expect(sleepThen("standby")).toBe("Then standby, as set in TastyTunes.");
    expect(sleepThen("pause")).toBe("Then pause, as set in TastyTunes.");
  });

  it("offers the window's lengths, and End of track only where it is offered", () => {
    const sleep = { action: "standby" as const, endOfTrack: false, armed: null };
    expect(sleepChoices(sleep)).toEqual(SLEEP_DURATIONS);
    expect(sleepChoices({ ...sleep, endOfTrack: true }).map((c) => c.minutes)).toEqual([
      15,
      30,
      45,
      60,
      90,
      120,
      "track",
    ]);
    expect(sleepChoices({ ...sleep, endOfTrack: true }).at(-1)?.label).toBe("End of track");
  });

  it("says when the app didn't set the timer, or didn't cancel it, and nothing when it did", () => {
    expect(sleepRefused("sleep", { done: true })).toBeNull();
    expect(sleepRefused("sleepCancel", { done: true })).toBeNull();
    // End of track no longer offered, the rate cap, the switch turned off, the app out of reach
    for (const answer of [
      { refused: "nothing" },
      { refused: "busy" },
      { refused: "presets" },
      null,
    ] as const)
      expect(sleepRefused("sleep", answer)).toBe("TastyTunes couldn't set the sleep timer.");
    for (const answer of [{ refused: "busy" }, { refused: "presets" }, null] as const)
      expect(sleepRefused("sleepCancel", answer)).toBe(
        "TastyTunes couldn't cancel the sleep timer.",
      );
    // no timer left to cancel: it ran out, or was cancelled in the app
    expect(sleepRefused("sleepCancel", { refused: "nothing" })).toBeNull();
  });

  it("sits centered over its button, kept inside the screen's edges", () => {
    // a tablet: over the moon, wherever the row puts it
    expect(sheetPlace(600, 1180)).toEqual({ left: 600 - SHEET_WIDTH / 2, width: SHEET_WIDTH });
    // the moon near the right edge: held SHEET_MARGIN in from it
    expect(sheetPlace(1150, 1180)).toEqual({
      left: 1180 - SHEET_WIDTH - SHEET_MARGIN,
      width: SHEET_WIDTH,
    });
    // and the left
    expect(sheetPlace(40, 1180).left).toBe(SHEET_MARGIN);
    // a phone: narrower, inside both margins
    expect(sheetPlace(300, 360)).toEqual({ left: SHEET_MARGIN, width: 360 - 2 * SHEET_MARGIN });
  });

  it("opens beside its button in the volume's column, toward the middle, its foot level with the button's", () => {
    // the moon in the column on the right of an iPad mini sideways
    const moon = { left: 1057, right: 1121, bottom: 660 };
    expect(sheetBeside(moon, 1133, 744, "right")).toEqual({
      left: 1057 - SHEET_BESIDE_GAP - SHEET_WIDTH,
      width: SHEET_WIDTH,
      bottom: 744 - 660,
    });
    // and on the left, mirrored
    const left = { left: 12, right: 76, bottom: 660 };
    expect(sheetBeside(left, 1133, 744, "left")).toEqual({
      left: 76 + SHEET_BESIDE_GAP,
      width: SHEET_WIDTH,
      bottom: 84,
    });
    // a narrow screen: as wide as the room toward the middle allows
    expect(sheetBeside({ left: 200, right: 264, bottom: 600 }, 300, 700, "right").width).toBe(
      200 - SHEET_BESIDE_GAP - 16,
    );
  });
});
