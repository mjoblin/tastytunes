import { describe, expect, it } from "vitest";
import { barShows } from "./sheetBar";

describe("the controls along the foot of the screens over the page", () => {
  const at = { room: true, on: true, locked: false, state: "allowed" as const };
  it("show where the display's buttons would, with the room, unless turned off", () => {
    expect(barShows(at)).toBe(true);
    // a screen not yet allowed: its first tap asks, as the display's buttons' does
    expect(barShows({ ...at, state: "ask" })).toBe(true);
    expect(barShows({ ...at, room: false })).toBe(false);
    expect(barShows({ ...at, on: false })).toBe(false);
    expect(barShows({ ...at, locked: true })).toBe(false);
    expect(barShows({ ...at, state: "off" })).toBe(false);
    expect(barShows({ ...at, state: "declined" })).toBe(false);
    expect(barShows({ ...at, state: "asking" })).toBe(false);
  });
});
