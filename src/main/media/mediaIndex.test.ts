import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  describeProfileNote,
  type MediaIndexPools,
  type MediaNode,
  type MediaServerInfo,
} from "@shared/model";
import {
  startFakeStreamer,
  type FakeStreamer,
  type FakeStreamerOptions,
} from "./__fixtures__/fakeStreamer";
import {
  currentIdFor,
  ensureFresh,
  pools,
  poolsKept,
  rebuild,
  revalidate,
  sameNode,
  status,
} from "./mediaIndex";
import { refreshServers } from "./upnpBrowser";

describe("rebuild: the drive's folder albums", () => {
  // the streamer's USB server, built by a walk; each index is read off pools() when it is built
  const indexOf = async (opts: FakeStreamerOptions): Promise<MediaIndexPools | undefined> => {
    const drive = await startFakeStreamer({
      searchCaps: "",
      rotatingIds: true,
      artists: 3,
      ...opts,
    });
    try {
      const own = (await refreshServers(drive.host)).find((x) => x.udn === "mock-udn-1");
      if (!own) throw new Error("the fake streamer lists no server");
      await rebuild(drive.host, own);
      return pools().find((x) => x.udn === "mock-udn-1");
    } finally {
      await drive.stop();
    }
  };
  let usb: MediaIndexPools | undefined;
  let plain: MediaIndexPools | undefined;
  const of = (title: string): Array<string | null> | undefined =>
    usb?.albums.filter((a) => a.title === title).map((a) => a.artist);

  beforeAll(async () => {
    usb = await indexOf({ usbFolders: true });
    plain = await indexOf({});
  });

  it('gives the folder albums ("<artist> - <album>", no artist) their tracks\' artist and album name', () => {
    expect(usb?.albums.length ?? 0).toBeGreaterThan(40);
    expect(usb?.albums.every((a) => a.artist && !/ - /.test(a.title))).toBe(true);
    expect(of("Amber Nights")).toEqual(["The Mock Artists"]);
    expect(of("Godzone Mix")).toEqual(["Various Artists"]);
    expect(of("Dark Skies")).toHaveLength(2);
  });

  it("says so in the server's notes", () => {
    const note = usb?.profile?.notes.find((n) => n.kind === "albums-from-their-tracks");
    expect(note).toBeDefined();
    if (note?.kind !== "albums-from-their-tracks") return;
    expect(note.count).toBe(usb?.albums.length);
    expect(describeProfileNote(note)).toMatch(
      /listed without an artist took their artist and name from their tracks/,
    );
  });

  it("gives an album the server names no genre for its tracks', and leaves one it does", async () => {
    const quiet = await indexOf({ genresOnTracks: true });
    const genreOf = (p: MediaIndexPools | undefined): string[] | undefined =>
      p?.albums.find((a) => a.title === "Amber Nights")?.genre;
    expect(genreOf(plain)).toEqual(["Electronic"]);
    expect(genreOf(quiet)).toEqual(["Electronic"]);
  });

  it("leaves a server that credits its albums untouched: no note, the same titles and artists", () => {
    expect(plain?.profile?.notes.some((n) => n.kind === "albums-from-their-tracks")).toBe(false);
    const named = (p: MediaIndexPools | undefined): Array<[string, string | null]> | undefined =>
      p?.albums.map((a): [string, string | null] => [a.title, a.artist]).sort();
    expect(named(plain)).toEqual(named(usb));
  });
});

describe("a library re-minted under an unmoved counter (Asset, 0.13.0-rc.6)", () => {
  let server: FakeStreamer;
  let servers: MediaServerInfo[];
  let listed: MediaServerInfo | undefined;
  const own = (): MediaIndexPools | undefined => pools().find((p) => p.udn === "mock-udn-1");
  const amber = (): MediaNode | undefined => own()?.albums.find((a) => a.title === "Amber Nights");

  beforeAll(async () => {
    server = await startFakeStreamer({ assetIds: true, artists: 4 });
    servers = await refreshServers(server.host);
    ensureFresh(server.host, servers);
    listed = servers.find((x) => x.udn === "mock-udn-1");
    if (listed) await rebuild(server.host, listed);
  });

  afterAll(() => server.stop());

  it("is rebuilt on the next listing, though its counter did not move", async () => {
    expect(amber()?.id).toMatch(/^g1~/);
    server.remint();
    ensureFresh(server.host, servers);
    await vi.waitFor(() => expect(amber()?.id).toMatch(/^g2~/), { timeout: 10_000 });
  });

  it("finds a gone album and a gone track under their current ids", async () => {
    const album = amber();
    const track = own()?.tracks.find((t) => t.album === "Amber Nights" && t.trackNumber === 2);
    expect(album && track).toBeTruthy();
    if (!album || !track) return;
    server.remint();
    // the album's own rebuild, then the track traced through the index it replaced
    const nowAlbum = await currentIdFor(server.host, "mock-udn-1", album.id);
    const nowTrack = await currentIdFor(server.host, "mock-udn-1", track.id);
    expect(nowAlbum).toBe(amber()?.id);
    expect(nowAlbum).toMatch(/^g3~/);
    expect(nowTrack).toMatch(/^g3~/);
    expect(own()?.tracks.find((t) => t.id === nowTrack)?.title).toBe(track.title);
    expect(await currentIdFor(server.host, "mock-udn-1", "g3~no-such-album")).toBeNull();
  });

  // S83's static pin, a unit since 0.13.0-rc.6 (the Browse-built half is resolveContent.test.ts's)
  it("revalidates a search-built index by the id in hand, two askers sharing one rebuild", async () => {
    if (!listed) throw new Error("the fake streamer lists no server");
    const before = server.searchCalls;
    await rebuild(server.host, listed);
    const oneWalk = server.searchCalls - before;
    const held = amber()?.id ?? "";
    expect(await revalidate(server.host, "mock-udn-1", held)).toBe(false);
    server.remint();
    const asked = server.searchCalls;
    const both = await Promise.all([
      revalidate(server.host, "mock-udn-1", held),
      revalidate(server.host, "mock-udn-1", held),
    ]);
    expect(both).toEqual([true, true]);
    expect(server.searchCalls - asked).toBe(oneWalk);
    expect(amber()?.id).not.toBe(held);
  });
});

describe("a library that changes while it is being read", () => {
  it("is read again at the next look, what was added meanwhile not missed for a week", async () => {
    const server = await startFakeStreamer({ artists: 4 });
    try {
      const servers = await refreshServers(server.host);
      const own = servers.find((x) => x.udn === "mock-udn-1");
      if (!own) throw new Error("the fake streamer lists no server");
      const before = server.searchCalls;
      const read = rebuild(server.host, own);
      await vi.waitFor(() => expect(server.searchCalls).toBeGreaterThan(before), {
        timeout: 5000,
        interval: 1,
      });
      // an album lands: the server's counter moves with the read half done
      server.rotate();
      await read;
      const asked = server.searchCalls;
      ensureFresh(server.host, servers);
      await vi.waitFor(() => expect(server.searchCalls).toBeGreaterThan(asked + 1), {
        timeout: 5000,
      });
      await vi.waitFor(() => expect(status().some((x) => x.state === "building")).toBe(false));
      // read through with nothing moving, it stands
      const settled = server.searchCalls;
      ensureFresh(server.host, servers);
      await new Promise((r) => setTimeout(r, 400));
      expect(server.searchCalls).toBe(settled);
    } finally {
      await server.stop();
    }
  }, 15_000);
});

describe("sameNode: the node in a rebuilt index", () => {
  const node = (over: Partial<MediaNode>): MediaNode => ({
    id: "x",
    parentId: "p",
    title: "Manning Fireworks",
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    artUrl: "http://asset/aa/364127631829389/cover.jpg",
    artist: "MJ Lenderman",
    album: null,
    year: "2024",
    trackNumber: null,
    durationSecs: null,
    ...over,
  });
  const was = node({ id: "co648974" });

  it("finds an album by its picture, then by its title and artist", () => {
    const now = node({ id: "coEDD6" });
    expect(
      sameNode({ albums: [now, node({ id: "o", title: "Other", artUrl: "a" })], tracks: [] }, was)
        ?.id,
    ).toBe("coEDD6");
    const repictured = node({ id: "coNEW", artUrl: "http://asset/aa/1/cover.jpg" });
    expect(sameNode({ albums: [repictured], tracks: [] }, was)?.id).toBe("coNEW");
  });

  it("answers null for no match or more than one", () => {
    expect(sameNode({ albums: [], tracks: [] }, was)).toBeNull();
    const twins = [node({ id: "a", artUrl: null }), node({ id: "b", artUrl: null })];
    expect(sameNode({ albums: twins, tracks: [] }, node({ artUrl: null }))).toBeNull();
  });

  it("finds a track by its title, album and number", () => {
    const t = (id: string, n: number): MediaNode =>
      node({
        id,
        isContainer: false,
        upnpClass: "object.item.audioItem.musicTrack",
        title: "Rudolph",
        album: "Manning Fireworks",
        trackNumber: n,
      });
    expect(sameNode({ albums: [], tracks: [t("new3", 3), t("new4", 4)] }, t("old3", 3))?.id).toBe(
      "new3",
    );
  });
});

describe("a server that offers Search and refused it once", () => {
  it("is walked that time, and searched again at the next refresh", async () => {
    const server = await startFakeStreamer({ artists: 3 });
    const now = (): ReturnType<typeof status>[number] | undefined =>
      status().find((x) => x.udn === "mock-udn-1");
    try {
      const servers = await refreshServers(server.host);
      const listed = servers.find((x) => x.udn === "mock-udn-1");
      if (!listed) throw new Error("the fake streamer lists no server");
      await rebuild(server.host, listed);
      expect(now()?.strategy).toBe("search");
      // the library changes while the server refuses Search
      server.failSearchFrom(0);
      server.rotate();
      ensureFresh(server.host, servers);
      await vi.waitFor(() => expect(now()).toMatchObject({ state: "ready", strategy: "browse" }), {
        timeout: 5000,
      });
      // Search answers again, and the library changes once more
      server.failSearchFrom(null);
      server.rotate();
      ensureFresh(server.host, servers);
      await vi.waitFor(() => expect(now()).toMatchObject({ state: "ready", strategy: "search" }), {
        timeout: 5000,
      });
    } finally {
      await server.stop();
    }
  });
});

describe("a crawl the server stops answering partway, and one that can't count", () => {
  const own = (): MediaIndexPools | undefined => pools().find((p) => p.udn === "mock-udn-1");
  const built = async (server: FakeStreamer): Promise<MediaServerInfo> => {
    const listed = (await refreshServers(server.host)).find((x) => x.udn === "mock-udn-1");
    if (!listed) throw new Error("the fake streamer lists no server");
    return listed;
  };

  it("keeps the index there was when a rebuild stops partway", async () => {
    // 400 artists in pages of 150: the second page is where the server stops answering
    const server = await startFakeStreamer({ searchPaged: true, artists: 400 });
    try {
      const listed = await built(server);
      await rebuild(server.host, listed);
      expect(own()?.artists.length).toBe(400);
      server.failSearchFrom(150);
      await rebuild(server.host, listed);
      expect(own()?.artists.length).toBe(400);
      expect(own()?.profile?.notes ?? []).not.toContainEqual({ kind: "crawl-interrupted" });
      // and the Libraries card and an agent hear that the rebuild didn't finish, until one does
      const kept = (): ReturnType<typeof status>[number] | undefined =>
        status().find((x) => x.udn === "mock-udn-1");
      expect(kept()).toMatchObject({ state: "ready", artists: 400 });
      expect(kept()?.failure).toMatch(/stopped answering partway/);
      server.failSearchFrom(null);
      await rebuild(server.host, listed);
      expect(kept()?.failure).toBeUndefined();
    } finally {
      await server.stop();
    }
  });

  it("keeps the index there was when one kind stops answering from its first page", async () => {
    const server = await startFakeStreamer({ artists: 4 });
    const real = globalThis.fetch;
    let refused = "";
    const fetching = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((url, init) =>
        refused && typeof init?.body === "string" && init.body.includes(refused)
          ? Promise.reject(new TypeError("fetch failed"))
          : real(url, init),
      );
    try {
      const listed = await built(server);
      await rebuild(server.host, listed);
      const had = own();
      expect(had?.tracks.length ?? 0).toBeGreaterThan(20);
      const kinds = ["object.item.audioItem", "object.container.album", "object.container.person"];
      for (const kind of kinds) {
        refused = kind;
        await rebuild(server.host, listed);
        expect(own()?.tracks).toEqual(had?.tracks);
        expect(own()?.albums).toEqual(had?.albums);
        expect(own()?.artists).toEqual(had?.artists);
        const kept = status().find((x) => x.udn === "mock-udn-1");
        expect(kept?.failure).toMatch(/stopped answering partway/);
      }
    } finally {
      fetching.mockRestore();
      await server.stop();
    }
  });

  it("keeps a rebuilding index's last build for a second screen, as the window's pools let it go", async () => {
    const server = await startFakeStreamer({ artists: 4 });
    try {
      const listed = await built(server);
      await rebuild(server.host, listed);
      const before = own();
      expect(before?.albums.length ?? 0).toBeGreaterThan(0);
      const run = rebuild(server.host, listed);
      // building: gone from the window's, the page's keeps the very pool it had
      expect(own()).toBeUndefined();
      expect(poolsKept().find((p) => p.udn === "mock-udn-1")).toBe(before);
      await run;
      // built: one pool, the same object in both
      expect(own()).toBeTruthy();
      expect(own()).not.toBe(before);
      expect(poolsKept().find((p) => p.udn === "mock-udn-1")).toBe(own());
    } finally {
      await server.stop();
    }
  });

  it("keeps a first index that stopped partway, saying it may be incomplete", async () => {
    // a first build: no index held, none saved
    rmSync(join(app.getPath("userData"), "cache", "media-index.json"), { force: true });
    vi.resetModules();
    const fresh = await import("./mediaIndex");
    const browser = await import("./upnpBrowser");
    const server = await startFakeStreamer({ searchPaged: true, artists: 400 });
    try {
      const listed = (await browser.refreshServers(server.host)).find(
        (x) => x.udn === "mock-udn-1",
      );
      if (!listed) throw new Error("the fake streamer lists no server");
      server.failSearchFrom(150);
      await fresh.rebuild(server.host, listed);
      const first = fresh.pools().find((p) => p.udn === "mock-udn-1");
      expect(first?.artists.length).toBe(150);
      expect(first?.profile?.notes).toContainEqual({ kind: "crawl-interrupted" });
      // the server stops at the same place again: as much read as before, so the index refreshes
      const firstAt = fresh.status().find((x) => x.udn === "mock-udn-1")?.builtAt ?? 0;
      await new Promise((r) => setTimeout(r, 5));
      await fresh.rebuild(server.host, listed);
      const again = fresh.status().find((x) => x.udn === "mock-udn-1");
      expect(again).toMatchObject({ state: "ready", artists: 150 });
      expect(again?.builtAt ?? 0).toBeGreaterThan(firstAt);
      expect(again?.failure).toBeUndefined();
    } finally {
      await server.stop();
    }
  });

  it("reads a server that answers a total of 0 to its last short page", async () => {
    const server = await startFakeStreamer({ uncounted: true, artists: 1200 });
    try {
      await rebuild(server.host, await built(server));
      expect(own()?.artists.length).toBe(1200);
    } finally {
      await server.stop();
    }
  });
});
