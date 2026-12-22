import { describe, expect, it } from "vitest";
import { coverAt, layCovers, OPEN_PX, REST_PX, tapGoes, walked } from "./spines";

const W = 680;
const ends = (c: { x: number; w: number }): number => c.x + c.w;

describe("covers in a row", () => {
  it("are whole while they fit, the open one larger", () => {
    const laid = layCovers(9, W, 5);
    expect(laid.whole).toBe(true);
    expect(laid.covers.map((c) => c.w)).toEqual([44, 44, 44, 44, 44, 72, 44, 44, 44]);
    expect(laid.covers.every((c) => c.w === c.h)).toBe(true);
    expect(laid.extent).toBe(ends(laid.covers[8]));
    expect(layCovers(13, W, 0).whole).toBe(true);
    expect(layCovers(14, W, 0).whole).toBe(false);
    expect([-1, 0, 44, 49, 50, 300, laid.extent].map((x) => coverAt(laid, x))).toEqual([
      0, 0, 0, 0, 1, 5, 8,
    ]);
    expect(coverAt(laid, laid.extent + 1)).toBeNull();
  });

  it("narrow past that and never shorten, filling the row end to end in order", () => {
    for (const count of [14, 20, 53, 87, 213])
      for (const width of [300, W])
        for (const open of [0, 1, Math.floor(count / 2), count - 1]) {
          const { covers } = layCovers(count, width, open);
          expect(covers).toHaveLength(count);
          expect(covers[0].x).toBe(0);
          expect(ends(covers[count - 1])).toBeCloseTo(width, 3);
          expect(covers[open]).toMatchObject({ w: OPEN_PX, h: OPEN_PX });
          for (const [i, c] of covers.entries()) {
            expect(c.w).toBeGreaterThan(0);
            expect(c.h).toBeGreaterThanOrEqual(REST_PX);
            if (i > 0) expect(c.x).toBeGreaterThanOrEqual(ends(covers[i - 1]) - 1e-6);
          }
        }
  });

  it("lean out beside the open one, nearest the furthest", () => {
    const { covers } = layCovers(53, W, 28);
    const right = covers.slice(29, 34).map((c) => Math.round(c.w));
    expect(right).toEqual([40, 26, 16, 7, 7]);
    expect(covers.slice(29, 33).map((c) => c.h)).toEqual([60, 52, 47, 44]);
    expect(covers[27].w).toBeCloseTo(covers[29].w, 3);
  });
});

describe("a finger's tap", () => {
  it("goes to any whole cover's album, and among spines only to the open one's", () => {
    expect(tapGoes(true, 3, 0)).toBe(true);
    expect(tapGoes(false, 3, 0)).toBe(false);
    expect(tapGoes(false, 3, 3)).toBe(true);
    expect(tapGoes(true, null, 0)).toBe(false);
  });
});

describe("a pointer along the row", () => {
  it("opens the spine it points at, and has the open cover under it", () => {
    const rest = layCovers(53, W, 28);
    for (const i of [0, 3, 20, 35, 47, 52]) {
      const c = rest.covers[i];
      const x = c.x + c.w / 2;
      expect(coverAt(rest, x)).toBe(i);
      const opened = walked({ x, i }, x, 53, W);
      expect(opened).toBe(i);
      expect(coverAt(layCovers(53, W, opened, x), x)).toBe(i);
    }
  });

  it("walks every album to both ends from wherever it began, never leaving the open cover", () => {
    for (const count of [20, 53, 87])
      for (const first of [0, 7, count - 4, count - 1]) {
        const c = layCovers(count, W, 7).covers[first];
        const from = { x: c.x + c.w / 2, i: first };
        const seen: number[] = [];
        for (let x = 0; x <= W; x += 0.5) {
          const i = walked(from, x, count, W);
          if (seen.at(-1) !== i) seen.push(i);
          const box = layCovers(count, W, i, x).covers[i];
          expect(x).toBeGreaterThanOrEqual(box.x - 1);
          expect(x).toBeLessThanOrEqual(ends(box) + 1);
        }
        expect(seen).toEqual(Array.from({ length: count }, (_, i) => i));
      }
  });
});
