import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DisplayStatus } from "@shared/ipc";
import type { DisplayHeartAsk } from "@shared/displayControl";
import { favoriteKey, PLAYLIST_FULL_TOKEN, type Favorite, type PlaylistItem } from "@shared/model";
import type { DisplayDeps } from "../servers/displayServer";

// Second screen's wiring over stand-ins: a server that "listens" at once and opens no port, an
// address picker that answers 192.168.1.7 once a streamer on 192.168.1.x is connected (else
// 10.0.0.5), a token read and a New address the test answers, and the windows' pushes and the
// log collected. The screens file is the real one, in the stub's temporary userData.
const h = vi.hoisted(() => ({
  settings: {
    displayServer: { enabled: true, port: 8800 },
    displayControl: true,
    displayControlVolume: false,
    displayControlPresets: false,
  },
  connection: { phase: "idle", host: "" },
  token: (): Promise<string | null> => Promise.resolve("tok-1"),
  renew: (): Promise<boolean> => Promise.resolve(false),
  statuses: [] as DisplayStatus[],
  logs: [] as string[][],
  /** What the server was made with: a screen's verbs go through its steer. */
  deps: null as DisplayDeps | null,
  /** The library's indexes as a page is answered from them, and those standing ready. */
  kept: [] as unknown[],
  ready: [] as unknown[],
  queued: [] as unknown[][],
  /** The libraries off the network, by server, and what was sent to the streamer. */
  away: new Map<string, string>(),
  fired: [] as unknown[],
  /** What the streamer says of its source and what that offers. */
  nowPlaying: null as object | null,
  /** What the streamer says it plays, the station the app started, and the app's favorites. */
  playState: null as object | null,
  queue: null as object | null,
  started: null as object | null,
  favorites: [] as Favorite[],
  saved: [] as Array<[string, PlaylistItem[]]>,
  full: null as string | null,
  playlists: [] as Array<{ id: string; name: string; items: PlaylistItem[] }>,
  activation: null as { playlistId: string; name: string; finished: boolean } | null,
}));

vi.mock("./runtime", () => ({
  connectedHost: () => (h.connection.phase === "connected" ? h.connection.host : null),
  streamerPlayer: () => ({
    host: h.connection.host,
    ensureAwake: () => Promise.resolve(),
    queueAdd: (...args: unknown[]) => {
      h.queued.push(args);
      return Promise.resolve();
    },
  }),
  deviceManager: {
    log: (level: string, scope: string, text: string) => h.logs.push([level, scope, text]),
    get streamerNow() {
      return { playState: h.playState, nowPlaying: h.nowPlaying, queue: h.queue };
    },
    get startedStation() {
      return h.started;
    },
    fire: (cmd: object) => void h.fired.push(cmd),
    command: (cmd: object) => Promise.resolve(void h.fired.push(cmd)),
    collections: {
      favoriteAdd: (f: Favorite) => (h.favorites = [f, ...h.favorites]),
      favoriteRemove: (key: string) =>
        (h.favorites = h.favorites.filter((f) => favoriteKey(f) !== key)),
      playlistCreate: (name: string, items: PlaylistItem[]) => {
        if (h.full) throw new Error(`${PLAYLIST_FULL_TOKEN}:${h.full}`);
        h.saved.push([name, items]);
        return { id: "p1", name: `${name} (2)`, items };
      },
      playlistDelete: (id: string) => (h.playlists = h.playlists.filter((p) => p.id !== id)),
    },
    get connectionNow() {
      return h.connection;
    },
    get playlistActivation() {
      return h.activation;
    },
  },
}));
vi.mock("./askNotice", () => ({ announceAsk: () => false }));
vi.mock("./broadcast", () => ({
  alsoHearPushes: () => {},
  alsoHearSettings: () => {},
  broadcastDisplayScreens: () => {},
  broadcastDisplayStatus: (s: DisplayStatus) => h.statuses.push(s),
}));
vi.mock("../servers/displayServer", () => ({
  DisplayServer: class {
    running = false;
    port: number | null = null;
    constructor(deps: DisplayDeps) {
      h.deps = deps;
    }
    push(): void {}
    pushControl(): void {}
    closeScreens(): void {}
    stop(): void {
      this.running = false;
      this.port = null;
    }
    start(port: number): Promise<void> {
      this.running = true;
      this.port = port;
      return Promise.resolve();
    }
  },
}));
vi.mock("../servers/lanAddress", () => ({
  lanAddress: (streamer: string | null) =>
    streamer?.startsWith("192.168.1.") ? "192.168.1.7" : "10.0.0.5",
}));
vi.mock("../data/persist", () => ({
  getSettings: () => h.settings,
  displayToken: () => h.token(),
  newDisplayToken: () => h.renew(),
}));
vi.mock("../data/playlists", () => ({ getPlaylists: () => h.playlists }));
vi.mock("../data/favorites", () => ({ getFavorites: () => h.favorites }));
vi.mock("../lookups/artFetch", () => ({ artHostTrust: () => null, fetchPicture: () => null }));
vi.mock("../lookups/artThumbs", () => ({ artThumb: () => null }));
vi.mock("../lookups/lyrics", () => ({ fetchLyrics: () => null }));
vi.mock("../lookups/audioAnalysis", () => ({ audioAnalysisGet: () => null }));
vi.mock("../media/mediaInfo", () => ({ lookupMediaInfo: () => null }));

vi.mock("../media/mediaIndex", () => ({
  pools: () => h.ready,
  poolsKept: () => h.kept,
  awayLibrary: (udn: string) => h.away.get(udn) ?? null,
  revalidate: () => Promise.resolve(false),
  serverKnown: () => null,
}));
vi.mock("../media/upnpBrowser", async (importActual) => ({
  ...(await importActual<typeof import("../media/upnpBrowser")>()),
  refreshServers: () => Promise.resolve([{ udn: "nas", name: "Shelf", searchable: true }]),
  listContainer: () => Promise.resolve([{ id: "t1", title: "One", isContainer: false }]),
}));

const screensPath = (): string => join(app.getPath("userData"), "display-screens.json");

/** The module fresh, so the screens file is read again and the server starts stopped. */
async function fresh(): Promise<typeof import("./display")> {
  vi.resetModules();
  return import("./display");
}

beforeEach(() => {
  h.settings.displayServer = { enabled: true, port: 8800 };
  h.connection = { phase: "idle", host: "" };
  h.token = () => Promise.resolve("tok-1");
  h.renew = () => Promise.resolve(false);
  h.statuses = [];
  h.logs = [];
  writeFileSync(screensPath(), "[]");
});

describe("Second screen's first address", () => {
  it("is said on the card and in the log when it couldn't be made, and made at the next try", async () => {
    const display = await fresh();
    h.token = () => Promise.reject(new Error("ENOSPC: no space left on device"));
    const status = await display.syncDisplay();
    expect(status).toEqual({
      running: false,
      url: null,
      error: "Couldn't make an address. Turn Second screen off and back on to try again.",
      addressUnreadable: false,
    });
    expect(h.statuses.at(-1)).toEqual(status);
    expect(h.logs).toContainEqual([
      "error",
      "display",
      "the address couldn't be made (ENOSPC: no space left on device)",
    ]);
    // off and back on tries again
    h.token = () => Promise.resolve("tok-1");
    h.settings.displayServer = { enabled: false, port: 8800 };
    await display.syncDisplay();
    h.settings.displayServer = { enabled: true, port: 8800 };
    expect(await display.syncDisplay()).toEqual({
      running: true,
      url: "http://10.0.0.5:8800/?t=tok-1",
      error: null,
      addressUnreadable: false,
    });
  });

  it("waits for New address when the saved one couldn't be read", async () => {
    const display = await fresh();
    h.token = () => Promise.resolve(null);
    expect(await display.syncDisplay()).toMatchObject({ running: false, addressUnreadable: true });
  });
});

describe("Second screen's address on a connect", () => {
  it("moves to the streamer's network when one connects after the server started", async () => {
    const display = await fresh();
    expect((await display.syncDisplay()).url).toBe("http://10.0.0.5:8800/?t=tok-1");
    const said = h.statuses.length;
    h.connection = { phase: "connected", host: "192.168.1.20" };
    await display.displayStreamerConnected();
    expect(h.statuses.at(-1)).toEqual({
      running: true,
      url: "http://192.168.1.7:8800/?t=tok-1",
      error: null,
      addressUnreadable: false,
    });
    // the same address again says nothing new
    await display.displayStreamerConnected();
    expect(h.statuses).toHaveLength(said + 1);
  });

  it("says nothing with Second screen off", async () => {
    const display = await fresh();
    h.settings.displayServer = { enabled: false, port: 8800 };
    await display.syncDisplay();
    const said = h.statuses.length;
    h.connection = { phase: "connected", host: "192.168.1.20" };
    await display.displayStreamerConnected();
    expect(h.statuses).toHaveLength(said);
  });
});

describe("New address", () => {
  it("says when the saved keys were set aside to make it, and refuses when it couldn't be made", async () => {
    const display = await fresh();
    h.renew = () => Promise.resolve(true);
    const made = await display.newDisplayAddress();
    expect(made.keysSetAside).toBe(true);
    expect(made.status).toMatchObject({ running: true, url: "http://10.0.0.5:8800/?t=tok-1" });
    h.renew = () => Promise.resolve(false);
    expect((await display.newDisplayAddress()).keysSetAside).toBe(false);
    h.renew = () => Promise.reject(new Error("couldn't be written"));
    await expect(display.newDisplayAddress()).rejects.toThrow();
  });
});

describe("an album played from a screen", () => {
  const A = "a".repeat(32);
  const shelf = { udn: "nas", serverName: "Shelf", artists: [], tracks: [] };

  it("plays while its library is read again: found where the page's library came from", async () => {
    writeFileSync(
      screensPath(),
      JSON.stringify([{ id: A, name: "iPad", firstSeen: 5, allowed: true }]),
    );
    h.settings.displayControlPresets = true;
    h.connection = { phase: "connected", host: "192.168.1.20" };
    h.kept = [{ ...shelf, albums: [{ id: "al1", title: "Record", isContainer: true }] }];
    h.ready = [];
    h.queued = [];
    await fresh();
    const play = (id: string) =>
      h.deps!.steer(A, "iPad", "playAlbum", { album: { server: "nas", id } });
    expect(play("al1")).toEqual({ done: true });
    await vi.waitFor(() => expect(h.queued).toHaveLength(1));
    expect(h.queued[0].slice(0, 2)).toEqual(["nas", "al1"]);
    // an id no index has is refused as ever
    expect(play("made-up")).toEqual({ refused: "nothing" });
    // its server off the network: said at once, by the library's name, and nothing asked of it
    h.away.set("nas", "Shelf");
    expect(play("al1")).toEqual({ refused: "away", library: "Shelf" });
    expect(h.queued).toHaveLength(1);
    h.away.clear();
    h.settings.displayControlPresets = false;
  });
});

describe("a track played from a screen", () => {
  const A = "a".repeat(32);
  const track = (id: string, title: string): object => ({
    id,
    title,
    artist: "Band",
    album: "Record",
    isContainer: false,
    serverUdn: "nas",
  });

  it("goes in after what plays, the queue kept; one the queue has is gone to, never added again", async () => {
    writeFileSync(
      screensPath(),
      JSON.stringify([{ id: A, name: "iPad", firstSeen: 5, allowed: true }]),
    );
    h.settings.displayControlPresets = true;
    h.connection = { phase: "connected", host: "192.168.1.20" };
    h.kept = [
      {
        udn: "nas",
        serverName: "Shelf",
        artists: [],
        albums: [],
        tracks: [track("t1", "Low Water"), track("t2", "High Water")],
      },
    ];
    h.queued = [];
    h.fired = [];
    h.queue = {
      play_id: 7,
      items: [
        { id: 7, metadata: { title: "Something", artist: "Else", album: "Other" } },
        { id: 8, metadata: { title: "High Water", artist: "Band", album: "Record" } },
      ],
    };
    await fresh();
    const play = (id: string) =>
      h.deps!.steer(A, "iPad", "playTrack", { track: { server: "nas", id } });
    expect(play("t1")).toEqual({ done: true });
    await vi.waitFor(() => expect(h.queued).toHaveLength(1));
    expect(h.queued[0].slice(0, 3)).toEqual(["nas", "t1", "PLAY_NOW"]);
    expect(h.fired).toEqual([]);
    expect(play("t2")).toEqual({ done: true });
    await vi.waitFor(() => expect(h.fired).toEqual([{ type: "playQueueId", queueId: 8 }]));
    expect(h.queued).toHaveLength(1);
    // one no index has, and one whose library is off the network
    expect(play("made-up")).toEqual({ refused: "nothing" });
    h.away.set("nas", "Shelf");
    expect(play("t1")).toEqual({ refused: "away", library: "Shelf" });
    h.away.clear();
    h.queue = null;
    h.settings.displayControlPresets = false;
  });
});

describe("the queue built from a screen", () => {
  const A = "a".repeat(32);
  const LOW = { title: "Low Water", artist: "Band", album: "Record" };
  const ready = async (): Promise<void> => {
    writeFileSync(
      screensPath(),
      JSON.stringify([{ id: A, name: "iPad", firstSeen: 5, allowed: true }]),
    );
    h.settings.displayControlPresets = true;
    h.connection = { phase: "connected", host: "192.168.1.20" };
    h.kept = [
      {
        udn: "nas",
        serverName: "Shelf",
        artists: [],
        albums: [],
        tracks: [{ id: "t1", ...LOW, isContainer: false, serverUdn: "nas" }],
      },
    ];
    h.queue = { play_id: 7, items: [{ id: 7, metadata: LOW }] };
    h.queued = [];
    h.fired = [];
    h.saved = [];
    h.full = null;
    await fresh();
  };
  afterEach(() => {
    h.queue = null;
    h.settings.displayControlPresets = false;
  });

  it("adds a track to the end, one the queue has already with it", async () => {
    await ready();
    const add = (id: string) =>
      h.deps!.steer(A, "iPad", "queueTrack", { track: { server: "nas", id } });
    expect(add("t1")).toEqual({ done: true });
    await vi.waitFor(() => expect(h.queued).toHaveLength(1));
    expect(h.queued[0].slice(0, 3)).toEqual(["nas", "t1", "APPEND"]);
    expect(h.fired).toEqual([]);
    expect(add("made-up")).toEqual({ refused: "nothing" });
    // with the switch of what starts music off, none
    h.settings.displayControlPresets = false;
    expect(add("t1")).toEqual({ refused: "presets" });
  });

  it("adds an album to the end whole, by its own ask, a track's id no album's", async () => {
    await ready();
    h.kept = [
      {
        udn: "nas",
        serverName: "Shelf",
        artists: [],
        albums: [{ id: "al1", title: "Tides", isContainer: true, serverUdn: "nas" }],
        tracks: [{ id: "t1", ...LOW, isContainer: false, serverUdn: "nas" }],
      },
    ];
    const add = (id: string) =>
      h.deps!.steer(A, "iPad", "queueAlbum", { album: { server: "nas", id } });
    expect(add("al1")).toEqual({ done: true });
    await vi.waitFor(() => expect(h.queued).toHaveLength(1));
    expect(h.queued[0].slice(0, 3)).toEqual(["nas", "al1", "APPEND"]);
    expect(h.fired).toEqual([]);
    expect(add("t1")).toEqual({ refused: "nothing" });
    h.away.set("nas", "Shelf");
    expect(add("al1")).toEqual({ refused: "away", library: "Shelf" });
    h.away.clear();
    h.settings.displayControlPresets = false;
    expect(add("al1")).toEqual({ refused: "presets" });
    expect(h.queued).toHaveLength(1);
  });

  it("takes out only a row that is there, with Playback controls alone", async () => {
    await ready();
    h.settings.displayControlPresets = false;
    const remove = (id: number) => h.deps!.steer(A, "iPad", "removeQueue", { id });
    expect(remove(9)).toEqual({ refused: "nothing" });
    expect(remove(7)).toEqual({ done: true });
    expect(h.fired).toEqual([{ type: "queueDelete", id: 7 }]);
  });

  it("moves a row beside another that is there, one after another, with Playback controls alone", async () => {
    await ready();
    h.settings.displayControlPresets = false;
    h.queue = { play_id: 7, items: [{ id: 7 }, { id: 8 }, { id: 9 }] };
    const move = (id: number, beside: number, below: boolean) =>
      h.deps!.steer(A, "iPad", "moveQueue", { id, beside, below });
    expect(move(5, 7, true)).toEqual({ refused: "nothing" });
    expect(move(7, 5, true)).toEqual({ refused: "nothing" });
    // where it is already: done, and nothing sent
    expect(move(8, 7, true)).toEqual({ done: true });
    // the second by the order the first leaves
    expect(move(9, 7, false)).toEqual({ done: true });
    expect(move(7, 8, true)).toEqual({ done: true });
    await vi.waitFor(() => expect(h.fired).toHaveLength(2));
    expect(h.fired).toEqual([
      { type: "queueMove", id: 9, from: 2, to: 0 },
      { type: "queueMove", id: 7, from: 1, to: 2 },
    ]);
  });

  it("keeps the queue as a playlist by the screen's name, answering the one it is stored under, or why there is no room", async () => {
    await ready();
    const save = () => h.deps!.steer(A, "iPad", "saveQueue", { playlistName: "Rainy days" });
    const answer = save();
    expect(h.saved).toHaveLength(1);
    const [name, items] = h.saved[0];
    expect(name).toBe("Rainy days");
    expect(items).toMatchObject([{ ...LOW, serverUdn: null, objectId: null }]);
    expect(answer).toEqual({ done: true, saved: "Rainy days (2)" });
    h.full = "You have 100 playlists.";
    expect(save()).toEqual({ refused: "full", why: "You have 100 playlists." });
    h.queue = { play_id: null, items: [] };
    expect(save()).toEqual({ refused: "nothing" });
    expect(h.saved).toHaveLength(1);
  });

  it("deletes a playlist it has, never the one on its way into the queue, with the switch that shows them", async () => {
    await ready();
    const rainy = { id: "p1", name: "Rainy days", items: [] };
    const other = { id: "p2", name: "Low tide", items: [] };
    h.playlists = [rainy, other];
    const del = (playlist: string) => h.deps!.steer(A, "iPad", "deletePlaylist", { playlist });
    expect(del("made-up")).toEqual({ refused: "nothing" });
    h.activation = { playlistId: "p1", name: "Rainy days", finished: false };
    expect(del("p1")).toEqual({ refused: "nothing" });
    expect(h.playlists).toEqual([rainy, other]);
    h.activation.finished = true;
    expect(del("p1")).toEqual({ done: true });
    expect(h.playlists).toEqual([other]);
    h.settings.displayControlPresets = false;
    expect(del("p2")).toEqual({ refused: "presets" });
    expect(h.playlists).toEqual([other]);
    h.playlists = [];
    h.activation = null;
  });
});

describe("shuffle and repeat from a screen", () => {
  const A = "a".repeat(32);

  it("are there for whatever plays that offers them, a disc as the queue, and for nothing else", async () => {
    writeFileSync(
      screensPath(),
      JSON.stringify([{ id: A, name: "iPad", firstSeen: 5, allowed: true }]),
    );
    h.connection = { phase: "connected", host: "192.168.1.20" };
    h.fired = [];
    await fresh();
    const plays = (source: string, controls: string[], shuffle = "off"): void => {
      h.nowPlaying = { source: { id: source, name: source }, controls };
      h.playState = { state: "play", mode_shuffle: shuffle, mode_repeat: "off" };
    };
    const modes = () => h.deps!.controlFor(A).modes;
    plays("CD", ["play_pause", "toggle_shuffle", "toggle_repeat"]);
    expect(modes()).toEqual({
      queue: false,
      shuffle: false,
      repeat: "off",
      canShuffle: true,
      canRepeat: true,
    });
    expect(h.deps!.steer(A, "iPad", "shuffle", {})).toEqual({ done: true });
    expect(h.deps!.steer(A, "iPad", "repeat", {})).toEqual({ done: true });
    expect(h.fired).toEqual([
      { type: "setShuffle", mode: "all" },
      { type: "setRepeat", mode: "all" },
    ]);
    // the queue's own stand over its rows too
    plays("MEDIA_PLAYER", ["play_pause", "toggle_shuffle"], "all");
    expect(modes()).toMatchObject({ queue: true, shuffle: true, canRepeat: false });
    // a station offers neither
    plays("IR", ["play_pause"]);
    expect(modes()).toBeNull();
    expect(h.deps!.steer(A, "iPad", "shuffle", {})).toEqual({ refused: "nothing" });
    h.nowPlaying = null;
    h.playState = null;
  });
});

describe("a heart from a screen", () => {
  const A = "a".repeat(32);
  const allowed = (is: boolean): void =>
    writeFileSync(
      screensPath(),
      JSON.stringify([{ id: A, name: "iPad", firstSeen: 5, allowed: is }]),
    );
  const copy = (id: string, more: object): object => ({
    id,
    title: "Record",
    artist: "Band",
    album: null,
    isContainer: true,
    serverUdn: "nas",
    serverName: "Shelf",
    artUrl: `http://nas/${id}.jpg`,
    durationSecs: null,
    ...more,
  });
  const steer = (verb: "favorite" | "unfavorite", heart: DisplayHeartAsk) =>
    h.deps!.steer(A, "iPad", verb, { heart });
  const line = () => h.deps!.controlFor(A);
  const song = { title: "Song", artist: "Band", album: "Record", duration: 200 };

  beforeEach(() => {
    allowed(true);
    h.favorites = [];
    h.started = null;
    h.playState = { state: "play", queue_id: 1, metadata: song };
    h.kept = [
      {
        udn: "nas",
        serverName: "Shelf",
        artists: [],
        albums: [
          copy("al1", { format: { rate: 44100, bits: 16 } }),
          copy("al2", { format: { rate: 96000, bits: 24 } }),
        ],
        tracks: [copy("t9", { title: "Untitled", artist: null, isContainer: false })],
      },
    ];
  });

  it("is given to what plays and taken away, and the line says so", async () => {
    await fresh();
    const { key } = line().heart!;
    expect(line().heart).toEqual({ key, on: false, album: null });
    expect(steer("unfavorite", { playing: key })).toEqual({ refused: "nothing" });
    expect(steer("favorite", { playing: key })).toEqual({ done: true });
    expect(h.favorites).toMatchObject([{ kind: "track", ...{ title: "Song", artist: "Band" } }]);
    expect(line().heart).toEqual({ key, on: true, album: null });
    // twice is once: a screen a moment behind never takes it away again
    expect(steer("favorite", { playing: key })).toEqual({ refused: "nothing" });
    expect(h.favorites).toHaveLength(1);
    expect(steer("unfavorite", { playing: key })).toEqual({ done: true });
    expect(h.favorites).toEqual([]);
  });

  it("says which copy of its album plays, by the picture a page never has the address of", async () => {
    await fresh();
    const track = (id: string): object =>
      copy(`${id}-t1`, {
        title: "Song",
        album: "Record",
        isContainer: false,
        artUrl: `http://nas/${id}.jpg`,
        durationSecs: 200,
      });
    // two copies alike in length and format
    const [shelf] = h.kept as { tracks: object[] }[];
    h.kept = [{ ...shelf, tracks: [track("al1"), track("al2")] }];
    for (const id of ["al2", "al1"]) {
      h.playState = {
        state: "play",
        queue_id: 1,
        metadata: { ...song, art_url: `http://nas/${id}.jpg?w=500` },
      };
      expect(line().heart?.album).toBe(`nas|${id}`);
    }
    h.playState = { state: "play", queue_id: 1, metadata: { ...song, album: "Elsewhere" } };
    expect(line().heart?.album).toBeNull();
  });

  it("never lands on the next track", async () => {
    await fresh();
    const { key } = line().heart!;
    h.playState = { state: "play", queue_id: 2, metadata: { ...song, title: "Next" } };
    expect(steer("favorite", { playing: key })).toEqual({ refused: "nothing" });
    expect(h.favorites).toEqual([]);
  });

  it("is the one copy's of an album the library has twice, and only the library's", async () => {
    await fresh();
    expect(line().hearts).toEqual([]);
    expect(steer("favorite", { kind: "album", server: "nas", id: "al2" })).toEqual({ done: true });
    expect(line().hearts).toEqual(["nas|al2"]);
    // the same list until something changes, so no screen is sent it again
    expect(line().hearts).toBe(line().hearts);
    expect(steer("unfavorite", { kind: "album", server: "nas", id: "al1" })).toEqual({
      refused: "nothing",
    });
    for (const [kind, id] of [
      ["album", "made-up"],
      ["track", "t9"],
      ["track", "al1"],
    ] as const)
      expect(steer("favorite", { kind, server: "nas", id }), id).toEqual({ refused: "nothing" });
    expect(steer("unfavorite", { kind: "album", server: "nas", id: "al2" })).toEqual({
      done: true,
    });
    expect(h.favorites).toEqual([]);
  });

  it("is a station's the app started, kept with its address", async () => {
    await fresh();
    h.playState = { state: "play", metadata: { class: "stream.radio", station: "Harbour FM" } };
    expect(line().heart).toBeNull();
    h.started = { url: "http://r/h", name: "Harbour FM", favicon: null, radioBrowserUuid: "st-1" };
    expect(steer("favorite", { playing: line().heart!.key })).toEqual({ done: true });
    expect(h.favorites).toMatchObject([{ kind: "station", url: "http://r/h" }]);
    // started by something else since: still there to be taken away
    h.started = null;
    expect(line().heart?.on).toBe(true);
  });

  it("is nothing for a screen not allowed", async () => {
    allowed(false);
    await fresh();
    expect(line().heart).toBeNull();
    expect(line().hearts).toBeNull();
    expect(steer("favorite", { kind: "album", server: "nas", id: "al1" })).toHaveProperty(
      "refused",
    );
    expect(h.favorites).toEqual([]);
  });
});

describe("a later version's screens", () => {
  const A = "a".repeat(32);
  const known = { id: A, name: "iPad · Safari", firstSeen: 5, allowed: true, scene: "later" };
  const later = { id: "e".repeat(64), name: "TV", firstSeen: 6, allowed: true };
  const written = (): unknown => JSON.parse(readFileSync(screensPath(), "utf-8"));

  it("are written back as found when the screens change, and a new address ends them too", async () => {
    writeFileSync(screensPath(), JSON.stringify({ format: 2, items: [known, later] }));
    const display = await fresh();
    expect(display.screenBook.list().screens).toEqual([known]);
    // a change through the normal path: the screen turned down in Settings
    display.screenBook.answer(A, false);
    expect(written()).toEqual({ format: 2, items: [{ ...known, allowed: false }, later] });
    // read again, still there
    const again = await fresh();
    again.screenBook.answer(A, true);
    expect(written()).toEqual({ format: 2, items: [known, later] });
    // a new address ends every approval, the later version's among them
    await again.newDisplayAddress();
    expect(written()).toEqual({ format: 2, items: [] });
  });
});
