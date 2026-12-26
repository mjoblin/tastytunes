import { beforeEach, describe, expect, it, vi } from "vitest";
import { hookOf } from "@/lib/__fixtures__/hookRuntime";

vi.mock("react", async () => (await import("@/lib/__fixtures__/hookRuntime")).fakeReact);

interface Measuring {
  stopped: boolean;
  finish(dr: number): void;
}
const app = vi.hoisted(() => ({
  measuring: [] as Measuring[],
  /** The media server answers. */
  up: true,
  /** The files whose opening waits, by id: each opens when called. */
  opening: null as Map<string, () => void> | null,
  playState: null as { state?: string; metadata: Record<string, unknown> } | null,
  /** Which indexes are ready, and when each was built. */
  ready: "",
  /** The library's answers, in the order asked: each file by its id, or none. */
  lookups: [] as ((id: string | null) => void)[],
}));
vi.mock("@/api", () => ({
  tt: {
    audioAnalysisGet: () => Promise.resolve(null),
    audioAnalysisPut: () => Promise.resolve(),
    audioStreamOpen: (_udn: string, id: string) =>
      new Promise((opened) => {
        const open = (): void => opened(app.up ? { id } : { error: "unanswered" });
        if (app.opening) app.opening.set(id, open);
        else open();
      }),
    audioStreamClose: () => Promise.resolve(),
    mediaNodeInfo: () =>
      new Promise((answer) =>
        app.lookups.push((id) =>
          answer(id && { node: { serverUdn: "uuid:server", id, title: "Allegro" } }),
        ),
      ),
  },
}));
vi.mock("@/store", () => ({
  useStore: (of: (s: unknown) => unknown) =>
    of({ settings: { waveforms: true }, playState: app.playState, nowPlaying: null }),
}));
vi.mock("@/lib/mediaInfo", () => ({ nowPlayingInfoTarget: () => ({ localQuery: {} }) }));
vi.mock("@/hooks/useIndexPools", () => ({ useReadyIndexSig: () => app.ready }));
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
      const stop = (): void => {
        m.stopped = true;
        resolve({ failed: "cancelled" });
      };
      if (signal.aborted) stop();
      else signal.addEventListener("abort", stop);
    }),
}));

import {
  absentLine,
  analyzeTrack,
  retryAnalysis,
  stopAnalysis,
  useKnownAnalysis,
  usePeaks,
  usePlayingFileRef,
  type KnownAnalysis,
} from "./waveformAnalysis";

const SRV = "uuid:server";
/** The answers under way land. */
const landed = async (): Promise<void> => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const says = (s: KnownAnalysis): unknown => (s && typeof s === "object" ? `DR${s.dr}` : s);

beforeEach(() => {
  app.measuring = [];
  app.up = true;
  app.opening = null;
  app.playState = null;
  app.ready = "";
  app.lookups = [];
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

describe("the playing track's waveform", () => {
  /** The waveform of the file named, or of none. */
  const waveform = (first: string | null) => {
    let id = first;
    const draw = hookOf(() => usePeaks(id ? SRV : null, id, id && `key ${id}`));
    return async (next = id): Promise<unknown> => {
      id = next;
      draw();
      await landed();
      return says(draw());
    };
  };

  it("is being measured, not unreadable, when a track skipped while measured plays again", async () => {
    const at = waveform("again-a");
    expect(await at()).toBe("loading");
    await at(null);
    stopAnalysis(SRV, "again-a");
    await landed();
    expect(await at("again-a")).toBe("loading");
    expect(app.measuring.map((m) => m.stopped)).toEqual([true, false]);
    app.measuring[1].finish(9);
    expect(await at()).toBe("DR9");
  });

  it("is measured afresh when the skipped measuring hasn't closed yet", async () => {
    app.opening = new Map();
    const at = waveform("slow-a");
    await at();
    const openLate = app.opening.get("slow-a");
    await at(null);
    stopAnalysis(SRV, "slow-a");
    app.opening = null;
    expect(await at("slow-a")).toBe("loading");
    openLate?.();
    await landed();
    expect(await at()).toBe("loading");
    app.measuring.find((m) => !m.stopped)?.finish(9);
    expect(await at()).toBe("DR9");
    // and stays known, the stopped one's closing having taken nothing with it
    await at(null);
    expect(await at("slow-a")).toBe("DR9");
    expect(app.measuring).toHaveLength(2);
  });

  it("is being measured, not unreadable, after Try again", async () => {
    app.up = false;
    const at = waveform("quiet-a");
    expect(await at()).toBe(null);
    expect(absentLine(SRV, "quiet-a")).toBe("No waveform for this file. The server didn't answer.");
    app.up = true;
    retryAnalysis(SRV, "quiet-a");
    expect(await at()).toBe("loading");
    app.measuring[0].finish(9);
    expect(await at()).toBe("DR9");
  });

  it("still says at once that a file couldn't be measured, on a surface opened later", async () => {
    app.up = false;
    await waveform("gone-a")();
    expect(hookOf(() => usePeaks(SRV, "gone-a", "key gone-a"))()).toBe(null);
  });
});

describe("Analyze audio on a track already being measured as it plays", () => {
  it("measures it through a skip, and lets go of it once it is done", async () => {
    void analyzeTrack(SRV, "sweep-a", "key sweep-a");
    await landed();
    const swept = analyzeTrack(SRV, "sweep-a", "key sweep-a", { keep: true });
    stopAnalysis(SRV, "sweep-a");
    await landed();
    expect(app.measuring.map((m) => m.stopped)).toEqual([false]);
    app.measuring[0].finish(9);
    expect((await swept)?.dr).toBe(9);
    await landed();
    // measured again for the next play alone, a skip stops it as before
    retryAnalysis(SRV, "sweep-a");
    void analyzeTrack(SRV, "sweep-a", "key sweep-a");
    await landed();
    stopAnalysis(SRV, "sweep-a");
    expect(app.measuring.map((m) => m.stopped)).toEqual([false, true]);
  });
});

describe("the file of the track playing", () => {
  const play = (title: string, duration: number | null, rate: number | null = 44100): void => {
    const names = { title, artist: "The Players", album: "Concertos" };
    app.playState = { metadata: { ...names, duration, sample_rate: rate } };
  };
  const answer = async (id: string | null): Promise<void> => {
    app.lookups[app.lookups.length - 1](id);
    await landed();
  };

  it("is asked for again as the length lands after the title, the one found staying until then", async () => {
    play("Overture", 200);
    const draw = hookOf(usePlayingFileRef);
    draw();
    await answer("overture");
    // the title first, the overture's length still with it
    play("Allegro", 200);
    expect(draw()).toBe(null);
    await answer("allegro-1");
    expect(draw()?.objectId).toBe("allegro-1");
    play("Allegro", 420);
    expect(draw()?.objectId).toBe("allegro-1");
    await answer("allegro-3");
    expect(draw()?.objectId).toBe("allegro-3");
    // settled: the same track playing on asks nothing more
    const asked = app.lookups.length;
    play("Allegro", 420);
    draw();
    expect(app.lookups).toHaveLength(asked);
  });

  it("is asked for once the artist and album have followed the title", async () => {
    play("Finale", 240);
    const draw = hookOf(usePlayingFileRef);
    draw();
    await answer("finale");
    const asked = app.lookups.length;
    const title = { title: "Prelude", artist: null, album: null, duration: 90 };
    app.playState = { state: "buffering", metadata: title };
    expect(draw()).toBe(null);
    expect(app.lookups).toHaveLength(asked);
    play("Prelude", 90);
    draw();
    await answer("prelude");
    expect(draw()?.objectId).toBe("prelude");
    expect(app.lookups).toHaveLength(asked + 1);
  });

  it("is asked for by the title alone once a file with no artist or album plays", async () => {
    const title = { title: "Untitled demo", artist: null, album: null, duration: 61 };
    app.playState = { state: "buffering", metadata: title };
    const draw = hookOf(usePlayingFileRef);
    draw();
    const asked = app.lookups.length;
    app.playState = { state: "play", metadata: title };
    draw();
    expect(app.lookups).toHaveLength(asked + 1);
    await answer("demo");
    expect(draw()?.objectId).toBe("demo");
  });

  it("changes with the next movement of the same title", async () => {
    play("Largo", 420);
    const draw = hookOf(usePlayingFileRef);
    draw();
    await answer("largo-2");
    play("Largo", 300);
    draw();
    await answer("largo-4");
    expect(draw()?.objectId).toBe("largo-4");
  });

  it("stays through a moment when the streamer says no length", async () => {
    play("Vivace", 180);
    const draw = hookOf(usePlayingFileRef);
    draw();
    await answer("vivace");
    const asked = app.lookups.length;
    play("Vivace", null, null);
    draw();
    play("Vivace", 180);
    expect(draw()?.objectId).toBe("vivace");
    expect(app.lookups).toHaveLength(asked);
  });

  it("is asked for again once an index is ready, and stays through a later rebuild", async () => {
    play("Rondo", 150);
    const draw = hookOf(usePlayingFileRef);
    draw();
    await answer(null);
    expect(draw()).toBe(null);
    const asked = app.lookups.length;
    app.ready = "server:1";
    draw();
    expect(app.lookups).toHaveLength(asked + 1);
    await answer("rondo");
    expect(draw()?.objectId).toBe("rondo");
    for (const ready of ["", "server:2"]) {
      app.ready = ready;
      expect(draw()?.objectId).toBe("rondo");
    }
    expect(app.lookups).toHaveLength(asked + 1);
  });

  it("stays through a moment when the library has no answer", async () => {
    play("Presto", 100);
    const draw = hookOf(usePlayingFileRef);
    draw();
    await answer("presto");
    play("Presto", 100, 96000);
    draw();
    await answer(null);
    expect(draw()?.objectId).toBe("presto");
  });
});
