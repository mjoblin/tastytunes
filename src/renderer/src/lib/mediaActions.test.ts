import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaNode, MediaInfoTarget } from "@shared/model";
import type { MediaRef } from "./mediaRef";

// THE VERBS EVERY LIST SHARES over something that may have moved: the id it was kept with first,
// then what it is, and what is said when neither is found.
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const api = vi.hoisted(() => {
  const api = {
    mediaQueueAdd: vi.fn<(udn: string, id: string, action: string) => Promise<void>>(),
    mediaAlbumPlay: vi.fn<(udn: string, id: string, opts: unknown) => Promise<{ ok: boolean }>>(),
    mediaPresetSave: vi.fn<(udn: string, id: string, slot: number) => Promise<void>>(),
    contentResolve: vi.fn<(ref: unknown) => Promise<unknown>>(),
    mediaNodeInfo: vi.fn<(q: { kind: string; objectId?: string }) => Promise<unknown>>(),
    command: vi.fn<(c: unknown) => Promise<void>>(),
    undoLabelSet: () => Promise.resolve(),
    setSettings: vi.fn((patch: unknown) => Promise.resolve(patch)),
  };
  (globalThis as Record<string, unknown>).tastytunes = api;
  return api;
});
const actions = await import("./mediaActions");
const { QueueDeclined } = await import("@/api");
const { useStore } = await import("@/store");

const song = (over: Partial<MediaRef> = {}): MediaRef =>
  ({ kind: "track", title: "Song", artist: "Band", album: "Record", ...over }) as MediaRef;
const kept = song({ serverUdn: "s", objectId: "old" });
const node = (over: Partial<MediaNode> = {}): MediaNode =>
  ({ id: "t1", title: "Song", serverUdn: "s", isContainer: false, ...over }) as MediaNode;
const said = (): string | undefined => useStore.getState().toast?.text;
const opened: unknown[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockReset();
  api.mediaQueueAdd.mockResolvedValue();
  api.mediaPresetSave.mockResolvedValue();
  api.contentResolve.mockResolvedValue({ serverUdn: "s", objectId: "new" });
  api.command.mockResolvedValue();
  api.setSettings.mockImplementation((patch) => Promise.resolve(patch));
  opened.length = 0;
  useStore.setState({ toast: null, openInLibrary: (to: unknown) => void opened.push(to) } as never);
});
afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
});
const sends = (): unknown[] => api.mediaQueueAdd.mock.calls.map((c) => c.slice(0, 3));

describe("a track played now", () => {
  it("goes by the id it was kept with, asking no more", async () => {
    expect(await actions.playRefNow(kept)).toBe(true);
    expect(sends()).toEqual([["s", "old", "PLAY_NOW"]]);
    expect(api.contentResolve).not.toHaveBeenCalled();
  });

  it("goes by what it is when that id fails, or was never kept", async () => {
    api.mediaQueueAdd.mockRejectedValueOnce(new Error("gone"));
    expect(await actions.playRefNow(kept)).toBe(true);
    expect(sends().at(-1)).toEqual(["s", "new", "PLAY_NOW"]);
    api.mediaQueueAdd.mockClear();
    expect(await actions.playRefNow(song({ serverUdn: "s" }))).toBe(true);
    expect(sends()).toEqual([["s", "new", "PLAY_NOW"]]);
  });

  it("says its library is away, where that is why", async () => {
    api.mediaQueueAdd.mockRejectedValue(new Error("gone"));
    api.contentResolve.mockResolvedValue(null);
    const shelf = { udn: "s", serverName: "Shelf", gone: true };
    for (const [libraries, why] of [
      [[{ udn: "o", serverName: "Other", gone: true }, shelf], "Shelf"],
      [[{ ...shelf, gone: false }], "on any server"],
      [[{ ...shelf, udn: "o" }], "on any server"],
    ] as const) {
      useStore.setState({ mediaIndex: libraries } as never);
      await actions.playRefNow(kept);
      expect(said()).toContain(why);
    }
    useStore.setState({ mediaIndex: [] });
  });

  it("says when no server has it, and when the one that has it can't play it", async () => {
    api.contentResolve.mockResolvedValue(null);
    expect(await actions.playRefNow(song())).toBe(false);
    expect(said()).toBe("Couldn't find “Song” on any server");
    api.contentResolve.mockResolvedValue({ serverUdn: "s", objectId: "new" });
    api.mediaQueueAdd.mockRejectedValue(new Error("busy"));
    expect(await actions.playRefNow(song())).toBe(false);
    expect(said()).toBe("Couldn't play “Song”");
  });

  it("asked twice at once is one play; asked again after, another", async () => {
    await Promise.all([actions.playRefNow(kept), actions.playRefNow(kept)]);
    expect(sends()).toHaveLength(1);
    await actions.playRefNow(kept);
    expect(sends()).toHaveLength(2);
  });
});

describe("more than the streamer takes at once, declined", () => {
  it("is the answer: nothing is looked for or said", async () => {
    api.mediaQueueAdd.mockRejectedValue(new QueueDeclined());
    expect(await actions.playRefNow(kept)).toBe(false);
    expect(await actions.queueRef(kept, "REPLACE")).toBe(false);
    api.mediaAlbumPlay.mockRejectedValue(new QueueDeclined());
    expect(await actions.playAlbumNode(node({ id: "al", title: "Record" }))).toBe(false);
    expect(api.contentResolve).not.toHaveBeenCalled();
    expect(said()).toBeUndefined();
  });
});

describe("a track queued", () => {
  it.each(["PLAY_NEXT", "APPEND", "REPLACE"] as const)(
    "%s: by its id, else by what it is",
    async (action) => {
      api.mediaQueueAdd.mockRejectedValueOnce(new Error("gone"));
      const done = actions.queueRef(kept, action);
      await vi.advanceTimersByTimeAsync(3000);
      expect(await done).toBe(true);
      expect(sends()).toEqual([
        ["s", "old", action],
        ["s", "new", action],
      ]);
    },
  );

  it("says when it can't be", async () => {
    api.mediaQueueAdd.mockRejectedValue(new Error("busy"));
    expect(await actions.queueRef(song(), "REPLACE")).toBe(false);
    expect(said()).toBe("Couldn't queue “Song”");
  });
});

describe("an album played", () => {
  const album = node({ id: "al", title: "Record", isContainer: true, titlePath: ["A", "Record"] });
  it("is main's one album play, by its folder path", async () => {
    api.mediaAlbumPlay.mockResolvedValue({ ok: true });
    expect(await actions.playAlbumNode(album)).toBe(true);
    expect(api.mediaAlbumPlay.mock.calls[0].slice(0, 3)).toEqual([
      "s",
      "al",
      { titlePath: ["A", "Record"] },
    ]);
    expect(said()).toBeUndefined();
  });

  it("says when it failed, or isn't there any more", async () => {
    api.mediaAlbumPlay.mockResolvedValue({ ok: false });
    expect(await actions.playAlbumNode(album)).toBe(false);
    expect(said()).toBe("Couldn't play “Record”");
    useStore.setState({ toast: null });
    api.mediaAlbumPlay.mockRejectedValue(new Error("busy"));
    expect(await actions.playAlbumNode(album)).toBe(false);
    expect(said()).toBe("Couldn't play “Record”");
  });

  it("does nothing for one no server holds", async () => {
    expect(await actions.playAlbumNode({ ...album, serverUdn: undefined })).toBe(false);
    expect(api.mediaAlbumPlay).not.toHaveBeenCalled();
  });
});

describe("a preset saved from a list", () => {
  it("is found first, saved in its slot, and said with the way there", async () => {
    await actions.saveRefToPreset(song(), 12, null);
    expect(api.mediaPresetSave).toHaveBeenCalledWith("s", "new", 12);
    expect(useStore.getState().toast).toMatchObject({
      kind: "success",
      text: "Saved “Song” to preset 12",
      action: { screen: "presets" },
    });
  });

  it("fails aloud, so its panel stays open", async () => {
    api.mediaPresetSave.mockRejectedValue(new Error("full"));
    await expect(actions.saveRefToPreset(kept, 12, null)).rejects.toThrow();
    expect(said()).toBe("Couldn't save the preset");
    api.contentResolve.mockResolvedValue(null);
    await expect(actions.saveRefToPreset(song(), 12, null)).rejects.toThrow();
    expect(said()).toBe("Couldn't find “Song” to save");
  });
});

describe("a track opened in the Library", () => {
  const albumOf = (over: Partial<MediaNode>, tracks?: MediaNode[]) =>
    ({
      node: node({ id: "al", title: "Record", isContainer: true, ...over }),
      tracks,
    }) as MediaInfoTarget;
  const track = node({ id: "t1", album: "Record", parentId: "scope", durationSecs: 200 });
  const answers = (album: MediaInfoTarget | null, exact: MediaNode | null = track) =>
    api.mediaNodeInfo.mockImplementation((q) =>
      Promise.resolve(
        q.kind === "album"
          ? album
          : q.objectId === "old" && !exact
            ? null
            : { node: exact ?? track },
      ),
    );

  it("lands on its album, at the track", async () => {
    answers(albumOf({ titlePath: ["Music", "Record"] }, [track]));
    expect(await actions.openRefInLibrary(kept)).toBe(true);
    expect(opened).toEqual([
      {
        serverUdn: "s",
        objectId: "al",
        titlePath: ["Music", "Record"],
        title: "Record",
        track: "Song",
        trackId: "t1",
        trackSecs: 200,
      },
    ]);
  });

  it("is looked for by what it is when its id finds nothing", async () => {
    answers(albumOf({}, [track]), null);
    expect(await actions.openRefInLibrary(kept)).toBe(true);
    expect(opened).toHaveLength(1);
  });

  it("lands on its own folder when the album of that name doesn't hold it", async () => {
    const other = (over: Partial<MediaNode>) => [
      node({ title: "Song", durationSecs: 200, ...over }),
    ];
    for (const album of [
      albumOf({}, other({ title: "Another" })),
      albumOf({}, other({ durationSecs: 203 })),
      albumOf({ serverUdn: "elsewhere" }, [track]),
      albumOf({ isContainer: false }, [track]),
      null,
    ]) {
      opened.length = 0;
      answers(album);
      expect(await actions.openRefInLibrary(kept)).toBe(true);
      expect(opened[0]).toMatchObject({ objectId: "scope", titlePath: ["Record"] });
    }
  });

  it("takes a length two seconds off, or none given, for the same track", async () => {
    for (const secs of [202, 198, null]) {
      opened.length = 0;
      answers(albumOf({}, [node({ durationSecs: secs })]));
      await actions.openRefInLibrary(kept);
      expect(opened[0]).toMatchObject({ objectId: "al" });
    }
  });

  it("says when it isn't there, and opens nothing", async () => {
    api.mediaNodeInfo.mockResolvedValue(null);
    expect(await actions.openRefInLibrary(kept)).toBe(false);
    expect(await actions.openRefInLibrary(song({ kind: "station" as never }))).toBe(false);
    expect(said()).toBe("Couldn't find “Song” in the library");
    expect(opened).toEqual([]);
  });

  it("looks for the album by the artist it is filed under, else the track's own", async () => {
    const asked = (): unknown =>
      api.mediaNodeInfo.mock.calls.map((c) => c[0]).findLast((q) => q.kind === "album");
    answers(albumOf({}, [track]), { ...track, albumArtist: "Various" });
    await actions.openRefInLibrary(kept);
    expect(asked()).toMatchObject({ title: "Record", artist: "Various" });
    answers(albumOf({}, [track]));
    await actions.openRefInLibrary(kept);
    expect(asked()).toMatchObject({ title: "Record", artist: "Band" });
  });

  it("an album lands on itself, by its folder path where it has one", async () => {
    api.mediaNodeInfo.mockResolvedValue(albumOf({}));
    await actions.openRefInLibrary(song({ kind: "album", title: "Record" }));
    expect(opened).toEqual([
      { serverUdn: "s", objectId: "al", titlePath: ["Record"], title: "Record" },
    ]);
  });
});

describe("an album opened in the Library", () => {
  it("lands on it; one no server holds opens nothing", () => {
    const album = node({ id: "al", title: "Record", isContainer: true });
    actions.openAlbumNode({ ...album, serverUdn: undefined });
    expect(opened).toEqual([]);
    actions.openAlbumNode(album);
    expect(opened).toEqual([
      { serverUdn: "s", objectId: "al", titlePath: ["Record"], title: "Record" },
    ]);
  });
});

describe("a track played from a moment in it", () => {
  const album = node({ id: "al", title: "Record", isContainer: true });
  const two = node({ id: "t2", title: "Two", album: "Record", durationSecs: 200 });
  const playing = (title: string, over: object = {}, controls = ["seek"], state = "play") =>
    useStore.setState({
      playState: { state, metadata: { title, album: "Record", duration: 200, ...over } },
      nowPlaying: { controls },
    } as never);
  beforeEach(() =>
    useStore.setState({
      queue: {
        items: [
          { id: 1, metadata: { title: "One", album: "Record", duration: 100 } },
          { id: 2, metadata: { title: "Two", album: "Record", duration: 200 } },
        ],
      },
      effectivePlayId: 1,
      playState: null,
      nowPlaying: null,
    } as never),
  );
  const sent = (): unknown[] => api.command.mock.calls.map((c) => c[0]);

  it("seeks in the one playing, never past its ends", async () => {
    await actions.playTrackAt(album, two, 0.5, true);
    await actions.playTrackAt(album, two, 1.5, true);
    await actions.playTrackAt(album, two, -1, true);
    expect(sent()).toEqual([100, 200, 0].map((positionSecs) => ({ type: "seek", positionSecs })));
  });

  it("moves to another in the queue, and seeks once it plays and can", async () => {
    const done = actions.playTrackAt(album, two, 0.5, false);
    await vi.advanceTimersByTimeAsync(10);
    expect(sent()).toEqual([{ type: "playQueueId", queueId: 2 }]);
    // the beat before it plays, a seek not offered yet, another song, another album's, a live take
    playing("Two", {}, ["seek"], "buffering");
    playing("Two", {}, []);
    playing("One");
    playing("Two", { album: "Live" });
    playing("Two", { duration: 300 });
    await vi.advanceTimersByTimeAsync(10);
    expect(sent()).toHaveLength(1);
    playing("Two");
    await done;
    expect(sent()[1]).toEqual({ type: "seek", positionSecs: 100 });
  });

  it("plays from the start when asked for its first moments, or when it never says it can seek", async () => {
    playing("Two");
    await actions.playTrackAt(album, two, 0.005, false);
    expect(sent()).toHaveLength(1);
    playing("One");
    const done = actions.playTrackAt(album, two, 0.5, false);
    await vi.advanceTimersByTimeAsync(6001);
    await done;
    expect(sent()).toHaveLength(2);
  });

  it("is found among its title's others by its album and its length", async () => {
    const row = (id: number, album: string, duration: number) => ({
      id,
      metadata: { title: "Two", album, duration },
    });
    const items = [row(5, "Live", 200), row(6, "Record", 420), row(7, "Record", 200)];
    useStore.setState({ queue: { items } } as never);
    await actions.playTrackAt(album, two, 0, false);
    expect(sent()).toEqual([{ type: "playQueueId", queueId: 7 }]);
  });

  it("plays nothing the queue doesn't hold", async () => {
    await actions.playTrackAt(album, { ...two, title: "Three" }, 0.5, false);
    expect(sent()).toEqual([]);
  });
});
