import { describe, expect, it } from "vitest";
import {
  b64,
  featuresFromStored,
  featuresToStored,
  onsetsFromStored,
  onsetsToStored,
  stripFromStored,
  STRIP_BAND_EDGES_HZ,
  stripToStored,
  type Features,
  meanOf,
  storedWidth,
  toneOf,
  unb64,
} from "./analysisCodec";

const features: Features = {
  beats: { bpm: 120, confidence: 0.8, downbeat: 0, times: Float32Array.from([0.5, 1, 1.5]) },
  sections: {
    bounds: Float32Array.from([0, 30, 60]),
    kinds: Uint8Array.from([0, 1]),
    energy: Float32Array.from([0.2, 0.8]),
  },
  chroma: null,
  key: null,
  changes: Float32Array.from([12.3]),
  stereo: null,
  timbre: null,
  silences: Float32Array.from([100, 101.5]),
  drops: {
    buildFrom: Float32Array.from([40]),
    at: Float32Array.from([45.5]),
    strength: Float32Array.from([1]),
    chill: Float32Array.from([3]),
    breath: Float32Array.from([1]),
    cut: Float32Array.from([0.5]),
  },
  upticks: { at: Float32Array.from([18.3, 28.2]), strength: Float32Array.from([0.4, 1]) },
};

describe("the analysis's packed formats, read where main reads them", () => {
  it("round-trips the features to the precision they are stored at", () => {
    const back = featuresFromStored(featuresToStored(features));
    expect(back.beats?.bpm).toBe(120);
    expect(Array.from(back.beats!.times)).toEqual([0.5, 1, 1.5]);
    expect(Array.from(back.sections!.bounds)).toEqual([0, 30, 60]);
    expect(Array.from(back.silences)).toEqual([100, 101.5]);
    expect(back.drops.at[0]).toBeCloseTo(45.5, 1);
    expect(back.drops.buildFrom[0]).toBeCloseTo(40, 1);
    expect(back.upticks.at[1]).toBeCloseTo(28.2, 1);
    expect(back.upticks.strength[0]).toBeCloseTo(0.4, 2);
  });

  it("reads features measured before the upticks were kept as having none", () => {
    const { upticks: _, ...older } = featuresToStored(features);
    const back = featuresFromStored({ ...older, version: 16 });
    expect(back.upticks.at).toHaveLength(0);
    expect(back.drops.at).toHaveLength(1);
  });

  it("round-trips the onsets and the strip", () => {
    const onsets = {
      at: Float32Array.from([0.01, 0.5]),
      strength: Float32Array.from([1, 0.5]),
      type: Uint8Array.from([0, 2]),
    };
    const back = onsetsFromStored(onsetsToStored(onsets));
    expect(Array.from(back.type)).toEqual([0, 2]);
    expect(back.at[1]).toBeCloseTo(0.5, 2);
    const strip = {
      fps: 10,
      bands: Uint8Array.from([1, 2, 3, 4, 5, 6]),
      loud: Uint8Array.from([9]),
    };
    expect(stripFromStored(stripToStored(strip))).toEqual(strip);
  });

  it("keeps the onsets to 10 ms through a gap longer than a step holds, and never past its data", () => {
    const at = [0.01, 700, 700.5];
    const stored = onsetsToStored({
      at: Float32Array.from(at),
      strength: Float32Array.from([-1, 0.5, 2]),
      type: Uint8Array.from([0, 1, 2]),
    });
    const back = onsetsFromStored(stored);
    // the longest gap is 655.35 s, which the next is then counted from
    expect(back.at[1]).toBeCloseTo(655.36, 1);
    expect(back.at[2]).toBeCloseTo(700.5, 1);
    expect(back.strength[0]).toBe(0);
    expect(back.strength[1]).toBeCloseTo(0.5, 2);
    expect(back.strength[2]).toBe(1);
    expect(onsetsFromStored({ ...stored, count: 99 }).at).toHaveLength(3);
    expect(onsetsFromStored({ ...stored, count: 1 }).at).toHaveLength(1);
  });

  it("reads a kind of hit it doesn't know as the last it does", () => {
    const one = { at: Float32Array.from([1]), strength: Float32Array.from([1]) };
    const stored = onsetsToStored({ ...one, type: Uint8Array.from([9]) });
    expect(Array.from(onsetsFromStored(stored).type)).toEqual([2]);
  });

  it("packs a long run of bytes as it does a short one", () => {
    const long = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
    expect(unb64(b64(long))).toEqual(long);
    expect(b64(Uint8Array.from([104, 105]))).toBe("aGk=");
  });

  it("says a track's balance as shares of its loudest band, and nothing of silence", () => {
    const bands = STRIP_BAND_EDGES_HZ.length - 1;
    const frame = (first: number) => Array.from({ length: bands }, (_, b) => (b ? 10 : first));
    const tone = toneOf([...frame(20), ...frame(60)])!;
    expect(tone).toHaveLength(bands);
    expect(tone[0]).toBe(1);
    expect(tone[1]).toBeCloseTo(0.25, 5);
    expect([toneOf(null), toneOf([]), toneOf(new Array<number>(bands).fill(0))]).toEqual([
      null,
      null,
      null,
    ]);
    expect([meanOf([1, 2, 6]), meanOf([]), meanOf(undefined)]).toEqual([3, null, null]);
    expect(storedWidth(null)).toBeNull();
    expect(storedWidth({ width: b64(Uint8Array.from([0, 255])) })).toBeCloseTo(0.5, 2);
  });
});
