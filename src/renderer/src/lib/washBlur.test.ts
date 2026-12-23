import { describe, expect, it } from "vitest";
import { blurPixels, saturatePixels } from "./washBlur";

// The wash's blur and saturation, done in the pixels (Safari's canvas ignores its filter).
const square = (
  w: number,
  h: number,
  rgba: [number, number, number, number],
): Uint8ClampedArray => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < px.length; i += 4) px.set(rgba, i);
  return px;
};

describe("the wash's blur", () => {
  it("leaves an even color as it is, its edges included (no dark frame)", () => {
    const px = square(24, 24, [120, 60, 200, 255]);
    blurPixels(px, 24, 24, 4);
    for (let i = 0; i < px.length; i += 4)
      expect([px[i], px[i + 1], px[i + 2], px[i + 3]]).toEqual([120, 60, 200, 255]);
  });

  it("spreads one bright point into its neighbors, keeping about its light", () => {
    const w = 41;
    const px = square(w, w, [0, 0, 0, 255]);
    const mid = (20 * w + 20) * 4;
    px[mid] = 255;
    blurPixels(px, w, w, 3);
    const red = (x: number, y: number): number => px[(y * w + x) * 4];
    expect(red(20, 20)).toBeLessThan(255);
    expect(red(23, 20)).toBeGreaterThan(0);
    expect(red(20, 23)).toBeGreaterThan(0);
    expect(red(20, 20)).toBeGreaterThan(red(23, 20));
    let total = 0;
    for (let i = 0; i < px.length; i += 4) total += px[i];
    // rounding at each pass loses a little, never gains
    expect(total).toBeGreaterThan(150);
    expect(total).toBeLessThanOrEqual(255);
  });
});

describe("the wash's saturation", () => {
  it("is CSS's: 1 changes nothing, a gray stays gray, a color moves away from gray", () => {
    const one = Uint8ClampedArray.from([200, 100, 50, 255]);
    saturatePixels(one, 1);
    expect([...one]).toEqual([200, 100, 50, 255]);
    const gray = Uint8ClampedArray.from([128, 128, 128, 255]);
    saturatePixels(gray, 1.4);
    expect([...gray]).toEqual([128, 128, 128, 255]);
    const color = Uint8ClampedArray.from([200, 100, 50, 255]);
    saturatePixels(color, 1.4);
    expect(color[0]).toBeGreaterThan(200);
    expect(color[2]).toBeLessThan(50);
  });
});
