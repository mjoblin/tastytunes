import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { startFakeStreamer, type FakeStreamer } from "./__fixtures__/fakeStreamer";
import { LARGE_QUEUE_TRACKS } from "@shared/model";
import {
  browse,
  LargeQueueError,
  ObjectGoneError,
  audioResUrl,
  presetSave,
  probeObject,
  queueAdd,
  refreshServers,
  resAudioFacts,
  search,
  serversListed,
  streamersAt,
} from "./upnpBrowser";
import { flacRes } from "../servers/demo/upnpShapes";

describe("search: the live search on a server that answers 150 at a time", () => {
  let server: FakeStreamer;

  beforeAll(async () => {
    server = await startFakeStreamer({ searchPaged: true });
    await refreshServers(server.host);
  });

  afterAll(() => server.stop());

  it("pages through to the server's total", async () => {
    const before = server.searchCalls;
    const r = await search(server.host, "mock-udn-1", "mock");
    const asked = server.searchCalls - before;
    const artists = r.items.filter((n) => n.isContainer && /person|Artist/.test(n.upnpClass));
    expect(r.items.length).toBe(r.total);
    expect(artists.length).toBeGreaterThan(150);
    expect(asked).toBeGreaterThan(3);
  });
});

describe("search: a server that answers every search with its whole library", () => {
  it("gives what the words find, each kind once, as a server that heeds them does", async () => {
    const [blind, heeding] = [
      await startFakeStreamer({ searchBlind: true, artists: 4 }),
      await startFakeStreamer({ artists: 4 }),
    ];
    try {
      await refreshServers(heeding.host);
      const want = await search(heeding.host, "mock-udn-1", "formula");
      await refreshServers(blind.host);
      const everything = await search(blind.host, "mock-udn-1", "");
      const got = await search(blind.host, "mock-udn-1", "formula");
      const ids = (r: typeof got): string[] => r.items.map((n) => n.id).sort();
      expect(want.items.length).toBeGreaterThan(0);
      expect(ids(got)).toEqual(ids(want));
      expect(got.total).toBe(got.items.length);
      expect(got.items.length).toBeLessThan(everything.items.length);
    } finally {
      await blind.stop();
      await heeding.stop();
    }
  });
});

describe("serversListed: the server listing in flight, however long it takes", () => {
  it("waits with no cap of its own, and settles when the listing does", async () => {
    const server = await startFakeStreamer({ holdUpnp: true, artists: 4 });
    try {
      const listed = refreshServers(server.host);
      let settled = false;
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const waited = serversListed().then(() => {
        settled = true;
      });
      // a minute on the clock: a cap of any length short of it would have answered by now
      await vi.advanceTimersByTimeAsync(60_000);
      vi.useRealTimers();
      expect(settled).toBe(false);
      server.releaseUpnp();
      expect((await listed).map((s) => s.udn)).toEqual(["mock-udn-1"]);
      await waited;
      expect(settled).toBe(true);
    } finally {
      vi.useRealTimers();
      await server.stop();
    }
  });
});

describe("a blank is not an object: Asset's answer for an id it no longer has", () => {
  it("reads a re-minted album as missing, and refuses to save the blank to a preset", async () => {
    const server = await startFakeStreamer({ assetIds: true, artists: 4 });
    try {
      await refreshServers(server.host);
      const found = await search(server.host, "mock-udn-1", "Amber Nights");
      const album = found.items.find((n) => n.isContainer && n.title === "Amber Nights");
      expect(album?.id).toMatch(/^g1~/);
      if (!album) return;
      expect(await probeObject(server.host, "mock-udn-1", album.id)).toBe("present");
      server.remint();
      // HTTP 200 and a container "-1" with an empty title: the id is gone
      expect(await probeObject(server.host, "mock-udn-1", album.id)).toBe("missing");
      await expect(presetSave(server.host, "mock-udn-1", album.id, 90)).rejects.toBeInstanceOf(
        ObjectGoneError,
      );
    } finally {
      await server.stop();
    }
  });
});

describe("browse: an album whose id has moved", () => {
  it("fails with no titles to find it by, and with them gives its tracks, never the root's folders", async () => {
    // the streamer's own drive, every id new after a standby
    const server = await startFakeStreamer({ searchCaps: "", rotatingIds: true, artists: 4 });
    try {
      await refreshServers(server.host);
      const found = async (): Promise<{ id: string; titles: string[] } | null> => {
        const into = async (id: string | null, path: string[]): ReturnType<typeof found> => {
          for (const n of await browse(server.host, "mock-udn-1", id, path)) {
            if (!n.isContainer) continue;
            const at = [...path, n.title];
            if (n.title === "Amber Nights") return { id: n.id, titles: at };
            const deeper = at.length < 3 ? await into(n.id, at) : null;
            if (deeper) return deeper;
          }
          return null;
        };
        return into(null, []);
      };
      const album = (await found())!;
      server.rotate();
      await expect(browse(server.host, "mock-udn-1", album.id, [])).rejects.toThrow();
      const tracks = await browse(server.host, "mock-udn-1", album.id, album.titles);
      expect(tracks.length).toBeGreaterThan(0);
      expect(tracks.every((n) => !n.isContainer && n.album === "Amber Nights")).toBe(true);
    } finally {
      await server.stop();
    }
  });
});

describe("queueAdd: the large-queue guard (S77's static pin, a unit since 0.13.0-rc.6)", () => {
  it("counts a container first and refuses one over LARGE_QUEUE_TRACKS unless confirmed", async () => {
    const server = await startFakeStreamer({ artists: LARGE_QUEUE_TRACKS + 1 });
    try {
      await refreshServers(server.host);
      const refused: unknown = await queueAdd(
        server.host,
        "mock-udn-1",
        "lib-artists",
        "REPLACE",
      ).catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(LargeQueueError);
      expect(refused instanceof LargeQueueError ? refused.tracks : 0).toBeGreaterThan(
        LARGE_QUEUE_TRACKS,
      );
      expect(server.queueAdds).toBe(0);
      await queueAdd(server.host, "mock-udn-1", "lib-artists", "REPLACE", undefined, {
        confirmLarge: true,
      });
      expect(server.queueAdds).toBe(1);
    } finally {
      await server.stop();
    }
  });
});

describe("audioResUrl: where a track's file is", () => {
  it("is null for an object with no audio, and undefined when the server couldn't say", async () => {
    const server = await startFakeStreamer({ artists: 4 });
    try {
      await refreshServers(server.host);
      const found = await search(server.host, "mock-udn-1", "Amber Nights");
      const album = found.items.find((n) => n.isContainer && n.title === "Amber Nights");
      expect(await audioResUrl(server.host, "mock-udn-1", album?.id ?? "")).toBeNull();
      expect(await audioResUrl(server.host, "mock-udn-1", "no-such-track")).toBeUndefined();
    } finally {
      await server.stop();
    }
    expect(await audioResUrl(server.host, "mock-udn-1", "0")).toBeUndefined();
  });
});

describe("resAudioFacts: what a track's resource says of its audio", () => {
  it("reads the length, the sample rate and the channels the server gives", () => {
    const attrs = /<res\b([^>]*)>/.exec(flacRes(372, "http://nas/a.flac"))?.[1] ?? "";
    expect(resAudioFacts(attrs)).toEqual({ secs: 372, rate: 44100, channels: 2 });
    expect(resAudioFacts('protocolInfo="http-get:*:audio/mpeg:*"')).toEqual({
      secs: null,
      rate: null,
      channels: null,
    });
  });
});

describe("a streamer's own drive", () => {
  it("is known by the streamer's address, a name it was connected by, or another streamer's", async () => {
    const server = await startFakeStreamer({ artists: 1 });
    const port = server.host.split(":")[1];
    const own = async (host: string) => {
      const [s] = await refreshServers(host);
      return [s.isStreamer, s.elsewhere];
    };
    try {
      expect(await own(server.host)).toEqual([true, undefined]);
      expect(await own(`localhost:${port}`)).toEqual([true, undefined]);
      streamersAt(() => ["10.0.0.9"]);
      expect(await own(server.host)).toEqual([true, undefined]);
    } finally {
      streamersAt(() => []);
      await server.stop();
    }
  });
});
