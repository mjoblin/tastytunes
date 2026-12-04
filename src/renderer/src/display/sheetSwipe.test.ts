import { describe, expect, it } from "vitest";
import type { NavEntry } from "@/store";
import { overPage, swipeStep } from "./sheetSwipe";

const liner: NavEntry = { screen: "liner-notes", liner: { tab: "album", hold: null } };
const library: NavEntry = { screen: "library" };
const radio: NavEntry = { screen: "radio" };
const display: NavEntry = { screen: "now-playing" };

describe("a swipe over the page's screens", () => {
  it("steps back among Liner Notes and the Library", () => {
    expect(swipeStep(120, liner, undefined)).toBe("back");
    expect(swipeStep(120, library, undefined)).toBe("back");
    expect(swipeStep(120, radio, undefined)).toBe("back");
  });

  it("closes them from the first of them", () => {
    expect(swipeStep(120, display, undefined)).toBe("close");
    expect(swipeStep(120, undefined, undefined)).toBe("close");
  });

  it("goes forward only to one of them", () => {
    expect(swipeStep(-120, undefined, library)).toBe("forward");
    expect(swipeStep(-120, undefined, liner)).toBe("forward");
    expect(swipeStep(-120, undefined, display)).toBeNull();
    expect(swipeStep(-120, liner, undefined)).toBeNull();
  });

  it("knows which steps are over the page", () => {
    expect(overPage(liner) && overPage(library)).toBe(true);
    expect(overPage(display) || overPage(undefined)).toBe(false);
  });
});
