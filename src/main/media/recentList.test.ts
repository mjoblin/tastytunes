import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaNode } from "@shared/model";

// The search for a server's list, walked over trees shaped as the surveyed servers' are (2026-08).
let tree: Record<string, MediaNode[]> = {};
const asked: string[] = [];
let setting: Record<string, unknown> = {};
let down = false;
vi.mock("./upnpBrowser", () => ({
  browseChildrenOf: vi.fn((_host: string, _udn: string, id: string, opts: unknown) => {
    // behind whatever the reader is browsing
    expect(opts).toEqual({ background: true });
    if (down) return Promise.reject(new Error("no answer"));
    asked.push(id);
    return Promise.resolve(tree[id] ?? "missing");
  }),
}));
vi.mock("../data/persist", () => ({
  getSettings: () => ({ recentlyAddedLists: setting }),
}));
const { findRecentList, listRecentCandidates, readRecentList } = await import("./recentList");

const box = (id: string, title: string): MediaNode => ({
  id,
  parentId: "0",
  title,
  upnpClass: "object.container",
  isContainer: true,
  artUrl: null,
  artist: null,
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
});
const albumIn = (title: string, artist: string): MediaNode => ({
  ...box(title, title),
  upnpClass: "object.container.album.musicAlbum",
  artist,
});
const server = { udn: "uuid:s", isStreamer: false, searchable: true };

beforeEach(() => {
  asked.length = 0;
  setting = {};
  down = false;
});

describe("a server's own Recently added list", () => {
  it("is at the top on Asset and Gerbera", async () => {
    tree = { "0": [box("a", "Album"), box("n", "New Albums"), box("t", "Top Albums")] };
    expect(await findRecentList("h", "uuid:s")).toEqual({
      id: "n",
      title: "New Albums",
      titlePath: ["New Albums"],
    });
    expect(asked).toEqual(["0"]);
  });

  it("is under Music on Emby, Jellyfin and MiniDLNA, and under Media Library's Audio on UMS", async () => {
    tree = { "0": [box("m", "Music")], m: [box("l", "Latest"), box("al", "Albums")] };
    expect((await findRecentList("h", "uuid:s"))?.titlePath).toEqual(["Music", "Latest"]);
    tree = {
      "0": [box("ml", "Media Library"), box("media", "media")],
      ml: [box("v", "Video"), box("au", "Audio")],
      au: [box("ra", "Recently Added"), box("rp", "Recently Played")],
    };
    expect((await findRecentList("h", "uuid:s"))?.titlePath).toEqual([
      "Media Library",
      "Audio",
      "Recently Added",
    ]);
  });

  it("is not looked for in folders of music, and none is none", async () => {
    tree = { "0": [box("f1", "Daft Punk"), box("f2", "GUNSHIP")] };
    expect(await findRecentList("h", "uuid:s")).toBeNull();
    expect(asked).toEqual(["0"]);
  });

  it("is read as albums in its order; off when turned off; the chosen one found again by its folders", async () => {
    tree = {
      "0": [box("n", "New Albums")],
      n: [albumIn("Bootleg", "The Garden"), albumIn("Superbloom", "Jessie Ware")],
    };
    const read = await readRecentList("h", server);
    expect(read.list?.title).toBe("New Albums");
    expect(read.chosen).toBe(false);
    expect(read.entries.map((e) => e.loose)).toEqual([
      "bootleg|the garden",
      "superbloom|jessie ware",
    ]);
    setting = { "uuid:s": "off" };
    expect(await readRecentList("h", server)).toEqual({
      list: null,
      chosen: false,
      off: true,
      entries: [],
    });
    // chosen by the reader, its id since re-minted: found again by its folders' titles
    tree = {
      "0": [box("x9", "Mine")],
      x9: [box("y9", "Fresh")],
      y9: [albumIn("Bootleg", "The Garden")],
    };
    setting = { "uuid:s": { id: "y1", title: "Fresh", titlePath: ["Mine", "Fresh"] } };
    const chosen = await readRecentList("h", server);
    expect(chosen.chosen).toBe(true);
    expect(chosen.entries).toHaveLength(1);
  });

  it("is never asked of the streamer's USB drive", async () => {
    tree = { "0": [box("n", "New Albums")] };
    expect(
      (await readRecentList("h", { udn: "uuid:usb", isStreamer: true, searchable: false })).list,
    ).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe("the folders a list may be chosen from", () => {
  it("are the top's and those under Music, the one found by its name marked, no album or artist", async () => {
    tree = {
      "0": [
        box("m", "Music"),
        albumIn("An album", "Band"),
        { ...box("p", "Band"), upnpClass: "object.container.person.musicArtist" },
        { ...box("t", "A track"), isContainer: false },
      ],
      m: [box("f", "Folders"), box("r", "Recently Added"), box("n", "New Albums")],
    };
    expect(await listRecentCandidates("h", server)).toEqual([
      { id: "m", title: "Music", titlePath: ["Music"], named: false },
      { id: "f", title: "Folders", titlePath: ["Music", "Folders"], named: false },
      { id: "r", title: "Recently Added", titlePath: ["Music", "Recently Added"], named: true },
      { id: "n", title: "New Albums", titlePath: ["Music", "New Albums"], named: false },
    ]);
  });

  it("are looked for three levels down at most, in at most three folders of a level", async () => {
    const music = (id: string) => box(id, "Music");
    tree = {
      "0": [music("a"), music("b"), music("c"), music("d")],
      a: [music("a1")],
      a1: [music("a2")],
      a2: [box("deep", "Recently Added")],
    };
    const all = await listRecentCandidates("h", server);
    expect(all.map((c) => c.id)).toEqual(["a", "b", "c", "d", "a1", "a2"]);
    expect(asked).toEqual(["0", "a", "a1", "b", "c"]);
    asked.length = 0;
    expect(await findRecentList("h", "uuid:s")).toBeNull();
    expect(asked).toEqual(["0", "a", "a1", "b", "c"]);
  });

  it("are none for the streamer's USB drive, or a server not answering", async () => {
    tree = { "0": [box("n", "New Albums")] };
    const usb = { udn: "uuid:usb", isStreamer: true, searchable: false };
    expect(await listRecentCandidates("h", usb)).toEqual([]);
    expect(asked).toEqual([]);
    down = true;
    expect(await listRecentCandidates("h", server)).toEqual([]);
    expect(await readRecentList("h", server)).toMatchObject({ list: null, off: false });
  });
});

describe("a chosen list", () => {
  const choice = { id: "y1", title: "Fresh", titlePath: ["Mine", "Fresh"] };
  it("that can't be found again is still the choice, with nothing in it", async () => {
    setting = { "uuid:s": choice };
    tree = { "0": [box("x9", "Mine")], x9: [box("z", "Other")] };
    expect(await readRecentList("h", server)).toEqual({
      list: choice,
      chosen: true,
      off: false,
      entries: [],
    });
  });

  it("whose id still stands is read by it, nothing else asked", async () => {
    setting = { "uuid:s": choice };
    tree = { y1: [albumIn("Bootleg", "The Garden")] };
    expect((await readRecentList("h", server)).entries).toHaveLength(1);
    expect(asked).toEqual(["y1"]);
  });
});
