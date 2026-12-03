import { describe, expect, it } from "vitest";
import { OWN_PEAK_MAX_GAIN, ownPeakGain } from "./ownPeak";
import { waveBars } from "@/components/library/doorPicks";

describe("a waveform drawn to its own peak", () => {
  it("brings a capture whose loudest moment is half of full scale to full height", () => {
    const peaks = new Float32Array([0.1, 0.5, 0.25]);
    const g = ownPeakGain(peaks);
    expect(g).toBe(2);
    expect(Math.max(...peaks) * g).toBe(1);
  });

  it("leaves a capture that reaches full scale as it was, and one past it too", () => {
    expect(ownPeakGain(new Float32Array([0.3, 1, 0.6]))).toBe(1);
    expect(ownPeakGain(new Float32Array([0.3, 1.2]))).toBe(1);
  });

  it("keeps silence a flat line, and a near-silent capture small", () => {
    expect(ownPeakGain(new Float32Array([0, 0, 0]))).toBe(1);
    expect(ownPeakGain(new Float32Array([]))).toBe(1);
    const hiss = new Float32Array([0.001, 0.002]);
    expect(ownPeakGain(hiss)).toBe(OWN_PEAK_MAX_GAIN);
    expect(Math.max(...hiss) * ownPeakGain(hiss)).toBeLessThan(0.02);
  });

  it("is the Library door's rule too, on its 0..1000 envelope", () => {
    expect(ownPeakGain([0, 250, 500], 1000)).toBe(2);
    expect(waveBars([0, 250, 500], 3)).toEqual([0, 0.5, 1]);
    // near-silent: raised no more than the waveform faces are
    expect(waveBars([0, 1, 2], 3)).toEqual([
      0,
      OWN_PEAK_MAX_GAIN / 1000,
      (2 * OWN_PEAK_MAX_GAIN) / 1000,
    ]);
  });
});
