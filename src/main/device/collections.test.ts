import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, favoriteKey, type AppSettings, type RecentTrack } from "@shared/model";
import type { PushMessage } from "@shared/ipc";
import type { ZonePlayState } from "@shared/smoip";

// WHAT GOES IN RECENTLY PLAYED, and how a cover that won't last is kept: asked for a moment after the
// track starts, and again while that track is still the latest.
let settings: AppSettings;
vi.mock("../data/persist", () => ({ getSettings: () => settings }));
const caught: Array<{ at: number; art: string | null }> = [];
let keeps = true;
vi.mock("../lookups/recentArt", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  decorateRecents: (list: unknown) => list,
  captureRecentArt: (e: RecentTrack) => {
    caught.push({ at: Date.now(), art: e.artUrl });
    return Promise.resolve(keeps);
  },
}));
const hearts: unknown[][] = [];
vi.mock("../lookups/lbHearts", () => ({
  heartChanged: (...args: unknown[]) => void hearts.push(args),
}));
const { Collections } = await import("./collections");
const { getRecents } = await import("../data/recents");
const { CAPTURE_DELAY_MS, RECAPTURE_MS } = await import("../lookups/recentArt");

const pushed: PushMessage[] = [];
const collections = new Collections((m) => void pushed.push(m));
const nowPlaying = { source: { id: "MEDIA_PLAYER", name: "Media" } } as never;
const play = (
  metadata: object | null,
  over: object = {},
  ctx: Parameters<typeof collections.recordRecentlyPlayed>[1] = { nowPlaying, streamer: "udn" },
): void =>
  collections.recordRecentlyPlayed(
    { state: "play", queue_id: 4, metadata, ...over } as unknown as ZonePlayState,
    ctx,
  );
const song = (title: string, over: object = {}) => ({ title, artist: "Band", ...over });

beforeEach(() => {
  vi.useFakeTimers();
  settings = structuredClone(DEFAULT_SETTINGS);
  collections.clearRecents();
  pushed.length = caught.length = hearts.length = 0;
  keeps = true;
});

describe("a track that plays", () => {
  it("is logged with everything the streamer says of it, and every window told", () => {
    play(song("One", { album: "Record", art_url: "a.jpg", source: "USB", radio_id: 7 }));
    expect(getRecents()).toEqual([
      {
        at: Date.now(),
        title: "One",
        artist: "Band",
        album: "Record",
        station: null,
        artUrl: "a.jpg",
        source: "Media",
        sourceId: "USB",
        queueId: 4,
        isRadio: false,
        radioId: 7,
        session: null,
        streamer: "udn",
      },
    ]);
    expect(pushed.map((p) => p.kind)).toEqual(["recents"]);
  });

  it("names its source by the player's when it doesn't say", () => {
    play(song("One"));
    expect(getRecents()[0]).toMatchObject({ sourceId: "MEDIA_PLAYER", source: "Media" });
    play(
      song("Two", { source: "AIRPLAY" }),
      { queue_id: undefined },
      {
        nowPlaying: null,
        streamer: null,
      },
    );
    expect(getRecents()[0]).toMatchObject({
      sourceId: "AIRPLAY",
      source: "AIRPLAY",
      queueId: null,
      session: "src:AIRPLAY",
      artUrl: null,
      album: null,
    });
  });

  it("is logged while it buffers, never paused or stopped, or with the list off", () => {
    play(song("One"), { state: "buffering" });
    for (const state of ["pause", "stop", "connecting"]) play(song("Two"), { state });
    play(null);
    settings.recents = false;
    play(song("Three"));
    expect(getRecents().map((r) => r.title)).toEqual(["One"]);
  });

  it("a station is one session, by its name, song or no song", () => {
    play({ station: "Jazz FM", class: "stream.radio" }, { queue_id: undefined });
    expect(getRecents()[0]).toMatchObject({
      title: null,
      station: "Jazz FM",
      isRadio: true,
      session: "radio:Jazz FM",
    });
    play({ class: "stream.radio" }, { queue_id: undefined });
    play({ artist: "Band" });
    expect(getRecents()).toHaveLength(1);
  });
});

describe("a cover that won't last", () => {
  const secs = (): number[] => caught.map((c) => c.at);

  it("is asked for once the track has settled, as it is by then", async () => {
    const start = Date.now();
    play(song("One", { art_url: "the last track's" }));
    await vi.advanceTimersByTimeAsync(CAPTURE_DELAY_MS / 2);
    play(song("One", { art_url: "its own" }));
    await vi.advanceTimersByTimeAsync(200_000);
    expect(caught[0]).toEqual({ at: start + CAPTURE_DELAY_MS, art: "its own" });
  });

  it("is asked for again after each wait until it is kept, then no more", async () => {
    keeps = false;
    const start = Date.now();
    play(song("One"));
    await vi.advanceTimersByTimeAsync(400_000);
    const at = RECAPTURE_MS.reduce(
      (all, w) => [...all, all.at(-1)! + w],
      [start + CAPTURE_DELAY_MS],
    );
    expect(secs()).toEqual(at);
    caught.length = 0;
    keeps = true;
    play(song("Two"));
    await vi.advanceTimersByTimeAsync(400_000);
    expect(caught).toHaveLength(1);
  });

  it("isn't asked for once another track is the latest, or the log is cleared", async () => {
    keeps = false;
    play(song("One", { art_url: "one" }));
    await vi.advanceTimersByTimeAsync(CAPTURE_DELAY_MS + 10);
    play(song("Two", { art_url: "two" }));
    await vi.advanceTimersByTimeAsync(CAPTURE_DELAY_MS + 10);
    collections.clearRecents();
    await vi.advanceTimersByTimeAsync(400_000);
    expect(caught.map((c) => c.art)).toEqual(["one", "two"]);
  });
});

describe("a heart taken off", () => {
  it("is the one of its key, told to ListenBrainz as itself", () => {
    const fav = (title: string, addedAt: number) =>
      ({ kind: "track", title, artist: "Band", album: null, addedAt }) as never;
    collections.favoriteAdd(fav("One", 1));
    const list = collections.favoriteAdd(fav("Two", 2));
    hearts.length = 0;
    const mine = list.find((f) => f.kind === "track" && f.title === "One")!;
    const key = collections.favoriteRemove("no such key");
    expect(key).toHaveLength(2);
    expect(hearts).toEqual([[undefined, key]]);
    hearts.length = 0;
    collections.favoriteRemove(favoriteKey(mine));
    expect(hearts[0][0]).toMatchObject({ title: "One" });
    expect(pushed.at(-1)).toMatchObject({ kind: "favorites", data: [{ title: "Two" }] });
  });
});
