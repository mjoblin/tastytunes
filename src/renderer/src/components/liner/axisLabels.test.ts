import { describe, expect, it } from "vitest";
import { fmtTime } from "@/lib/format";
import { MONTH_BAR, MONTHS, minutesNamed, monthsNamed, numbersShown } from "./axisLabels";

describe("the minutes named under a waveform", () => {
  const named = (duration: number, width: number): string[] =>
    minutesNamed(duration, width, fmtTime).map(fmtTime);

  it("are every whole one where there is room", () => {
    expect(named(213, 600)).toEqual(["1:00", "2:00", "3:00"]);
    expect(named(363, 600)).toEqual(["1:00", "2:00", "3:00", "4:00", "5:00"]);
  });

  it("are every third, fifth or tenth in a long track or a narrow panel", () => {
    expect(named(12 * 60 + 20, 300)).toEqual(["3:00", "6:00", "9:00"]);
    expect(named(41 * 60, 600)).toEqual([
      "5:00",
      "10:00",
      "15:00",
      "20:00",
      "25:00",
      "30:00",
      "35:00",
    ]);
    expect(named(74 * 60 + 9, 600)).toEqual([
      "10:00",
      "20:00",
      "30:00",
      "40:00",
      "50:00",
      "1:00:00",
    ]);
  });

  it("leave out one that would touch the start or the end", () => {
    // 3:00 ends where 3:04 begins
    expect(named(184, 600)).toEqual(["1:00", "2:00"]);
    expect(named(59, 600)).toEqual([]);
    expect(named(62, 600)).toEqual([]);
  });

  it("are none for no length, or until the width is known", () => {
    expect(named(0, 600)).toEqual([]);
    expect(named(213, Number.POSITIVE_INFINITY)).toEqual([]);
  });
});

describe("the months named under your listening", () => {
  const run = (year: number, month: number, n: number) =>
    Array.from({ length: n }, (_, i) => {
      const [y, m] = [year + Math.floor((month + i) / 12), (month + i) % 12];
      return { year: y, month: m, label: `${MONTHS[m]} ${y}` };
    });
  const named = (months: ReturnType<typeof run>, width: number): string[] =>
    monthsNamed(months, width).map((m) => m.text);

  it("are each by its name, a January by its year", () => {
    expect(named(run(2026, 7, 6), 700)).toEqual(["Sep", "Oct", "Nov", "Dec"]);
    expect(named(run(2026, 9, 6), 700)).toEqual(["Nov", "Dec", "2027", "Feb"]);
  });

  it("are every second, third or sixth where they run closer, then years alone", () => {
    expect(named(run(2026, 7, 14), 400)).toEqual(["Nov", "2027", "Mar", "May"]);
    expect(named(run(2026, 7, 30), 500)).toEqual([
      "2027",
      "Apr",
      "Jul",
      "Oct",
      "2028",
      "Apr",
      "Jul",
    ]);
    expect(named(run(2020, 7, 84), 600)).toEqual(["2022", "2023", "2024", "2025", "2026"]);
  });

  it("stand under the middle of their bars, clear of the two at the ends", () => {
    const width = 700;
    const at = monthsNamed(run(2026, 7, 6), width).map((m) => m.at);
    const each = (width - MONTH_BAR.max) / 5;
    expect(at).toEqual([1, 2, 3, 4].map((i) => MONTH_BAR.max / 2 + i * each));
    for (const m of monthsNamed(run(2026, 7, 9), 420)) {
      expect(m.at).toBeGreaterThan(48 + 12);
      expect(m.at).toBeLessThan(420 - 48 - 12);
    }
  });

  it("are none for one month or two, or until the width is known", () => {
    expect(named(run(2026, 11, 2), 700)).toEqual([]);
    expect(named(run(2026, 7, 6), Number.POSITIVE_INFINITY)).toEqual([]);
  });
});

describe("the track numbers under the dynamic range", () => {
  const disc = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
  const shown = (places: number[], playing: number, each: number, chars = 2): number[] =>
    [...numbersShown(places, playing, each, chars)].sort((a, b) => a - b).map((i) => i + 1);

  it("are all of them where there is room, however many", () => {
    expect(shown(disc(28), 3, 24)).toEqual(disc(28).map((i) => i + 1));
  });

  it("are the odd ones, or every fifth, where there is not, with the first, last and playing", () => {
    expect(shown(disc(12), -1, 10)).toEqual([1, 3, 5, 7, 9, 12]);
    expect(shown(disc(30), -1, 5)).toEqual([1, 5, 10, 15, 20, 25, 30]);
    // the playing one always, and nothing touching it
    expect(shown(disc(30), 15, 5)).toEqual([1, 5, 10, 16, 20, 25, 30]);
  });

  it("start again with each disc", () => {
    expect(shown([...disc(12), ...disc(12)], -1, 6)).toEqual([1, 5, 10, 13, 17, 24]);
  });

  it("never touch, whatever the width", () => {
    for (const each of [4, 7, 11, 16, 30])
      for (const playing of [-1, 0, 7, 29]) {
        const at = shown(disc(30), playing, each);
        for (let i = 1; i < at.length; i++)
          expect((at[i] - at[i - 1]) * each).toBeGreaterThanOrEqual(16);
      }
  });
});
