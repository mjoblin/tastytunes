import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drTone } from "./drTone";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const STEPS = [7, 8, 9, 10, 11, 12, 13, 14];
/** Every value a custom property is given, dark's first. */
const values = (name: string): string[] =>
  [...css.matchAll(new RegExp(`${name}: (#[0-9a-f]{6});`, "g"))].map((m) => m[1]);

describe("a DR's color and word", () => {
  it("is a step of its own from 7 to 14, the ends holding all beyond them", () => {
    expect(STEPS.map((dr) => drTone(dr).tone)).toEqual(STEPS.map((n) => `var(--dr-${n})`));
    expect([1, 5, 7].map((dr) => drTone(dr).tone)).toEqual([
      "var(--dr-7)",
      "var(--dr-7)",
      "var(--dr-7)",
    ]);
    expect([14, 17, 22].map((dr) => drTone(dr).tone)).toEqual([
      "var(--dr-14)",
      "var(--dr-14)",
      "var(--dr-14)",
    ]);
  });

  it("says compressed for the red, dynamic for the greens from 12", () => {
    expect(STEPS.map((dr) => drTone(dr).word)).toEqual([
      "compressed",
      "moderate dynamics",
      "moderate dynamics",
      "moderate dynamics",
      "moderate dynamics",
      "dynamic",
      "dynamic",
      "dynamic",
    ]);
  });

  it("has every step in both themes, no two alike, and a deeper ink on paper", () => {
    for (const theme of [0, 1]) {
      const tones = STEPS.map((n) => values(`--dr-${n}`)[theme]);
      expect(new Set(tones).size).toBe(8);
      expect(tones).not.toContain(undefined);
    }
    for (const n of STEPS) expect(values(`--dr-${n}-ink`)).toHaveLength(1);
  });

  it("keeps its number at 4.5 to 1 on its own chip over every light ground", () => {
    const rgb = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const lum = (c: number[]): number => {
      const [r, g, b] = c.map((v) => {
        const x = v / 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const grounds = ["bg", "panel", "raised"].map((g) => rgb(values(`--color-${g}`)[1]));
    for (const n of STEPS) {
      const tone = rgb(values(`--dr-${n}`)[1]);
      const ink = lum(rgb(values(`--dr-${n}-ink`)[0]));
      for (const g of grounds) {
        const chip = lum(g.map((v, i) => v * 0.88 + tone[i] * 0.12));
        expect((chip + 0.05) / (ink + 0.05)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
