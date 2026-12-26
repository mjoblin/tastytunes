import { describe, expect, it } from "vitest";
import { audioAnalysisPut, audioDrMany, audioStatsMany } from "./audioAnalysis";

const none = { dr: 0, peakDb: null, rmsDb: null, crestDb: null, peakQ: [0, 0], rmsQ: [0, 0] };

describe("audioStatsMany: what is known of each track", () => {
  it("has every measured track, a silent one with no figure among them", () => {
    audioAnalysisPut("band|lp|song|200", { ...none, dr: 12, lufs: -9.5, peakQ: [900, 800] });
    audioAnalysisPut("band|lp|silence|12", { ...none, lufs: null, lra: null });
    const keys = ["band|lp|song|200", "band|lp|silence|12", "band|lp|unplayed|180"];
    expect(audioStatsMany(keys)).toEqual({
      "band|lp|song|200": { dr: 12, lufs: -9.5, bpm: null, key: null },
      "band|lp|silence|12": { dr: null, lufs: null, bpm: null, key: null },
    });
    // a DR is shown only where there is one
    expect(audioDrMany(keys)).toEqual({ "band|lp|song|200": 12 });
  });
});
