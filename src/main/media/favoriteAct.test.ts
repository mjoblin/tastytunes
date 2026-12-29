import { afterEach, describe, expect, it, vi } from "vitest";
import type { Favorite, FavoriteMedia } from "@shared/model";
import {
  startFakeStreamer,
  type FakeStreamer,
  type FakeStreamerOptions,
} from "./__fixtures__/fakeStreamer";
import type { AlbumPlayer } from "./albumPlay";
import { actOnFavorite } from "./favoriteAct";
import { ensureFresh, healAhead, pools, rebuild } from "./mediaIndex";
import { LargeQueueError, queueAdd, refreshServers } from "./upnpBrowser";

// One way to find a favorite and act on it, against the fake streamer and its media server.
const UDN = "mock-udn-1";
let server: FakeStreamer;
let did: string[];
let healed: Array<Partial<Favorite>>;
let on: AlbumPlayer;
const heal = (patch: Partial<Favorite>): void => void healed.push(patch);

const start = async (opts: FakeStreamerOptions): Promise<void> => {
  server = await startFakeStreamer({ artists: 3, ...opts });
  did = [];
  healed = [];
  on = {
    host: server.host,
    ensureAwake: () => Promise.resolve(),
    queueAdd: async (udn, id, action, from, o) => {
      await queueAdd(server.host, udn, id, action, from, o);
      did.push([action, id, from].filter(Boolean).join(" "));
    },
  };
  const servers = await refreshServers(server.host);
  ensureFresh(server.host, servers);
  await rebuild(server.host, servers[0]);
};
const heart = (over: Partial<FavoriteMedia>): FavoriteMedia => ({
  kind: "album",
  addedAt: 1,
  title: "Amber Nights",
  artist: "The Mock Artists",
  album: null,
  artUrl: null,
  serverUdn: UDN,
  serverName: "Mock Evo",
  objectId: "alb-1",
  titlePath: null,
  ...over,
});
afterEach(async () => {
  vi.restoreAllMocks();
  await server.stop();
});
/** Every request the media server gets from here on, by what it asks; with `renamed`, an object
 *  asked for alone answers with that before its title. */
const asked = (renamed = ""): string[] => {
  const real = globalThis.fetch;
  const out: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const body = typeof init?.body === "string" ? init.body : "";
    const ask = /<u:(\w+)/.exec(body)?.[1];
    if (ask) out.push(/<BrowseFlag>(\w+)/.exec(body)?.[1] ?? ask);
    const res = await real(url, init);
    if (!renamed || out.at(-1) !== "BrowseMetadata") return res;
    const title = "&lt;dc:title&gt;";
    return new Response((await res.text()).replaceAll(title, title + renamed), res);
  });
  return out;
};

describe("a media favorite, found and acted on", () => {
  it("plays an album from its first track and a track now, by the id its heart holds", async () => {
    await start({});
    expect(await actOnFavorite(on, heart({}), { kind: "play" }, { heal })).toMatchObject({
      result: "ok",
      by: "id",
      objectId: "alb-1",
    });
    const song = heart({ kind: "track", title: "Mock Track 2", objectId: "alb-1-t2" });
    await actOnFavorite(on, song, { kind: "play" }, { heal });
    expect(did).toEqual(["PLAY_FROM_HERE alb-1 alb-1-t1", "PLAY_NOW alb-1-t2"]);
    expect(healed).toEqual([]);
  });

  it("finds one whose id is gone by its content, and tells its heart the new id", async () => {
    await start({});
    const lost = heart({ objectId: "alb-old", durationSecs: null });
    const got = await actOnFavorite(on, lost, { kind: "queue", action: "APPEND" }, { heal });
    expect(got).toMatchObject({ result: "healed", by: "search", objectId: "alb-1" });
    expect(did).toEqual(["APPEND alb-1"]);
    expect(healed).toHaveLength(1);
    expect(healed[0]).toMatchObject({ objectId: "alb-1", serverUdn: UDN, titlePath: null });
  });

  it("finds one on the streamer's own drive, which can't be searched, after its ids moved", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    server.rotate();
    const got = await actOnFavorite(
      on,
      heart({ objectId: "26:alb-1" }),
      { kind: "play" },
      { heal },
    );
    expect(got).toMatchObject({ result: "healed", by: "id", objectId: "27:alb-1" });
    expect(healed).toEqual([{ objectId: "27:alb-1" }]);
  });

  it("finds an album and a track on the streamer's own drive once its index has moved to the new ids", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    server.rotate();
    await healAhead(server.host);
    expect(pools()[0].albums.some((a) => a.id === "27:alb-1")).toBe(true);
    const album = heart({ objectId: "26:alb-1" });
    expect(await actOnFavorite(on, album, { kind: "play" }, { heal })).toMatchObject({
      result: "healed",
      by: "search",
      objectId: "27:alb-1",
    });
    const song = heart({ kind: "track", title: "Mock Track 2", objectId: "26:alb-1-t2" });
    expect(await actOnFavorite(on, song, { kind: "play" }, { heal })).toMatchObject({
      result: "healed",
      objectId: "27:alb-1-t2",
    });
    expect(did).toEqual(["PLAY_FROM_HERE 27:alb-1 27:alb-1-t1", "PLAY_NOW 27:alb-1-t2"]);
    expect(healed.map((h) => "objectId" in h && h.objectId)).toEqual(["27:alb-1", "27:alb-1-t2"]);
  });

  it("finds one hearted as it played, which names no server, in the drive's index", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    const song = heart({
      kind: "track",
      title: "Mock Track 2",
      album: "Amber Nights",
      serverUdn: null,
      serverName: null,
      objectId: null,
    });
    // the drive's ids are new since its index was made, and nothing has moved the index yet
    server.rotate();
    const asks = asked();
    expect(await actOnFavorite(on, song, { kind: "play" }, { heal })).toMatchObject({
      result: "healed",
      serverUdn: UDN,
      objectId: "27:alb-1-t2",
    });
    expect(did).toEqual(["PLAY_NOW 27:alb-1-t2"]);
    // the drive's top level to learn the new ids by, and no walk
    expect(asks.filter((a) => a === "BrowseDirectChildren")).toHaveLength(1);
  });

  it("asks the streamer's own drive nothing for one its index doesn't hold", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    const asks = asked();
    const gone = heart({ title: "Never Ripped", serverUdn: null, objectId: null });
    expect(await actOnFavorite(on, gone, { kind: "play" }, { heal })).toEqual({
      result: "missing",
    });
    expect(asks.filter((a) => a.startsWith("Browse"))).toEqual([]);
  });

  it("passes over the streamer's own drive rather than walk it when its index can't be moved", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    const before = pools()[0];
    server.rotate();
    // the drive answers under its new ids, with something else at each of them
    const asks = asked("Not ");
    const album = heart({ serverUdn: null, objectId: null });
    expect(await actOnFavorite(on, album, { kind: "play" }, { heal })).toEqual({
      result: "missing",
    });
    expect(asks.filter((a) => a === "BrowseDirectChildren")).toHaveLength(1);
    expect(pools()[0]).toBe(before);
    expect(did).toEqual([]);
  });

  it("plays another server's copy while its own is away, its heart left as it is", async () => {
    await start({});
    const away = heart({ serverUdn: "a-nas-that-is-off", objectId: "x1" });
    const got = await actOnFavorite(on, away, { kind: "play" }, { heal });
    expect(got).toMatchObject({ result: "ok", by: "search", serverUdn: UDN });
    expect(healed).toEqual([]);
  });

  it("never takes a track of the same name on another album", async () => {
    await start({});
    const song = heart({
      kind: "track",
      title: "Mock Track 2",
      album: "Another Album",
      objectId: "gone",
    });
    expect(await actOnFavorite(on, song, { kind: "play" }, { heal })).toEqual({
      result: "missing",
    });
    expect(did).toEqual([]);
  });

  it("finds a compilation's song saved under its album's artist", async () => {
    await start({});
    const { title } = pools()[0].tracks.find((t) => t.artist === "Citizen Band") ?? { title: "" };
    const song = heart({
      kind: "track",
      title,
      artist: "Various Artists",
      album: "Godzone Mix",
      serverUdn: null,
      serverName: null,
      objectId: null,
    });
    expect(await actOnFavorite(on, song, { kind: "play" }, { heal })).toMatchObject({
      result: "healed",
      by: "search",
    });
    expect(did).toHaveLength(1);
  });

  it("only finds it when that is what was asked, nothing queued", async () => {
    await start({});
    expect(await actOnFavorite(on, heart({}), { kind: "find" })).toMatchObject({
      result: "ok",
      objectId: "alb-1",
    });
    expect(did).toEqual([]);
  });

  it("lets a large album's question through rather than look elsewhere", async () => {
    await start({ artists: 201 });
    const big = heart({ title: "Artists", artist: null, objectId: "lib-artists" });
    await expect(actOnFavorite(on, big, { kind: "play" }, { heal })).rejects.toBeInstanceOf(
      LargeQueueError,
    );
  });
});

describe("a favorite only looked for", () => {
  it("is found by its id, played nowhere, an album and a track alike", async () => {
    await start({});
    for (const fav of [
      heart({}),
      heart({ kind: "track", title: "Mock Track 2", objectId: "alb-1-t2" }),
    ])
      expect(await actOnFavorite(on, fav, { kind: "find" }, { heal })).toMatchObject({
        result: "ok",
        by: "id",
        objectId: fav.objectId,
      });
    expect([did, healed]).toEqual([[], []]);
  });

  it("isn't found under an id that has gone, and is by its content", async () => {
    await start({});
    const lost = heart({ kind: "track", title: "Mock Track 2", album: null, objectId: "gone" });
    const got = await actOnFavorite(on, lost, { kind: "find" }, { heal });
    expect(got).toMatchObject({ result: "healed", by: "search", objectId: "alb-1-t2" });
    expect(did).toEqual([]);
  });

  it("never wakes the streamer for its own drive, where an act does", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    let woke = 0;
    on.ensureAwake = () => Promise.resolve(void woke++);
    const album = heart({ serverUdn: null, objectId: null });
    expect(await actOnFavorite(on, album, { kind: "find" }, { heal })).toMatchObject({
      objectId: "26:alb-1",
    });
    expect(woke).toBe(0);
    await actOnFavorite(on, album, { kind: "queue", action: "APPEND" }, { heal });
    expect(woke).toBeGreaterThan(0);
  });

  it("told its new id, keeps the picture and length its heart had, and takes the found one's where it had none", async () => {
    await start({});
    const own = heart({ objectId: "gone", artUrl: "http://a.test/1.jpg", durationSecs: 7 });
    await actOnFavorite(on, own, { kind: "find" }, { heal });
    expect(healed[0]).toMatchObject({ artUrl: "http://a.test/1.jpg", durationSecs: 7 });
    const song = pools()[0].tracks.find((t) => t.id === "alb-1-t2")!;
    const bare = heart({ kind: "track", title: song.title, objectId: "gone", durationSecs: null });
    await actOnFavorite(on, bare, { kind: "find" }, { heal });
    expect(healed[1]).toMatchObject({ durationSecs: song.durationSecs });
  });
});
