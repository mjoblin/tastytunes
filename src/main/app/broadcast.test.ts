import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage } from "@shared/ipc";
import { emptyPlayStats, type AlbumDr, type ListeningEvent } from "@shared/model";

// What main tells every window it tells the second screens too, where a screen reads the same thing.
const h = vi.hoisted(() => ({
  windows: [] as unknown[],
  event: null as ((e: unknown) => void) | null,
}));
vi.mock("electron", () => ({
  BrowserWindow: {
    getAllWindows: () => [{ webContents: { send: (_c: string, m: unknown) => h.windows.push(m) } }],
  },
}));
vi.mock("../data/listeningRecord", () => ({
  listeningRecord: {
    setNotifier: () => {},
    setEventNotifier: (fn: (e: unknown) => void) => (h.event = fn),
    stats: () => Promise.resolve({}),
  },
}));
const broadcast = await import("./broadcast");
const screens: PushMessage[] = [];
broadcast.alsoHearPushes((m) => screens.push(m));

beforeEach(() => {
  h.windows = [];
  screens.length = 0;
});

describe("what a screen's Liner Notes reads as the window does", () => {
  it("tells both of an album's DR, the measured facts remade and an artist's picture chosen", () => {
    const entry = { dr: 12 } as unknown as AlbumDr;
    broadcast.broadcastAlbumDrs([{ key: "k", entry }]);
    broadcast.broadcastAnalysisStats();
    broadcast.broadcastArtistPicture("Band");
    expect(screens).toEqual([
      { kind: "albumDr", key: "k", entry },
      { kind: "analysisStats" },
      { kind: "artistPicture", name: "Band" },
    ]);
    expect(h.windows).toEqual(screens);
  });
});

describe("the listening record's pushes", () => {
  it("tell the windows and the second screens of a play as it is counted", () => {
    broadcast.wireListeningPushes();
    const event = { kind: "play", at: 1 } as unknown as ListeningEvent;
    h.event?.(event);
    expect(screens).toEqual([{ kind: "playEvent", event }]);
    expect(h.windows).toEqual(screens);
  });

  it("tell both of the counts read afresh once the record is cleared", () => {
    const data = emptyPlayStats();
    broadcast.broadcastPlayStats(data);
    expect(screens).toEqual([{ kind: "playStats", data }]);
    expect(h.windows).toEqual(screens);
  });
});
