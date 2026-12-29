import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// WHEN THE QUIET PASS RUNS: once a while after launch, again a minute after the libraries settle, an
// hour after one that went unanswered, and not at all while the lookups are off. One at a time.
const app = {
  on: true,
  room: true,
  known: new Set<string>(),
  unchecked: new Set<string>(),
  names: ["One", "Two", "Three"],
  readable: true,
};
const asked: Array<{ at: number; name: string }> = [];
let answer: (name: string) => Promise<unknown>;
vi.mock("../data/persist", () => ({ getSettings: () => ({ artistInfo: app.on }) }));
vi.mock("../data/listeningRecord", () => ({
  listeningRecord: {
    readAll: () =>
      app.readable
        ? Promise.resolve({ events: app.names.map((artist) => ({ kind: "play", artist })) })
        : Promise.reject(new Error("held")),
  },
}));
vi.mock("../media/mediaIndex", () => ({ pools: () => [] }));
vi.mock("./artistInfo", () => ({
  artistCacheHasRoom: () => app.room,
  artistMatchUnchecked: (name: string) => app.unchecked.has(name),
  knowsArtist: (name: string) => app.known.has(name),
  fetchArtistInfo: (name: string, force: boolean, how: string) => {
    expect([force, how]).toEqual([false, "background"]);
    asked.push({ at: Date.now(), name });
    return answer(name);
  },
}));
vi.mock("./libraryArtist", () => ({ summariesRead: () => Promise.resolve() }));

let pass: typeof import("./artistPrefetch");
const LAUNCH = 90_000;
const SETTLE = 60_000;
const HOUR = 60 * 60_000;
const go = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const names = (): string[] => asked.map((a) => a.name);
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  pass = await import("./artistPrefetch");
  Object.assign(app, { on: true, room: true, known: new Set(), unchecked: new Set() });
  app.readable = true;
  asked.length = 0;
  answer = () => Promise.resolve(null);
});
afterEach(() => vi.useRealTimers());

describe("the quiet pass over the artists", () => {
  it("waits for the launch to be over, asks each once with a pause between, then is done", async () => {
    const start = Date.now();
    pass.startArtistPrefetch();
    pass.startArtistPrefetch();
    await go(LAUNCH - 1);
    expect(asked).toEqual([]);
    await go(3 * HOUR);
    expect(asked.map((a) => [a.name, a.at - start])).toEqual([
      ["One", LAUNCH],
      ["Two", LAUNCH + 2000],
      ["Three", LAUNCH + 4000],
    ]);
  });

  it("passes by an artist it knows, but not one whose match wants checking", async () => {
    app.known = new Set(["One", "Two"]);
    app.unchecked = new Set(["Two"]);
    pass.startArtistPrefetch();
    await go(LAUNCH + 60_000);
    expect(names()).toEqual(["Two", "Three"]);
  });

  it("asks again an hour later for the ones that went unanswered", async () => {
    let down = true;
    answer = (name) => {
      if (!down) app.known.add(name);
      return down && name === "Two" ? Promise.reject(new Error("busy")) : Promise.resolve({ name });
    };
    app.names = ["Two"];
    pass.startArtistPrefetch();
    await go(LAUNCH + HOUR - 1);
    expect(names()).toEqual(["Two"]);
    down = false;
    await go(5 * HOUR);
    expect(names()).toEqual(["Two", "Two"]);
    app.names = ["One", "Two", "Three"];
  });

  it("runs a minute after the libraries last changed, and never before the launch is over", async () => {
    pass.artistPrefetchAfterIndex();
    await go(HOUR);
    expect(asked).toEqual([]);
    pass.startArtistPrefetch();
    await go(LAUNCH + 60_000);
    asked.length = 0;
    pass.artistPrefetchAfterIndex();
    await go(SETTLE - 1000);
    pass.artistPrefetchAfterIndex();
    await go(SETTLE - 1000);
    expect(asked).toEqual([]);
    await go(HOUR);
    expect(names()).toEqual(["One", "Two", "Three"]);
  });

  it("asked for while one is under way, runs once more after it", async () => {
    let release = (): void => {};
    answer = (name) => {
      app.known.add(name);
      return name === "One" && asked.length === 1
        ? new Promise((r) => (release = () => r(null)))
        : Promise.resolve(null);
    };
    pass.startArtistPrefetch();
    await go(LAUNCH);
    expect(names()).toEqual(["One"]);
    for (let i = 0; i < 3; i++) {
      pass.artistPrefetchAfterIndex();
      await go(SETTLE);
    }
    expect(names()).toEqual(["One"]);
    app.names = ["One", "Two", "Three", "Four"];
    release();
    await go(HOUR);
    expect(names()).toEqual(["One", "Two", "Three", "Four"]);
    app.names = ["One", "Two", "Three"];
  });

  it("asks nothing while the lookups are off, and starts again when they are turned on", async () => {
    app.on = false;
    pass.startArtistPrefetch();
    await go(LAUNCH + 5 * HOUR);
    expect(asked).toEqual([]);
    app.on = true;
    pass.artistPrefetchResume();
    await go(SETTLE + 60_000);
    expect(names()).toEqual(["One", "Two", "Three"]);
    // one that ran to its end has nothing to start again
    asked.length = 0;
    pass.artistPrefetchResume();
    await go(HOUR);
    expect(asked).toEqual([]);
  });

  it("turned off partway stops there, and goes on once on", async () => {
    answer = (name) => {
      app.known.add(name);
      app.on = asked.length > 1;
      return Promise.resolve(null);
    };
    pass.startArtistPrefetch();
    await go(LAUNCH + HOUR);
    expect(names()).toEqual(["One"]);
    app.on = true;
    pass.artistPrefetchResume();
    await go(HOUR);
    expect(names()).toEqual(["One", "Two", "Three"]);
  });

  it("with the record unreadable, or no room to keep an answer, asks nothing", async () => {
    app.readable = false;
    pass.startArtistPrefetch();
    await go(LAUNCH + HOUR);
    app.readable = true;
    app.room = false;
    pass.artistPrefetchAfterIndex();
    await go(HOUR);
    expect(asked).toEqual([]);
    app.room = true;
    pass.artistPrefetchAfterIndex();
    await go(HOUR);
    expect(asked).toHaveLength(3);
  });
});
