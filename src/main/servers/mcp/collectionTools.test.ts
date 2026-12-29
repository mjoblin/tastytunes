import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  favoriteKey,
  type AppSettings,
  type Favorite,
  type MediaIndexPools,
  type MediaNode,
  type PlaylistItem,
} from "@shared/model";
import type { StreamerCommand } from "@shared/ipc";
import type { Target, ToolContext, ToolResult } from "./toolkit";

// AN AGENT'S PLAYLISTS, FAVORITES AND STATIONS, over the app's own lists on a disk of their own: what
// each tool changes, what it answers, and what it refuses in words an agent can act on.
let settings: AppSettings;
let pools: MediaIndexPools[] = [];
let stations: unknown[] | null = [];
const asked: Array<Record<string, unknown>> = [];
let acts: () => Promise<unknown>;
const acted: unknown[][] = [];
vi.mock("../../data/persist", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  getSettings: () => settings,
}));
vi.mock("../../media/mediaIndex", () => ({ pools: () => pools, poolsKept: () => pools }));
vi.mock("../../lookups/radioBrowser", () => ({
  radioFind: (q: Record<string, unknown>) => {
    asked.push(q);
    return stations ? Promise.resolve(stations) : Promise.reject(new Error("down"));
  },
}));
vi.mock("../../lookups/lbHearts", () => ({ heartChanged: () => {} }));
vi.mock("../../media/favoriteAct", () => ({
  actOnFavorite: (_t: unknown, ...args: unknown[]) => {
    acted.push(args);
    return acts();
  },
}));
const { collectionTools } = await import("./collectionTools");
const { Collections } = await import("../../device/collections");
const { getPlaylists, deletePlaylist } = await import("../../data/playlists");
const { getFavorites, removeFavorite } = await import("../../data/favorites");
const { LargeQueueError } = await import("../../media/upnpBrowser");

const collections = new Collections(() => {});
const commands: StreamerCommand[] = [];
/** What the streamer says beside the app's lists; `next` is what it says once told something. */
let streamer: Record<string, unknown>;
let next: Record<string, unknown>;
const snapshot = () => ({
  connection: { phase: "connected", host: "h" },
  playlists: getPlaylists(),
  favorites: getFavorites(),
  devices: [],
  ...streamer,
});
const command = (cmd: StreamerCommand): Promise<void> => {
  commands.push(cmd);
  streamer = { ...streamer, ...next };
  return Promise.resolve();
};
let activation: { added: number; total: number; missed: string[] };
const target = { window: true, host: "h", name: "Lounge", snapshot, command } as unknown as Target;
const tools = collectionTools({
  dm: {
    snapshot,
    collections,
    command,
    playlistActivate: () => {
      streamer = { ...streamer, ...next };
      return Promise.resolve(activation);
    },
  },
  connected: snapshot,
  target: () => Promise.resolve(target),
} as unknown as ToolContext);
/** A tool called: its answer read (an object where it gives one), or its refusal thrown. */
async function call<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const done = Promise.resolve<ToolResult>(tools[name].handler(args));
  done.catch(() => {});
  await vi.advanceTimersByTimeAsync(3500);
  const r = await done;
  const text = (r.content[0] as { text: string }).text;
  if (r.isError) throw new Error(text);
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as T;
  }
}

const item = (title: string, over: Partial<PlaylistItem> = {}): PlaylistItem => ({
  title,
  artist: "Band",
  album: "Record",
  artUrl: null,
  serverUdn: null,
  serverName: null,
  objectId: null,
  durationSecs: 100,
  ...over,
});
const node = (id: string, over: Partial<MediaNode> = {}): MediaNode =>
  ({
    id,
    title: id,
    artist: "Band",
    album: "Record",
    isContainer: false,
    upnpClass: "object.item.audioItem.musicTrack",
    artUrl: null,
    durationSecs: 100,
    serverUdn: "s",
    ...over,
  }) as MediaNode;
const library = (tracks: MediaNode[], albums: MediaNode[] = []): MediaIndexPools[] => [
  { udn: "s", serverName: "Shelf", albums, artists: [], tracks },
];
const rows = (id: string): string[] =>
  getPlaylists()
    .find((p) => p.id === id)!
    .items.map((i) => i.title);

beforeEach(() => {
  vi.useFakeTimers();
  settings = structuredClone(DEFAULT_SETTINGS);
  for (const p of getPlaylists()) deletePlaylist(p.id);
  for (const f of getFavorites()) removeFavorite(favoriteKey(f));
  streamer = { playState: { state: "stop" }, queue: { total: 0, items: [] } };
  next = {};
  pools = [];
  stations = [];
  asked.length = commands.length = acted.length = 0;
  acts = () => Promise.resolve({ by: "id", serverName: "Shelf" });
  activation = { added: 3, total: 3, missed: [] };
});

describe("an agent's playlist", () => {
  it("is made empty, of tracks found in the library, or of the queue", async () => {
    pools = library([node("One"), node("Two")]);
    expect(await call("create_playlist", { name: "Mine" })).toMatchObject({ added: 0 });
    const made = await call<{ id: string }>("create_playlist", {
      name: "Two of them",
      tracks: [
        { title: "Two", artist: "Band" },
        { server_udn: "s", object_id: "One" },
      ],
    });
    expect(rows(made.id)).toEqual(["Two", "One"]);
    expect(getPlaylists().find((p) => p.id === made.id)!.items[0]).toMatchObject({
      serverUdn: "s",
      objectId: "Two",
    });
    streamer.queue = {
      total: 3,
      items: [
        { id: 1, metadata: { title: "Two", artist: "Band", album: "Record" } },
        { id: 2, metadata: { title: "Elsewhere", artist: "Other", duration: 61 } },
        { id: 3, metadata: null },
      ],
    };
    const queued = await call<{ id: string }>("create_playlist", { name: "Q", from_queue: true });
    expect(rows(queued.id)).toEqual(["Two", "Elsewhere"]);
    const kept = getPlaylists().find((p) => p.id === queued.id)!.items;
    expect(kept.map((i) => i.objectId)).toEqual(["Two", null]);
    expect(kept[1]).toMatchObject({ artist: "Other", album: null, durationSecs: 61 });
  });

  it("of a name taken answers with its own id and the name it got", async () => {
    const first = await call<{ id: string; name: string }>("create_playlist", { name: "Mine" });
    const second = await call<{ id: string; name: string }>("create_playlist", { name: "Mine" });
    expect(second.id).not.toBe(first.id);
    expect(second.name).not.toBe("Mine");
    expect(getPlaylists().find((p) => p.id === second.id)?.name).toBe(second.name);
  });

  it("isn't made of two things at once, or of tracks nowhere in the library", async () => {
    pools = library([node("One")]);
    const both = { name: "Mine", tracks: [{ title: "One" }], from_queue: true };
    await expect(call("create_playlist", both)).rejects.toThrow("not both");
    await expect(
      call("create_playlist", { name: "Mine", tracks: [{ title: "Nowhere at all" }] }),
    ).rejects.toThrow();
    expect(getPlaylists()).toEqual([]);
  });

  it("is listed with its length, and read with each row's place and ids", async () => {
    const p = collections.playlistCreate("Mine", [
      item("One", { serverUdn: "s", objectId: "1" }),
      item("Two", { durationSecs: null }),
    ]);
    collections.playlistCreate("Other", []);
    expect(await call("list_playlists")).toEqual(
      expect.arrayContaining([
        {
          id: p.id,
          name: "Mine",
          tracks: 2,
          seconds: 100,
          last_played: null,
          missing_last_time: [],
        },
      ]),
    );
    expect(await call("get_playlist", { id: p.id })).toEqual({
      id: p.id,
      name: "Mine",
      items: [
        {
          position: 0,
          title: "One",
          artist: "Band",
          album: "Record",
          seconds: 100,
          server_udn: "s",
          object_id: "1",
        },
        { position: 1, title: "Two", artist: "Band", album: "Record", seconds: null },
      ],
    });
  });

  it("is added to: the tracks named, else the one playing", async () => {
    pools = library([node("One")]);
    collections.playlistCreate("Other", [item("Not this")]);
    const { id } = collections.playlistCreate("Mine", [item("Zero")]);
    expect(await call("add_to_playlist", { id, tracks: [{ title: "One" }] })).toMatchObject({
      added: 1,
      tracks: 2,
    });
    streamer.playState = { state: "play", metadata: { title: "Now", artist: "Band" } };
    expect(await call("add_to_playlist", { id })).toBe('Added "Now" to "Mine".');
    expect(rows(id)).toEqual(["Zero", "One", "Now"]);
    for (const metadata of [
      null,
      { title: "Song", artist: "Band", station: "Jazz FM" },
      { title: "No artist" },
      { artist: "No title" },
    ]) {
      streamer.playState = { state: "play", metadata };
      await expect(call("add_to_playlist", { id })).rejects.toThrow();
    }
    await expect(call("add_to_playlist", { id, tracks: [{ title: "Nowhere" }] })).rejects.toThrow();
    expect(rows(id)).toHaveLength(3);
  });

  it("is edited: rows out first, then one moved, then its name", async () => {
    const { id } = collections.playlistCreate(
      "Mine",
      ["A", "B", "C", "D"].map((t) => item(t)),
    );
    expect(
      await call("edit_playlist", {
        id,
        remove_positions: [1],
        move: { from: 2, to: 0 },
        rename: "Ours",
      }),
    ).toBe('"Ours": took out 1 track, moved row 2 to 0, renamed it "Ours". 3 tracks.');
    expect(rows(id)).toEqual(["D", "A", "C"]);
    await call("edit_playlist", { id, rename: "Theirs" });
    expect(rows(id)).toEqual(["D", "A", "C"]);
    await call("edit_playlist", { id, move: { from: 0, to: 2 } });
    expect(rows(id)).toEqual(["A", "C", "D"]);
  });

  it("isn't edited by a row it doesn't have, or by nothing", async () => {
    const { id } = collections.playlistCreate(
      "Mine",
      ["A", "B"].map((t) => item(t)),
    );
    for (const [change, why] of [
      [{}, "Nothing to change"],
      [{ remove_positions: [0, 2] }, "no 2"],
      [{ move: { from: 2, to: 0 } }, "0 to 1"],
      [{ move: { from: 0, to: 2 } }, "0 to 1"],
      [{ remove_positions: [0], move: { from: 1, to: 0 } }, "has 1 rows"],
    ] as const)
      await expect(call("edit_playlist", { id, ...change })).rejects.toThrow(why);
    expect(rows(id)).toEqual(["A", "B"]);
  });

  it("is deleted, and no other", async () => {
    const other = collections.playlistCreate("Other", []);
    const { id } = collections.playlistCreate("Mine", []);
    expect(await call("delete_playlist", { id })).toBe('Deleted "Mine".');
    expect(getPlaylists().map((p) => p.id)).toEqual([other.id]);
  });

  it("is played, saying what no server had", async () => {
    const { id } = collections.playlistCreate("Mine", [item("A")]);
    const empty = collections.playlistCreate("Bare", []);
    next = { playState: { state: "play", queue_id: 9, metadata: { title: "A" } } };
    expect(await call("play_playlist", { id })).toMatchObject({
      done: 'Queued 3 tracks from "Mine".',
    });
    activation = { added: 1, total: 6, missed: ["B", "C", "D", "E", "F"] };
    expect(JSON.stringify(await call("play_playlist", { id }))).toContain(
      "5 not found on any media server (B, C, D, +2 more)",
    );
    await expect(call("play_playlist", { id: empty.id })).rejects.toThrow('"Bare" is empty');
  });

  it("that there isn't is said by every tool, with where to look", async () => {
    collections.playlistCreate("Mine", []);
    for (const tool of [
      "get_playlist",
      "play_playlist",
      "add_to_playlist",
      "edit_playlist",
      "delete_playlist",
    ])
      await expect(call(tool, { id: "none", rename: "x" })).rejects.toThrow(
        "No playlist 'none'. Use list_playlists.",
      );
    expect(getPlaylists()).toHaveLength(1);
  });
});

describe("an agent's favorite", () => {
  const album = node("Record", {
    id: "al",
    isContainer: true,
    upnpClass: "object.container.album.musicAlbum",
  });
  const track = node("One");
  const other = node("Two");

  it("is the library's album or track by its ids, once", async () => {
    pools = [{ ...library([node("Elsewhere")])[0], udn: "o" }, ...library([other, track], [album])];
    expect(await call("add_favorite", { server_udn: "s", object_id: "al" })).toBe(
      'Favorited the album "Record".',
    );
    expect(await call("add_favorite", { server_udn: "s", object_id: "One" })).toBe(
      'Favorited the track "One".',
    );
    expect(await call("add_favorite", { server_udn: "s", object_id: "One" })).toBe(
      "Already a favorite.",
    );
    expect(getFavorites()).toHaveLength(2);
    expect(getFavorites().map((f) => f.kind !== "station" && [f.serverUdn, f.serverName])).toEqual([
      ["s", "Shelf"],
      ["s", "Shelf"],
    ]);
    await expect(call("add_favorite", { server_udn: "s" })).rejects.toThrow("both");
    await expect(call("add_favorite", { object_id: "One" })).rejects.toThrow("both");
    await expect(call("add_favorite", { server_udn: "s", object_id: "gone" })).rejects.toThrow(
      "gone",
    );
    await expect(call("add_favorite", { server_udn: "x", object_id: "One" })).rejects.toThrow(
      "One",
    );
  });

  it("is a station by its address and name together, once", async () => {
    const station = { station_url: "http://a.test", station_name: "Jazz FM" };
    expect(await call("add_favorite", station)).toBe("Favorited station Jazz FM.");
    expect(await call("add_favorite", station)).toBe("Already a favorite.");
    await expect(call("add_favorite", { station_url: "http://b.test" })).rejects.toThrow("BOTH");
    await expect(call("add_favorite", { station_name: "B" })).rejects.toThrow("BOTH");
    expect(getFavorites()).toHaveLength(1);
  });

  it("is what is playing when nothing is named, but never a station by its song", async () => {
    streamer.playState = {
      state: "play",
      metadata: {
        title: "Now",
        artist: "Band",
        art_url: "a.jpg",
        duration: 61,
        sample_rate: 96000,
      },
    };
    expect(await call("add_favorite")).toBe('Favorited "Now".');
    expect(getFavorites()[0]).toMatchObject({
      title: "Now",
      artist: "Band",
      album: null,
      artUrl: "a.jpg",
      durationSecs: 61,
      rate: 96000,
      bits: null,
    });
    expect(await call("add_favorite")).toBe("Already a favorite.");
    streamer.playState = { state: "play", metadata: { title: "Song", station: "Jazz FM" } };
    await expect(call("add_favorite")).rejects.toThrow("station_url");
    streamer.playState = { state: "play", metadata: { artist: "Band" } };
    await expect(call("add_favorite")).rejects.toThrow("Nothing identifiable");
    expect(getFavorites()).toHaveLength(1);
  });

  it("is listed with the ids it was kept with, else the library's for the same thing", async () => {
    pools = library([track, other]);
    await call("add_favorite", { server_udn: "s", object_id: "Two" });
    streamer.playState = {
      state: "play",
      metadata: { title: "One", artist: "Band", album: "Record", duration: 100 },
    };
    await call("add_favorite");
    await call("add_favorite", { station_url: "http://a.test", station_name: "Jazz FM" });
    const listed = await call<Array<Record<string, unknown>>>("list_favorites");
    const by = (k: string, v: string) => listed.find((f) => f[k] === v);
    expect(by("title", "Two")).toMatchObject({ server_udn: "s", object_id: "Two" });
    expect(by("title", "One")).toMatchObject({ kind: "track", object_id: "One" });
    expect(by("name", "Jazz FM")).toEqual({
      key: expect.any(String) as string,
      kind: "station",
      name: "Jazz FM",
      url: "http://a.test",
    });
  });

  it("an album kept without ids is listed by the library's own, its artist's and no other's", async () => {
    pools = library([], [{ ...album, id: "not", artist: "Another" }, album]);
    const kept = (artist: string, addedAt: number) =>
      collections.favoriteAdd({ ...item("Record", { artist }), kind: "album", addedAt } as never);
    kept("Band", 1);
    kept("Nobody", 2);
    const listed = await call<Array<Record<string, unknown>>>("list_favorites");
    expect(listed.map((f) => [f.artist, f.object_id]).sort()).toEqual([
      ["Band", "al"],
      ["Nobody", undefined],
    ]);
  });

  const keep = (fav: Favorite): string => {
    collections.favoriteAdd(fav);
    return favoriteKey(getFavorites().find((f) => f.addedAt === fav.addedAt)!);
  };
  const song = (title: string, addedAt: number): Favorite => ({
    ...item(title),
    kind: "track",
    addedAt,
    titlePath: null,
  });

  it("is taken out by its key, and no other", async () => {
    keep(song("Other", 1));
    const key = keep(song("Mine", 2));
    expect(await call("remove_favorite", { key })).toBe('Removed "Mine" from favorites.');
    expect(getFavorites()).toHaveLength(1);
    await expect(call("remove_favorite", { key })).rejects.toThrow("Use list_favorites");
  });

  it("is played: found where it was, elsewhere, or nowhere", async () => {
    keep(song("Other", 1));
    const key = keep(song("Mine", 2));
    next = { playState: { state: "play", queue_id: 9, metadata: { title: "Mine" } } };
    const play = async () => {
      acts = ((was) => () => ((streamer = { ...streamer, ...next }), was()))(acts);
      return JSON.stringify(await call("play_favorite", { key }));
    };
    expect(await play()).toContain("Playing Mine.");
    expect(acted[0].slice(0, 2)).toEqual([
      expect.objectContaining({ title: "Mine" }),
      { kind: "queue", action: "PLAY_NOW" },
    ]);
    acts = () => Promise.resolve({ by: "search", serverName: "Attic" });
    expect(await play()).toContain("Playing Mine (found on Attic).");
    acts = () => Promise.resolve({});
    await expect(play()).rejects.toThrow('Couldn\'t find "Mine"');
    acts = () => Promise.reject(new LargeQueueError(900));
    await expect(play()).rejects.toThrow("900");
    acts = () => Promise.reject(new Error("no answer"));
    await expect(play()).rejects.toThrow("no answer");
    await expect(call("play_favorite", { key: "none" })).rejects.toThrow("Use list_favorites");
  });

  it("goes past the size asked about only when the user has said yes", async () => {
    const key = keep(song("Mine", 2));
    for (const [args, large] of [
      [{}, false],
      [{ confirm_large: true }, true],
    ] as const) {
      await call("play_favorite", { key, ...args });
      expect(acted.at(-1)![2]).toMatchObject({ confirmLarge: large });
    }
  });

  it("a station is tuned to", async () => {
    const key = keep({
      kind: "station",
      name: "Jazz FM",
      url: "http://a.test",
      favicon: null,
      addedAt: 3,
    } as Favorite);
    next = { playState: { state: "play", metadata: { station: "Jazz FM" } } };
    expect(await call("play_favorite", { key })).toMatchObject({ done: "Tuning to Jazz FM." });
    expect(commands).toEqual([
      { type: "streamRadio", url: "http://a.test", name: "Jazz FM", art: null },
    ]);
  });
});

describe("an agent's search for a station", () => {
  it("asks for what it was given, a page at a time", async () => {
    stations = Array.from({ length: 2 }, (_, i) => ({
      name: `S${i}`,
      url: `http://${i}.test`,
      countryCode: i ? "NZ" : "",
      codec: "MP3",
      bitrate: i ? 128 : 0,
      tags: [],
    }));
    const got = await call<{ more?: string; stations: Array<Record<string, unknown>> }>(
      "search_radio",
      { query: " jazz ", genre: "Cool Jazz", sort: "votes", limit: 2, offset: 4 },
    );
    expect(asked[0]).toMatchObject({
      name: "jazz",
      tag: "cool jazz",
      order: "votes",
      limit: 2,
      offset: 4,
    });
    expect(got.more).toBeDefined();
    expect(got.stations.map((s) => [s.country_code, s.bitrate_kbps, s.votes])).toEqual([
      [null, null, 0],
      ["NZ", 128, 0],
    ]);
    const next = await call<{ more?: string }>("search_radio", { genre: "jazz", sort: "bitrate" });
    expect(asked[1]).toMatchObject({ order: "bitrate", limit: 15, offset: 0 });
    expect(next.more).toBeUndefined();
    await call("search_radio", { query: "jazz" });
    expect(asked[2].order).toBe("clickcount");
  });

  it("says why there is no answer: nothing asked, the directory off, or down", async () => {
    await expect(call("search_radio", { query: "  " })).rejects.toThrow("Pass query");
    stations = null;
    await expect(call("search_radio", { query: "jazz" })).rejects.toThrow("didn't answer");
    settings.radioDirectory = false;
    asked.length = 0;
    await expect(call("search_radio", { query: "jazz" })).rejects.toThrow("turned off");
    expect(asked).toEqual([]);
  });

  it("then plays the one chosen", async () => {
    next = { playState: { state: "play", metadata: { station: "Jazz FM" } } };
    await call("play_radio", { url: "http://a.test", name: "Jazz FM" });
    expect(commands).toEqual([{ type: "streamRadio", url: "http://a.test", name: "Jazz FM" }]);
  });
});
