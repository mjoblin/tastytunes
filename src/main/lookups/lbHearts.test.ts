import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Favorite, FavoriteMedia, MediaIndexPools } from "@shared/model";

// What ListenBrainz is told of a heart: the recording it is of, loved or not any more, one at a
// time and the last word on a track the one sent; nothing with the switch off, and nothing of an
// album, a station or a track no recording is known for.
const ID = "6f42b2ab-8c4c-4d3f-8b9a-6f1f0f0b1a11";
const HELD = "6f42b2ab-8c4c-4d3f-8b9a-6f1f0f0b1a22";
let on = true;
let held: string | null = null;
let named: string | null = ID;
let answers: number[] = [];
let asked: string[] = [];
let sent: Array<{ recording_mbid: string; score: number }> = [];
let gate: Promise<void> | null = null;

vi.mock("../netlog", () => ({
  USER_AGENT: "test",
  loggedFetch: async (_service: string, url: string, init: RequestInit) => {
    expect((init.headers as Record<string, string>).authorization).toBe("Token t");
    if (url.includes("/1/metadata/lookup/")) {
      asked.push(new URL(url).search);
      return new Response(JSON.stringify(named ? { recording_mbid: named } : {}), { status: 200 });
    }
    await gate;
    const status = answers.shift() ?? 200;
    if (status === 0) throw new TypeError("fetch failed");
    sent.push(JSON.parse(init.body as string) as (typeof sent)[number]);
    return new Response("{}", { status });
  },
}));
vi.mock("../data/persist", () => ({ getSettings: () => ({ lbHearts: on }) }));
vi.mock("../data/secrets", () => ({
  hasSecret: () => true,
  getSecret: () => Promise.resolve("t"),
}));
vi.mock("../app/devOverride", () => ({ devOverride: () => undefined }));
vi.mock("../data/albumMatches", () => ({ matchOf: () => undefined }));
vi.mock("../media/mediaIndex", () => ({ pools: (): MediaIndexPools[] => [] }));
vi.mock("./releaseTrack", () => ({
  matchedTrackOf: () => Promise.resolve(held ? { track: { recording: { id: held } } } : null),
}));

const track = (title: string, over: Partial<FavoriteMedia> = {}): FavoriteMedia => ({
  kind: "track",
  addedAt: 1,
  title,
  artist: "Blur",
  album: "Blur",
  artUrl: null,
  serverUdn: null,
  serverName: null,
  objectId: null,
  titlePath: null,
  ...over,
});
/** Long enough for a heart's requests, a second apart and after a pause (lookups/askService). */
const settled = (): Promise<unknown> => vi.advanceTimersByTimeAsync(10_000);
const scores = (): number[] => sent.map((s) => s.score);

let heartChanged: (fav: Favorite | undefined, hearts: readonly Favorite[]) => void;
let sendHeartsWaiting: () => void;
/** The app quit and started again: nothing it held in memory is left. */
const startAgain = async (): Promise<void> => {
  vi.clearAllTimers();
  vi.resetModules();
  ({ heartChanged, sendHeartsWaiting } = await import("./lbHearts"));
  sent = [];
};
beforeEach(async () => {
  rmSync(join(app.getPath("userData"), "listenbrainz-waiting.json"), { force: true });
  on = true;
  held = null;
  named = ID;
  answers = [];
  asked = [];
  sent = [];
  gate = null;
  vi.useFakeTimers();
  vi.resetModules();
  ({ heartChanged, sendHeartsWaiting } = await import("./lbHearts"));
});
afterEach(() => vi.useRealTimers());

describe("a heart told to ListenBrainz", () => {
  it("is the recording its names find, loved when hearted and not when taken back", async () => {
    const song = track("Song 2");
    heartChanged(song, [song]);
    await settled();
    heartChanged(song, []);
    await settled();
    expect(sent).toEqual([
      { recording_mbid: ID, score: 1 },
      { recording_mbid: ID, score: 0 },
    ]);
    expect(asked[0]).toBe("?artist_name=Blur&recording_name=Song+2&release_name=Blur");
  });

  it("is the recording the library's matched album names, its names then not asked about", async () => {
    held = HELD;
    const song = track("Song 2");
    heartChanged(song, [song]);
    await settled();
    expect(sent).toEqual([{ recording_mbid: HELD, score: 1 }]);
    expect(asked).toEqual([]);
  });

  it("stays while another copy of the track is hearted", async () => {
    const cd = track("Song 2", { copy: "cd" });
    heartChanged(track("Song 2", { copy: "hi-res" }), [cd]);
    await settled();
    expect(scores()).toEqual([1]);
  });

  it("is nothing for an album, a station, a track with no artist or known to no one, or with the switch off", async () => {
    const album = track("Blur", { kind: "album" });
    heartChanged(album, [album]);
    heartChanged(track("Song 2", { artist: null }), []);
    heartChanged(undefined, []);
    named = null;
    heartChanged(track("Unknown"), []);
    await settled();
    on = false;
    named = ID;
    heartChanged(track("Song 2"), []);
    await settled();
    expect(sent).toEqual([]);
  });

  it("taken back while it was on its way is taken back there after", async () => {
    let open = (): void => undefined;
    gate = new Promise((r) => (open = r));
    const song = track("Song 2");
    heartChanged(song, [song]);
    await settled();
    heartChanged(song, []);
    await settled();
    expect(sent).toEqual([]);
    open();
    await settled();
    expect(scores()).toEqual([1, 0]);
  });

  it("not answered is tried again later, and with the next heart; refused, it is let go", async () => {
    answers = [0, 503];
    const one = track("Song 1");
    heartChanged(one, [one]);
    await settled();
    expect(sent).toEqual([]);
    const two = track("Song 2");
    // Song 1 busy, Song 2 taken
    heartChanged(two, [one, two]);
    await settled();
    expect(sent).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(sent).toHaveLength(3);
    answers = [400];
    heartChanged(track("Song 3"), []);
    await settled();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(sent).toHaveLength(4);
  });

  it("that couldn't be sent outlasts the app: the last word on each track is sent as it starts", async () => {
    answers = [0, 0, 0, 0];
    const [one, two] = [track("Song 1"), track("Song 2")];
    heartChanged(one, [one]);
    heartChanged(two, [one, two]);
    heartChanged(one, [two]);
    await settled();
    expect(sent).toEqual([]);
    answers = [];
    await startAgain();
    sendHeartsWaiting();
    await settled();
    expect(scores()).toEqual([1, 0]);
    await startAgain();
    sendHeartsWaiting();
    await settled();
    expect(sent).toEqual([]);
  });

  it("waits while the account is refused, and is let go once changed with the switch off", async () => {
    answers = [401];
    const [one, two] = [track("Song 1"), track("Song 2")];
    heartChanged(one, [one]);
    await settled();
    answers = [401, 401];
    heartChanged(two, [one, two]);
    await settled();
    on = false;
    heartChanged(two, [one]);
    on = true;
    await startAgain();
    answers = [];
    sendHeartsWaiting();
    await settled();
    expect(scores()).toEqual([1]);
    on = false;
    answers = [0];
    await startAgain();
    sendHeartsWaiting();
    await settled();
    expect(sent).toEqual([]);
  });
});
