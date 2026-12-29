import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaIndexPools, MediaNode } from "@shared/model";

// WHEN THE ALBUMS ARE MATCHED: once a while after launch, a minute after the libraries settle, an hour
// after one that went unanswered, and again once what ended it is back (the lookups, a streamer).
const app = {
  on: true,
  host: "h" as string | null,
  pools: [] as MediaIndexPools[],
  states: ["ready"],
  moved: 0,
  genres: { asked: 0, unanswered: 0 },
};
const kept = new Map<string, { release: string | null; untagged?: true; chosen?: true }>();
const releases = new Set<string>();
const later = new Set<string>();
const asked: Array<{ at: number; title: string }> = [];
const read: string[] = [];
let answer: (title: string) => unknown;
vi.mock("../data/persist", () => ({ getSettings: () => ({ artistInfo: app.on }) }));
vi.mock("../data/listeningRecord", () => ({
  listeningRecord: { readAll: () => Promise.resolve({ events: [] }) },
}));
vi.mock("../data/albumMatches", () => ({
  heldByLater: (c: { key: string }) => later.has(c.key),
  matchOf: (c: { key: string }) => kept.get(c.key),
}));
vi.mock("../media/mediaIndex", () => ({
  pools: () => app.pools,
  status: () => app.states.map((state) => ({ state })),
}));
vi.mock("./albumMatch", () => ({
  matchDeps: (host: string | null, how: unknown) => {
    expect(how).toEqual({ background: true });
    return { ask: host };
  },
  matchAlbum: (album: MediaNode, _t: unknown, how: unknown) => {
    expect(how).toEqual({ urgent: false, retag: true });
    asked.push({ at: Date.now(), title: album.title });
    const got = answer(album.title) as { release: string } | null;
    if (got) {
      kept.set(album.copy!.key, got);
      releases.add(got.release);
    }
    return Promise.resolve(got);
  },
}));
vi.mock("./releaseAnswers", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  releasesHaveRoom: () => true,
  releaseKept: (r: string) => releases.has(r),
  releaseAnswer: (r: string) => {
    read.push(r);
    return Promise.resolve(answer(r));
  },
  keepRelease: (got: { release: string }) => void releases.add(got.release),
  matchedGroupOf: (c: { key: string }) => kept.get(c.key)?.release ?? null,
}));
const groups: string[][] = [];
vi.mock("./groupGenres", () => ({
  genrePassDeps: (of: () => string[]) => of,
  runGenrePass: (of: () => string[]) => {
    groups.push(of());
    return Promise.resolve(app.genres);
  },
}));
vi.mock("./choiceFollows", () => ({ followRetags: () => app.moved }));

let pass: typeof import("./albumMatchPass");
const said: string[] = [];
const MINUTE = 60_000;
const LAUNCH = 2 * MINUTE;
const HOUR = 60 * MINUTE;
const go = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);
const start = (): void =>
  pass.startAlbumMatchPass(
    () => app.host,
    (t) => void said.push(t),
  );
const titles = (): string[] => asked.map((a) => a.title);
/** A library of these albums, a track in each. */
const library = (...names: string[]): MediaIndexPools[] => {
  const node = (over: Partial<MediaNode>): MediaNode =>
    ({
      id: "x",
      artist: "Band",
      isContainer: false,
      upnpClass: "object.item.audioItem.musicTrack",
      durationSecs: 200,
      serverUdn: "s",
      ...over,
    }) as MediaNode;
  return [
    {
      udn: "s",
      serverName: "S",
      artists: [],
      albums: names.map((title) =>
        node({
          id: title,
          title,
          isContainer: true,
          upnpClass: "object.container.album.musicAlbum",
          copy: { key: `band|${title}`, secs: 200, tracks: 1 },
        }),
      ),
      tracks: names.map((album) => node({ id: `${album}-1`, title: `${album} 1`, album })),
    },
  ];
};

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  pass = await import("./albumMatchPass");
  Object.assign(app, { on: true, host: "h", states: ["ready"], moved: 0 });
  app.pools = library("One", "Two");
  app.genres = { asked: 0, unanswered: 0 };
  kept.clear();
  releases.clear();
  later.clear();
  asked.length = read.length = said.length = groups.length = 0;
  answer = (title) => ({ release: `r-${title}` });
});
afterEach(() => vi.useRealTimers());

describe("the quiet pass over the albums", () => {
  it("waits for the launch to be over, matches each once, says so, and is done", async () => {
    const from = Date.now();
    start();
    start();
    await go(LAUNCH - 1);
    expect(asked).toEqual([]);
    await go(3 * HOUR);
    expect(asked.map((a) => [a.title, a.at - from])).toEqual([
      ["One", LAUNCH],
      ["Two", LAUNCH + 2000],
    ]);
    expect(said).toEqual([
      "album matches: 2 matched, 0 with no release agreeing, 0 left for a later session, 0 read again, 0 unanswered",
    ]);
    expect(groups).toEqual([["r-One", "r-Two"]]);
  });

  it("asks again for a match made without the files' tags, but not one a person chose, or a later version's", async () => {
    app.pools = library("One", "Two", "Three", "Four");
    kept.set("band|One", { release: "r1", untagged: true });
    kept.set("band|Two", { release: "r2", untagged: true, chosen: true });
    kept.set("band|Three", { release: null });
    later.add("band|Four");
    ["r1", "r2"].forEach((r) => releases.add(r));
    start();
    await go(LAUNCH + HOUR);
    expect(titles()).toEqual(["One"]);
  });

  it("reads again a matched release whose answer isn't kept, and says nothing with nothing done", async () => {
    kept.set("band|One", { release: "r1" });
    kept.set("band|Two", { release: "r2" });
    releases.add("r2");
    answer = (release) => ({ release });
    start();
    await go(LAUNCH + HOUR);
    expect([asked, read]).toEqual([[], ["r1"]]);
    expect(said[0]).toContain("1 read again");
    said.length = 0;
    pass.albumMatchPassAfterIndex();
    await go(HOUR);
    expect(said).toEqual([]);
  });

  it("asks again an hour after it ended for want of answers", async () => {
    app.pools = library(...Array.from({ length: 12 }, (_, i) => `A${i}`));
    answer = () => null;
    start();
    await go(LAUNCH + 30 * MINUTE);
    expect(asked).toHaveLength(8);
    expect(said[0]).toContain("8 unanswered (ended: unanswered)");
    answer = (title) => ({ release: `r-${title}` });
    await go(2 * HOUR);
    expect(kept.size).toBe(12);
  });

  it.each([
    ["the lookups", "lookups", () => (app.on = !app.on)],
    ["a streamer", "streamer", () => (app.host = app.host ? null : "h")],
  ] as const)(
    "waits for %s, and starts again a minute after it is back",
    async (_w, what, flip) => {
      flip();
      start();
      await go(LAUNCH + 5 * HOUR);
      expect(asked).toEqual([]);
      pass.albumMatchPassResume(what === "lookups" ? "streamer" : "lookups");
      flip();
      await go(HOUR);
      expect(asked).toEqual([]);
      pass.albumMatchPassResume(what);
      await go(MINUTE - 1);
      expect(asked).toEqual([]);
      await go(HOUR);
      expect(titles()).toEqual(["One", "Two"]);
      asked.length = 0;
      pass.albumMatchPassResume(what);
      await go(HOUR);
      expect(asked).toEqual([]);
    },
  );

  it("runs again a minute after the libraries settle, once more when asked for while under way", async () => {
    start();
    await go(LAUNCH + HOUR);
    asked.length = 0;
    app.pools = library("One", "Two", "Three");
    pass.albumMatchPassAfterIndex();
    await go(MINUTE - 1000);
    pass.albumMatchPassAfterIndex();
    await go(MINUTE - 1000);
    expect(asked).toEqual([]);
    await go(1000);
    expect(titles()).toEqual(["Three"]);
  });

  it("moves what was chosen by hand only once the libraries are read, and once for each reading", () => {
    app.moved = 2;
    start();
    app.states = ["ready", "building"];
    pass.albumMatchPassAfterIndex();
    expect(said).toEqual([]);
    app.states = ["ready", "ready"];
    pass.albumMatchPassAfterIndex();
    pass.albumMatchPassAfterIndex();
    expect(said).toEqual(["album matches: 2 chosen by hand kept for albums whose tags changed"]);
    app.pools = library("One");
    pass.albumMatchPassAfterIndex();
    expect(said).toHaveLength(2);
  });

  it("asks again an hour later when only the genres went unanswered", async () => {
    app.genres = { asked: 3, unanswered: 1 };
    start();
    await go(LAUNCH + MINUTE);
    expect(said.at(-1)).toBe("album genres: 3 release groups asked, 1 unanswered");
    app.genres = { asked: 0, unanswered: 0 };
    said.length = 0;
    await go(HOUR + MINUTE);
    expect(groups).toHaveLength(2);
    expect(said).toEqual([]);
    await go(5 * HOUR);
    expect(groups).toHaveLength(2);
  });
});
