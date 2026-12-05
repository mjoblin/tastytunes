import { describe, expect, it } from "vitest";
import { tapsItself, type TouchFacts } from "./fastTap";

const tap: TouchFacts = {
  fingers: 1,
  moved: 2,
  held: 120,
  sinceScroll: 5_000,
  scrolledDuring: false,
  native: false,
  cancelable: true,
};

describe("a second screen presses a finger's tap itself", () => {
  it("presses a quick one-finger tap that lifts where it landed", () => {
    expect(tapsItself(tap)).toBe(true);
  });

  it("leaves a drag, a long press and a second finger to the browser", () => {
    expect(tapsItself({ ...tap, moved: 24 })).toBe(false);
    expect(tapsItself({ ...tap, held: 900 })).toBe(false);
    expect(tapsItself({ ...tap, fingers: 2 })).toBe(false);
  });

  it("leaves a finger stopping a scroll, or one under which something scrolled, to the browser", () => {
    expect(tapsItself({ ...tap, sinceScroll: 40 })).toBe(false);
    expect(tapsItself({ ...tap, scrolledDuring: true })).toBe(false);
  });

  it("leaves a field, a slider and a control that acts on the finger to the browser", () => {
    expect(tapsItself({ ...tap, native: true })).toBe(false);
  });

  it("leaves a lift the browser won't let it cancel to the browser, never two presses for one", () => {
    expect(tapsItself({ ...tap, cancelable: false })).toBe(false);
  });
});
