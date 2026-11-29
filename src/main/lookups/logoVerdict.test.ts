import { describe, expect, it } from "vitest";
import { logoVerdict } from "./logoVerdict";

/** A width by height picture, four bytes a pixel, alpha last; `ink` says which pixels are inked
 *  and `ground` the alpha of the rest. */
function picture(
  width: number,
  height: number,
  ink: (x: number, y: number) => boolean,
  ground = 0,
): Uint8Array {
  const px = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) px[(y * width + x) * 4 + 3] = ink(x, y) ? 255 : ground;
  return px;
}

describe("whether a logo can be drawn as a mark", () => {
  it("takes a cut-out wordmark, cut to its own box", () => {
    const px = picture(100, 40, (x, y) => x >= 10 && x < 90 && y >= 12 && y < 30);
    expect(logoVerdict(px, 100, 40)).toEqual({ x: 10, y: 12, width: 80, height: 18 });
  });

  it("takes one cut close enough to touch the sides", () => {
    const px = picture(100, 40, (x, y) => y >= 8 && y < 32 && (x < 30 || x >= 70));
    expect(logoVerdict(px, 100, 40)).toEqual({ x: 0, y: 8, width: 100, height: 24 });
  });

  it("refuses a logo on a solid ground: it would draw as a block", () => {
    const px = picture(100, 40, (x, y) => x >= 10 && x < 90 && y >= 12 && y < 30, 255);
    expect(logoVerdict(px, 100, 40)).toBeNull();
    // a ground only a little see-through is still a ground
    expect(
      logoVerdict(
        picture(100, 40, () => false, 200),
        100,
        40,
      ),
    ).toBeNull();
  });

  it("refuses a picture with next to nothing inked, or none at all", () => {
    expect(
      logoVerdict(
        picture(100, 40, (x, y) => x === 50 && y === 20),
        100,
        40,
      ),
    ).toBeNull();
    expect(
      logoVerdict(
        picture(100, 40, () => false),
        100,
        40,
      ),
    ).toBeNull();
    expect(logoVerdict(new Uint8Array(8), 100, 40)).toBeNull();
  });
});
