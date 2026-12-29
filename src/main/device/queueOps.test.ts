import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Playlist, PlaylistItem } from "@shared/model";

// A playlist load belongs to the streamer it started on: switched to another, or disconnected, it
// stops there rather than adding the rest of the playlist to a streamer no longer chosen.
const item = (title: string): PlaylistItem => ({
  title,
  artist: "The Mock Artists",
  album: "Amber Nights",
  artUrl: null,
  serverUdn: "uuid:server",
  serverName: "Server",
  objectId: `id-${title}`,
});
const playlist: Playlist = {
  id: "p1",
  name: "Evening",
  createdAt: 0,
  updatedAt: 0,
  items: [item("one"), item("two"), item("three")],
};

const added: Array<{ host: string; objectId: string }> = [];
const actions: string[] = [];
let afterAdd: () => void = () => {};
/** Ids the media server no longer has. */
let gone: string[] = [];
const moves: Array<[number, number, number]> = [];
const marked: string[][] = [];
vi.mock("../media/upnpBrowser", () => ({
  queueAdd: vi.fn((host: string, _udn: string, objectId: string, action: string) => {
    added.push({ host, objectId });
    actions.push(action);
    if (gone.includes(objectId)) return Promise.reject(new Error("701"));
    afterAdd();
    return Promise.resolve();
  }),
}));
vi.mock("../media/resolveContent", () => ({ resolveContent: vi.fn(() => Promise.resolve(null)) }));
vi.mock("../data/playlists", () => ({
  getPlaylists: () => [playlist],
  healPlaylistItem: vi.fn(),
  markPlaylistPlayed: (_id: string, missing: string[]) => {
    marked.push(missing);
    return [playlist];
  },
}));
vi.mock("../data/listeningRecord", () => ({
  listeningRecord: {
    openContext: vi.fn(),
    releaseContextBinding: vi.fn(),
    dropContextBinding: vi.fn(),
  },
}));
vi.mock("./smoipHttp", () => ({
  queueMove: (_host: string, id: number, from: number, to: number) => {
    moves.push([id, from, to]);
    return Promise.resolve();
  },
}));
const { listeningRecord } = await import("../data/listeningRecord");
const { resolveContent } = await import("../media/resolveContent");
const { QueueOps } = await import("./queueOps");

type FakeSocket = { host: string; suppressQueueRefetch: boolean; send(): void };
const socketFor = (host: string): FakeSocket => ({ host, suppressQueueRefetch: false, send() {} });

function engine(
  start: FakeSocket,
  queued = 0,
): {
  ops: InstanceType<typeof QueueOps>;
  set(s: FakeSocket | null): void;
} {
  let socket: FakeSocket | null = start;
  const ops = new QueueOps({
    host: () => socket?.host ?? null,
    socket: () => socket as never,
    queue: () => ({ total: queued }) as never,
    push: () => {},
    ensureAwake: () => Promise.resolve(),
  });
  return { ops, set: (s) => (socket = s) };
}

beforeEach(() => {
  added.length = 0;
  actions.length = 0;
  marked.length = 0;
  moves.length = 0;
  gone = [];
  afterAdd = () => {};
});

describe("a playlist load and its streamer", () => {
  it("adds every entry while the streamer stays the same, a reconnect included", async () => {
    const { ops, set } = engine(socketFor("10.0.0.5"));
    // a reconnect to the same streamer: a new socket object, the same host
    afterAdd = () => set(socketFor("10.0.0.5"));
    const run = await ops.playlistActivate("p1");
    expect(added.map((a) => a.objectId)).toEqual(["id-one", "id-two", "id-three"]);
    expect(run).toMatchObject({ added: 3, cancelled: false, finished: true });
  });

  it("stops when another streamer is chosen, adding nothing to either after the switch", async () => {
    const { ops, set } = engine(socketFor("10.0.0.5"));
    afterAdd = () => set(socketFor("10.0.0.9"));
    const run = await ops.playlistActivate("p1");
    expect(added).toEqual([{ host: "10.0.0.5", objectId: "id-one" }]);
    expect(run).toMatchObject({ added: 1, done: 1, cancelled: true, finished: true, missed: [] });
    // the entries never tried are not marked missing on the playlist
    expect(marked).toEqual([[]]);
  });

  it("stops on a disconnect", async () => {
    const { ops, set } = engine(socketFor("10.0.0.5"));
    afterAdd = () => set(null);
    const run = await ops.playlistActivate("p1");
    expect(added).toHaveLength(1);
    expect(run).toMatchObject({ added: 1, cancelled: true });
  });
});

describe("a playlist load and the queue", () => {
  it("replaces the old queue with the first entry found, when the first of all isn't", async () => {
    gone = ["id-one"];
    const { ops } = engine(socketFor("10.0.0.5"));
    const run = await ops.playlistActivate("p1");
    expect(actions).toEqual(["REPLACE", "REPLACE", "APPEND"]);
    expect(run).toMatchObject({ added: 2, done: 3, missed: ["one"] });
    expect(marked).toEqual([["one"]]);
  });

  it("is refused while another load runs, a playlist's or a list of tracks'", async () => {
    const { ops } = engine(socketFor("10.0.0.5"));
    const first = ops.playlistActivate("p1");
    await expect(ops.playlistActivate("p1")).rejects.toThrow(/Already loading “Evening”/);
    await first;
    const tracks = ops.queueTracks([item("four")], "append");
    await expect(ops.playlistActivate("p1")).rejects.toThrow(/Already queueing tracks/);
    await tracks;
    expect((await ops.playlistActivate("p1")).added).toBe(3);
  });

  it("stops for whatever takes the queue after it, which waits for the entry on its way", async () => {
    const { ops } = engine(socketFor("10.0.0.5"));
    let over: Promise<unknown> = Promise.resolve();
    afterAdd = () => {
      if (added.length === 1) over = ops.overtake().then(() => actions.push("the album"));
    };
    const run = await ops.playlistActivate("p1");
    await over;
    expect(actions).toEqual(["REPLACE", "the album"]);
    expect(run).toMatchObject({ added: 1, cancelled: true });
    // with nothing loading there is nothing to wait for
    await ops.overtake();
  });

  it("stops when another app replaces or clears the queue under it, and only then", async () => {
    playlist.items = Array.from({ length: 8 }, (_, i) => item(`t${i}`));
    const loading = (heard: (n: number) => number | null) => {
      const { ops } = engine(socketFor("10.0.0.5"));
      afterAdd = () => ops.heardLength(heard(added.length));
      added.length = 0;
      return ops.playlistActivate("p1");
    };
    // the old queue's length still, then its own, one track taken out on the way
    expect((await loading((n) => (n === 1 ? 40 : n > 5 ? n - 1 : n))).cancelled).toBe(false);
    // an album of two tracks in its place after the sixth
    expect(await loading((n) => (n === 6 ? 2 : n))).toMatchObject({ added: 6, cancelled: true });
    expect(await loading((n) => (n === 5 ? 0 : n))).toMatchObject({ added: 5, cancelled: true });
    expect(await loading((n) => (n === 3 ? 0 : n))).toMatchObject({ added: 3, cancelled: true });
    playlist.items = [item("one"), item("two"), item("three")];
  });

  it("tells an album put in its place from one added to its queue, by the queue itself", async () => {
    playlist.items = Array.from({ length: 8 }, (_, i) => item(`t${i}`));
    const loading = (queue: (n: number) => string[]) => {
      const socket = socketFor("10.0.0.5");
      const { ops } = engine(socket);
      const asked = vi.fn(() => ops.heardQueue(queue(added.length)));
      socket.send = asked;
      afterAdd = () => ops.heardLength(queue(added.length).length);
      added.length = 0;
      return ops.playlistActivate("p1").then((run) => ({ run, asked: asked.mock.calls.length }));
    };
    const mine = (n: number) => Array.from({ length: n }, (_, i) => `t${i}`);
    const album = Array.from({ length: 12 }, (_, i) => `a${i}`);
    const replaced = await loading((n) => (n < 5 ? mine(n) : [...album, ...mine(n).slice(5)]));
    expect(replaced.run).toMatchObject({ added: 5, cancelled: true });
    // what plays from the album's queue is never the playlist's
    expect(listeningRecord.dropContextBinding).toHaveBeenCalledOnce();
    expect(listeningRecord.releaseContextBinding).not.toHaveBeenCalled();
    // read once while it loads, not at every track after, and once as it ends
    const joined = await loading((n) => (n < 5 ? mine(n) : [...mine(n), ...album]));
    expect(joined).toMatchObject({ run: { added: 8, cancelled: false }, asked: 2 });
    expect(listeningRecord.releaseContextBinding).toHaveBeenCalledOnce();
    playlist.items = [item("one"), item("two"), item("three")];
  });

  it("isn't marked played when it never reached the queue", async () => {
    const ops = new QueueOps({
      host: () => "10.0.0.5",
      socket: () => socketFor("10.0.0.5") as never,
      queue: () => null,
      push: () => {},
      ensureAwake: () => Promise.reject(new Error("won't wake")),
    });
    await expect(ops.playlistActivate("p1")).rejects.toThrow("won't wake");
    expect(marked).toEqual([]);
    expect(ops.batching).toBe(false);
  });
});

describe("a removed track put back", () => {
  it("goes to the row it was on", async () => {
    vi.mocked(resolveContent).mockResolvedValueOnce({
      serverUdn: "uuid:server",
      objectId: "id-two",
    } as never);
    const queue = { items: [{ id: 11 }, { id: 13 }, { id: 14 }] };
    const ops = new QueueOps({
      host: () => "10.0.0.5",
      socket: () => socketFor("10.0.0.5") as never,
      queue: () => queue as never,
      push: () => {},
      ensureAwake: () => Promise.resolve(),
    });
    afterAdd = () => queue.items.push({ id: 25 });
    expect(await ops.queueRestore(item("two"), 1)).toEqual({ status: "ok", id: 25 });
    expect(actions).toEqual(["APPEND"]);
    // from the end, where it landed, to the second row
    expect(moves).toEqual([[25, 3, 1]]);
  });

  it("says when it can't be found", async () => {
    const { ops } = engine(socketFor("10.0.0.5"));
    expect(await ops.queueRestore(item("two"), 1)).toEqual({ status: "not-found" });
    expect(added).toEqual([]);
  });
});

describe("a list of tracks on the same batch", () => {
  const three = [item("one"), item("two"), item("three")];
  const ids = (): string[] => added.map((a) => a.objectId);

  it("replaces with the first and appends the rest, saying how long the queue it replaced was", async () => {
    const { ops } = engine(socketFor("10.0.0.5"), 17);
    const res = await ops.queueTracks(three, "replace");
    expect(ids()).toEqual(["id-one", "id-two", "id-three"]);
    expect(actions).toEqual(["REPLACE", "APPEND", "APPEND"]);
    expect(res).toEqual({ added: 3, missed: [], total: 3, replaced: 17 });
  });

  it("leaves the list in its order after the playing track, whatever the verb", async () => {
    const { ops } = engine(socketFor("10.0.0.5"));
    await ops.queueTracks(three, "play_next");
    // each PLAY_NEXT lands right after the playing track, so the list goes in reversed
    expect(ids()).toEqual(["id-three", "id-two", "id-one"]);
    expect(actions).toEqual(["PLAY_NEXT", "PLAY_NEXT", "PLAY_NEXT"]);
    added.length = 0;
    actions.length = 0;
    const res = await ops.queueTracks(three, "play_now");
    // the rest go in as next, reversed, and the first last, played now: one, two, three
    expect(ids()).toEqual(["id-three", "id-two", "id-one"]);
    expect(actions).toEqual(["PLAY_NEXT", "PLAY_NEXT", "PLAY_NOW"]);
    expect(res.replaced).toBeNull();
  });

  it("names what it couldn't add, in the list's order", async () => {
    const { ops, set } = engine(socketFor("10.0.0.5"));
    afterAdd = () => set(socketFor("10.0.0.9"));
    const res = await ops.queueTracks(three, "append");
    expect(res).toEqual({ added: 1, missed: ["two", "three"], total: 3, replaced: null });
  });

  it("holds the one-run claim with a playlist load", async () => {
    const { ops } = engine(socketFor("10.0.0.5"));
    const loading = ops.playlistActivate("p1");
    await expect(ops.queueTracks(three, "append")).rejects.toThrow(/Already loading “Evening”/);
    await loading;
    expect((await ops.queueTracks(three, "append")).added).toBe(3);
  });
});
