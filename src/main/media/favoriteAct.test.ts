import { afterEach, describe, expect, it } from "vitest";
import type { Favorite, FavoriteMedia } from "@shared/model";
import {
  startFakeStreamer,
  type FakeStreamer,
  type FakeStreamerOptions,
} from "./__fixtures__/fakeStreamer";
import type { AlbumPlayer } from "./albumPlay";
import { actOnFavorite } from "./favoriteAct";
import { ensureFresh, rebuild } from "./mediaIndex";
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
afterEach(() => server.stop());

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
