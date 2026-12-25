import { afterEach, describe, expect, it } from "vitest";
import { albumStart, type MediaIndexPools, type MediaNode } from "@shared/model";
import {
  startFakeStreamer,
  type FakeStreamer,
  type FakeStreamerOptions,
} from "./__fixtures__/fakeStreamer";
import { playAlbum, type AlbumPlayer } from "./albumPlay";
import { ensureFresh, pools, rebuild } from "./mediaIndex";
import { LargeQueueError, queueAdd, refreshServers } from "./upnpBrowser";

// One album play for every surface, against the fake streamer and its media server: what reaches
// the queue, from which track, and under which id once the server has moved its things.
const UDN = "mock-udn-1";
let server: FakeStreamer;
/** What happened, in order: "wake", then each queue write that landed. */
let did: string[];
let on: AlbumPlayer;

const start = async (opts: FakeStreamerOptions): Promise<MediaIndexPools> => {
  server = await startFakeStreamer({ artists: 3, ...opts });
  did = [];
  on = {
    host: server.host,
    ensureAwake: () => Promise.resolve(void did.push("wake")),
    queueAdd: async (udn, id, action, from, o) => {
      await queueAdd(server.host, udn, id, action, from, o);
      did.push([action, id, from].filter(Boolean).join(" "));
    },
  };
  const servers = await refreshServers(server.host);
  ensureFresh(server.host, servers);
  await rebuild(server.host, servers[0]);
  const pool = pools().find((p) => p.udn === UDN);
  if (!pool) throw new Error("no index was built");
  return pool;
};
const album = (pool: MediaIndexPools, title: string): MediaNode => {
  const found = pool.albums.find((a) => a.title === title);
  if (!found) throw new Error(`no ${title}`);
  return found;
};
afterEach(() => server.stop());

describe("an album played", () => {
  it("wakes the streamer, then replaces the queue from the album's first track", async () => {
    const amber = album(await start({}), "Amber Nights");
    const played = await playAlbum(on, UDN, amber.id);
    expect(played).toEqual({
      ok: true,
      id: "alb-1",
      from: { title: "Mock Track 1", place: 1 },
    });
    expect(did).toEqual(["wake", "PLAY_FROM_HERE alb-1 alb-1-t1"]);
  });

  it("starts from the track named, a reprise of the same title told apart by its place", async () => {
    const amber = album(await start({}), "Amber Nights");
    const reprise = { id: "from-a-search", title: "Mock Track 7", trackNumber: 8 };
    const played = await playAlbum(on, UDN, amber.id, {
      pick: (tracks) => albumStart(tracks, { track: reprise }),
    });
    expect(played).toMatchObject({ ok: true, from: { title: "Mock Track 7", place: 8 } });
    expect(did[1]).toBe("PLAY_FROM_HERE alb-1 alb-1-t8");
  });

  it("queues nothing when the album has no such track, and says how many it has", async () => {
    const amber = album(await start({}), "Amber Nights");
    const played = await playAlbum(on, UDN, amber.id, {
      pick: (tracks) => albumStart(tracks, { place: 9 }),
    });
    expect(played).toEqual({ ok: false, why: "no-track", tracks: 8 });
    expect(did).toEqual(["wake"]);
  });

  it("queues a container with no tracks of its own whole, a large one only once agreed to", async () => {
    await start({ artists: 201 });
    await expect(playAlbum(on, UDN, "lib-artists")).rejects.toBeInstanceOf(LargeQueueError);
    expect(did).toEqual(["wake"]);
    expect(await playAlbum(on, UDN, "lib-artists", { confirmLarge: true })).toEqual({
      ok: true,
      id: "lib-artists",
      from: null,
    });
    expect(did.at(-1)).toBe("REPLACE lib-artists");
  });
});

describe("an album whose server moved its things", () => {
  it("is found again on the streamer's own drive, and played under its new id", async () => {
    const amber = album(await start({ searchCaps: "", rotatingIds: true }), "Amber Nights");
    expect(amber.id).toBe("26:alb-1");
    server.rotate();
    expect(await playAlbum(on, UDN, amber.id)).toMatchObject({ ok: true, id: "27:alb-1" });
    expect(did.at(-1)).toBe("PLAY_FROM_HERE 27:alb-1 27:alb-1-t1");
  });

  it("is found again where the server gave every id anew with nothing said", async () => {
    const amber = album(await start({ assetIds: true }), "Amber Nights");
    server.remint();
    const played = await playAlbum(on, UDN, amber.id, {
      pick: (tracks) => albumStart(tracks, { place: 3 }),
    });
    expect(played).toMatchObject({ ok: true, id: "g2~alb-1", from: { place: 3 } });
    expect(did.at(-1)).toBe("PLAY_FROM_HERE g2~alb-1 g2~alb-1-t3");
  });

  it("is found by the titles that lead to it when no index holds it", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    const titlePath = ["Music", "Amber Nights"];
    expect(await playAlbum(on, UDN, "9:never-indexed", { titlePath })).toMatchObject({
      ok: true,
      id: "26:alb-1",
    });
  });

  it("is said to be gone when nothing finds it, with nothing queued", async () => {
    await start({ searchCaps: "", rotatingIds: true });
    const played = await playAlbum(on, UDN, "9:never", { titlePath: ["Music", "No Such Album"] });
    expect(played).toEqual({ ok: false, why: "gone", tracks: 0 });
    expect(did).toEqual(["wake"]);
  });
});
