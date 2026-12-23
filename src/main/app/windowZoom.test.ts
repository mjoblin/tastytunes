import { describe, expect, it } from "vitest";
import { savedZoom, smallestAt, ZOOM_STEPS, zoomFrom } from "./windowZoom";

describe("the window's zoom", () => {
  it("goes a step at a time and stops at its ends", () => {
    const up: number[] = [0.8];
    for (let i = 0; i < 7; i++) up.push(zoomFrom(up[up.length - 1], 1));
    expect(up).toEqual([...ZOOM_STEPS, 1.5, 1.5]);
    expect(zoomFrom(1.25, -1)).toBe(1.1);
    expect(zoomFrom(0.8, -1)).toBe(0.8);
    expect(zoomFrom(1.5, 0)).toBe(1);
  });
  it("goes on from a zoom between the steps, and holds a saved one to them", () => {
    expect(zoomFrom(1.2, 1)).toBe(1.25);
    expect(zoomFrom(1.2, -1)).toBe(1.1);
    expect(savedZoom(9)).toBe(1.5);
    expect(savedZoom(0)).toBe(0.8);
  });
  it("keeps the screens the room they are laid out for, up to the display's", () => {
    const least = { width: 800, height: 520 };
    const room = { width: 1100, height: 900 };
    expect(smallestAt(1, least, room)).toEqual(least);
    expect(smallestAt(0.8, least, room)).toEqual(least);
    expect(smallestAt(1.25, least, room)).toEqual({ width: 1000, height: 650 });
    expect(smallestAt(1.5, least, room)).toEqual({ width: 1100, height: 780 });
  });
});
