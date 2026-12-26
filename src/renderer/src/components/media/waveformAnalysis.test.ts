import { beforeEach, describe, expect, it, vi } from "vitest";
import { hookOf } from "@/lib/__fixtures__/hookRuntime";

vi.mock("react", async () => (await import("@/lib/__fixtures__/hookRuntime")).fakeReact);

interface Measuring {
  stopped: boolean;
  finish(dr: number): void;
}
const app = vi.hoisted(() => ({ measuring: [] as Measuring[] }));
vi.mock("@/api", () => ({
  tt: {
    audioAnalysisGet: () => Promise.resolve(null),
    audioAnalysisPut: () => Promise.resolve(),
    audioStreamOpen: (_udn: string, id: string) => Promise.resolve({ id }),
    audioStreamClose: () => Promise.resolve(),
  },
}));
vi.mock("@/store", () => ({
  useStore: (of: (s: unknown) => unknown) => of({ settings: { waveforms: true } }),
}));
vi.mock("@/lib/mediaInfo", () => ({ nowPlayingInfoTarget: () => null }));
vi.mock("@/hooks/useIndexPools", () => ({ useReadyIndexSig: () => "" }));
vi.mock("@/lib/measureClient", () => ({
  measureOffThread: () => Promise.resolve(null),
  measureStreamOffThread: (
    _read: unknown,
    _buckets: number,
    _onPartial: unknown,
    signal: AbortSignal,
  ) =>
    new Promise((resolve) => {
      const m: Measuring = {
        stopped: false,
        finish: (dr) =>
          resolve({ measured: { dr, peak: new Float32Array(4), rms: new Float32Array(4) } }),
      };
      app.measuring.push(m);
      signal.addEventListener("abort", () => {
        m.stopped = true;
        resolve({ failed: "cancelled" });
      });
    }),
}));

import { useKnownAnalysis, type KnownAnalysis } from "./waveformAnalysis";

const SRV = "uuid:server";
/** The answers under way land. */
const landed = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const says = (s: KnownAnalysis): unknown => (s && typeof s === "object" ? `DR${s.dr}` : s);

beforeEach(() => {
  app.measuring = [];
});

describe("Info's analysis of the track it shows", () => {
  it("is never another track's, stepped away from while it was being analyzed", async () => {
    let id = "info-a";
    const draw = hookOf(() => useKnownAnalysis(SRV, id, `key ${id}`));
    draw();
    await landed();
    draw().analyze();
    await landed();
    id = "info-b";
    draw();
    await landed();
    expect(says(draw().state)).toBe("unknown");
    app.measuring[0].finish(12);
    await landed();
    expect(says(draw().state)).toBe("unknown");
    // and the first track has it when stepped back to
    id = "info-a";
    draw();
    await landed();
    expect(says(draw().state)).toBe("DR12");
  });
});
