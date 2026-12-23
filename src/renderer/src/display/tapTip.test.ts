import { describe, expect, it } from "vitest";
import { TIP_GAP_PX, tapShowsTip, tipPlace } from "./tapTip";

describe("which tap shows a tip", () => {
  it("shows it for a thing with a tip and no action of its own", () => {
    expect(tapShowsTip("3. Shadows · DR11", null)).toBe(true);
  });

  it("shows a dimmed control's, and leaves one that acts to act", () => {
    expect(tapShowsTip("No album is named.", { canAct: false })).toBe(true);
    expect(tapShowsTip("Open the booklet", { canAct: true })).toBe(false);
  });

  it("shows nothing where there is no tip", () => {
    expect(tapShowsTip(undefined, null)).toBe(false);
    expect(tapShowsTip("", { canAct: false })).toBe(false);
  });
});

describe("where a tapped tip goes", () => {
  const screen = { w: 1000, h: 700 };
  const size = { w: 200, h: 30 };

  it("is centred over the thing where there is room", () => {
    const at = tipPlace({ left: 400, top: 300, right: 440, bottom: 340 }, size, screen);
    expect(at).toEqual({ left: 320, top: 300 - TIP_GAP_PX - 30, below: false });
  });

  it("goes under a thing at the top, and stays inside the screen's edges", () => {
    const top = tipPlace({ left: 0, top: 10, right: 20, bottom: 40 }, size, screen);
    expect(top.below).toBe(true);
    expect(top.top).toBe(40 + TIP_GAP_PX);
    expect(top.left).toBe(TIP_GAP_PX);
    const right = tipPlace({ left: 980, top: 300, right: 1000, bottom: 320 }, size, screen);
    expect(right.left).toBe(1000 - 200 - TIP_GAP_PX);
  });
});
