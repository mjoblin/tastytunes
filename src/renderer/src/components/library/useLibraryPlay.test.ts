import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LARGE_QUEUE_TRACKS,
  presetVolumeKey,
  type AppSettings,
  type MediaIndexPools,
  type MediaNode,
} from "@shared/model";

// THE LIBRARY'S PLAY VERBS: what each sends, what each says when it can't, and which of them the
// row's own wash acknowledges.
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const api = vi.hoisted(() => {
  const api = {
    mediaQueueAdd: vi.fn<(udn: string, id: string, action: string) => Promise<void>>(),
    mediaAlbumPlay: vi.fn<(udn: string, id: string, opts: unknown) => Promise<{ ok: boolean }>>(),
    mediaBrowse: vi.fn<(udn: string, id: string, titles: string[]) => Promise<MediaNode[]>>(),
    mediaPresetSave: vi.fn<(udn: string, id: string, slot: number) => Promise<void>>(),
    presetRename: vi.fn(() => Promise.resolve()),
    mediaIndexPools: vi.fn<() => Promise<unknown>>(),
    undoLabelSet: () => Promise.resolve(),
    command: () => Promise.resolve(),
    setSettings: vi.fn((patch: unknown) => Promise.resolve(patch)),
  };
  (globalThis as Record<string, unknown>).tastytunes = api;
  return api;
});
const flashed: unknown[] = [];
vi.mock("@/lib/scroll", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  flashTarget: (el: unknown) => void flashed.push(el),
}));
const { useLibraryPlay } = await import("./useLibraryPlay");
const { useStore } = await import("@/store");

const node = (id: string, over: Partial<MediaNode> = {}): MediaNode =>
  ({ id, title: id, isContainer: false, serverUdn: "s", parentId: null, ...over }) as MediaNode;
const said: string[] = [];
let closed = 0;
const el = {} as HTMLElement;

function verbs(
  over: Partial<Parameters<typeof useLibraryPlay>[0]> = {},
): ReturnType<typeof useLibraryPlay> {
  let got: ReturnType<typeof useLibraryPlay> | null = null;
  const Screen = (): null => {
    got = useLibraryPlay({
      nodeUdn: (n) => n.serverUdn ?? null,
      path: [],
      nodes: [],
      lensPools: null,
      showNotice: (m) => void said.push(m),
      setPresetPicker: () => void closed++,
      late: { current: { albumNode: null, albumArtist: null } },
      ...over,
    });
    return null;
  };
  renderToString(createElement(Screen));
  return got!;
}

beforeEach(() => {
  vi.useFakeTimers();
  for (const f of Object.values(api)) if (vi.isMockFunction(f)) f.mockReset();
  api.mediaQueueAdd.mockResolvedValue();
  api.mediaAlbumPlay.mockResolvedValue({ ok: true });
  api.mediaPresetSave.mockResolvedValue();
  api.presetRename.mockResolvedValue();
  api.setSettings.mockImplementation((patch) => Promise.resolve(patch));
  said.length = flashed.length = closed = 0;
  useStore.setState({ mediaIndex: [], toast: null });
});
afterEach(async () => {
  await vi.runOnlyPendingTimersAsync();
  vi.useRealTimers();
});
/** The verb run, the queue's own wait for what it was given gone by. */
const run = async (p: Promise<unknown>): Promise<void> => {
  await vi.advanceTimersByTimeAsync(3000);
  await p;
};
const away = () =>
  useStore.setState({ mediaIndex: [{ udn: "s", serverName: "Shelf", gone: true }] } as never);

describe("a folder's own tracks", () => {
  const folder = node("f", { isContainer: true, upnpClass: "object.container", title: "Singles" });
  const inside = (id: string, upnpClass = "object.container"): MediaNode =>
    node(id, { isContainer: true, upnpClass });
  const sent = (): unknown[] => api.mediaQueueAdd.mock.calls.map((c) => `${c[1]} ${c[2]}`);
  const sortBy = (librarySort: AppSettings["librarySort"]): void =>
    useStore.setState((s) => ({
      settings: { ...s.settings, librarySort, librarySortReversed: false },
    }));
  beforeEach(() => sortBy("server"));

  it("alone in it go as one thing, in the server's order", async () => {
    api.mediaBrowse.mockResolvedValue([node("z"), node("a")]);
    await run(verbs({ path: [{ id: "r", title: "Music" }] }).queueFolder(folder, "REPLACE"));
    expect(api.mediaAlbumPlay.mock.calls.map((c) => c.slice(0, 3))).toEqual([
      ["s", "f", { titlePath: ["Music", "Singles"] }],
    ]);
    await run(verbs().queueFolder(folder, "APPEND"));
    await run(verbs().queueFolder(folder, "PLAY_NEXT"));
    expect(sent()).toEqual(["f APPEND", "f PLAY_NEXT"]);
    expect(useStore.getState().toast?.text).toBe("Added 2 tracks to the queue");
    expect(said).toEqual([]);
  });

  it("from the folder's own page is walked to by its trail as it stands", async () => {
    api.mediaBrowse.mockResolvedValue([node("z")]);
    const path = [
      { id: "r", title: "Music" },
      { id: "f", title: "Singles" },
    ];
    await run(verbs({ path }).queueFolder(folder, "REPLACE"));
    expect(api.mediaBrowse.mock.calls[0][2]).toEqual(["Music", "Singles"]);
    expect(api.mediaAlbumPlay.mock.calls[0][2]).toEqual({ titlePath: ["Music", "Singles"] });
  });

  it("beside other folders go one by one, and nothing in those folders", async () => {
    api.mediaBrowse.mockResolvedValue([inside("d"), node("z"), node("a")]);
    await run(verbs().queueFolder(folder, "REPLACE"));
    expect(sent()).toEqual(["z REPLACE", "a APPEND"]);
    expect(api.mediaAlbumPlay).not.toHaveBeenCalled();
  });

  it("go in the order the page lists them", async () => {
    sortBy("title");
    api.mediaBrowse.mockResolvedValue([node("z"), node("a"), node("m")]);
    await run(verbs().queueFolder(folder, "REPLACE"));
    expect(sent()).toEqual(["a REPLACE", "m APPEND", "z APPEND"]);
  });

  it.each([
    [[inside("d")], "No tracks in “Singles”, only folders."],
    [[inside("d", "object.container.album.musicAlbum")], "No tracks in “Singles”, only albums."],
    [[], "“Singles” is empty."],
  ])("are said to be none, and nothing is queued", async (list, words) => {
    api.mediaBrowse.mockResolvedValue(list);
    await run(verbs().queueFolder(folder, "REPLACE"));
    expect(said).toEqual([words]);
    expect(sent()).toEqual([]);
    expect(api.mediaAlbumPlay).not.toHaveBeenCalled();
  });

  it("over two hundred of them sent one by one are asked about first", async () => {
    sortBy("title");
    api.mediaBrowse.mockResolvedValue([
      node("zz"),
      ...Array.from({ length: LARGE_QUEUE_TRACKS }, (_, i) => node(`t${i}`)),
    ]);
    // (nothing is there to ask here, which declines)
    await run(verbs().queueFolder(folder, "APPEND"));
    expect(sent()).toEqual([]);
    expect(said).toEqual([]);
    expect(useStore.getState().toast).toBeNull();
  });

  it("whose server doesn't answer queue nothing, and say so", async () => {
    api.mediaBrowse.mockRejectedValue(new Error("gone"));
    await run(verbs().queueFolder(folder, "APPEND"));
    expect(said).toEqual(["Couldn't reach the streamer. Nothing was queued."]);
  });
});

describe("a row's verb", () => {
  it.each([
    ["APPEND", true],
    ["PLAY_NEXT", true],
    ["PLAY_NOW", false],
    ["REPLACE", false],
  ] as const)("%s is sent, its row washed: %s", async (action, washed) => {
    await run(verbs().act(node("a"), action, el));
    expect(api.mediaQueueAdd.mock.calls.map((c) => c.slice(0, 3))).toEqual([["s", "a", action]]);
    expect(flashed).toEqual(washed ? [el] : []);
    expect(said).toEqual([]);
  });

  it("that didn't land is said, and its row isn't washed", async () => {
    api.mediaQueueAdd.mockRejectedValue(new Error("busy"));
    await run(verbs().act(node("a"), "APPEND", el));
    expect(said).toEqual(["Couldn't reach the streamer. Nothing was queued."]);
    expect(flashed).toEqual([]);
  });

  it("on a library that is away says so and sends nothing", async () => {
    away();
    await run(verbs().act(node("a"), "APPEND", el));
    await run(verbs().playContainer(node("al", { isContainer: true }), null));
    await run(verbs().playAlbumFrom(node("a", { album: "Record" })));
    expect(said).toHaveLength(3);
    for (const words of said) expect(words).toContain("Shelf");
    expect(api.mediaQueueAdd).not.toHaveBeenCalled();
    expect(api.mediaAlbumPlay).not.toHaveBeenCalled();
    expect(api.mediaIndexPools).not.toHaveBeenCalled();
  });

  it("on a row of no server does nothing", async () => {
    const v = verbs({ nodeUdn: () => null });
    await run(v.act(node("a"), "APPEND", el));
    await run(v.playContainer(node("a"), null));
    await run(v.playAlbumFrom(node("a")));
    await run(v.savePreset(node("a"), 5, null));
    expect(api.mediaQueueAdd).not.toHaveBeenCalled();
    expect(api.mediaAlbumPlay).not.toHaveBeenCalled();
    expect(api.mediaPresetSave).not.toHaveBeenCalled();
    expect(said).toEqual([]);
  });
});

describe("an album or a folder played", () => {
  it("is played by its place among the folders", async () => {
    const path = [{ id: "0", title: "Music" }];
    await run(verbs({ path }).playContainer(node("Record", { isContainer: true }), null));
    expect(api.mediaAlbumPlay.mock.calls[0].slice(0, 3)).toEqual([
      "s",
      "Record",
      { titlePath: ["Music", "Record"] },
    ]);
  });

  it("that isn't there any more is said by its name", async () => {
    api.mediaAlbumPlay.mockResolvedValue({ ok: false });
    await run(verbs().playContainer(node("Record", { isContainer: true }), null));
    expect(said).toEqual([`Couldn't find "Record" in this library.`]);
  });
});

describe("Play album from here", () => {
  const track = node("t2", { parentId: "al", album: "Record", artist: "Band" });
  const album = node("al", { title: "Record", artist: "Band", isContainer: true });
  const pool = {
    udn: "s",
    serverName: "Shelf",
    albums: [album],
    artists: [],
    tracks: [track],
  } as MediaIndexPools;

  it("plays the album on screen when the row came from it", async () => {
    const path = [{ id: "al", title: "Record" }];
    await run(verbs({ path, nodes: [track] }).playAlbumFrom(track));
    expect(api.mediaAlbumPlay.mock.calls[0].slice(0, 3)).toEqual([
      "s",
      "al",
      { from: { track }, titlePath: ["Record"] },
    ]);
    expect(api.mediaIndexPools).not.toHaveBeenCalled();
  });

  it("finds a searched track's album in the index, never by what it is listed under", async () => {
    const searched = { ...track, parentId: "every-title" };
    const path = [{ id: "every-title", title: "Titles" }];
    await run(verbs({ path, lensPools: [pool] }).playAlbumFrom(searched));
    expect(api.mediaAlbumPlay.mock.calls[0].slice(0, 2)).toEqual(["s", "al"]);
    api.mediaAlbumPlay.mockClear();
    api.mediaIndexPools.mockResolvedValue([pool]);
    await run(verbs().playAlbumFrom(searched));
    expect(api.mediaAlbumPlay.mock.calls[0].slice(0, 2)).toEqual(["s", "al"]);
  });

  it("says which album it couldn't find, and plays nothing", async () => {
    api.mediaIndexPools.mockRejectedValue(new Error("no index"));
    await run(verbs().playAlbumFrom(track));
    await run(
      verbs({ lensPools: [{ ...pool, udn: "other" }] }).playAlbumFrom({ ...track, album: null }),
    );
    expect(said).toEqual([
      `Couldn't find "Record" in this library.`,
      `Couldn't find "that album" in this library.`,
    ]);
    expect(api.mediaAlbumPlay).not.toHaveBeenCalled();
  });
});

describe("Save as preset", () => {
  it("saves it, closes the picker, and says where it went", async () => {
    await run(verbs().savePreset(node("Record"), 12, null));
    expect(api.mediaPresetSave).toHaveBeenCalledWith("s", "Record", 12);
    expect(closed).toBe(1);
    expect(useStore.getState().toast?.text).toBe("Saved “Record” to preset 12");
  });

  it("keeps whose it is, an album's by the artist its page names", async () => {
    const album = node("Record", { artist: "Guest", isContainer: true });
    const late = { current: { albumNode: album, albumArtist: "Band" } };
    const kept = (slot: number): unknown =>
      (api.setSettings.mock.calls.at(-1)![0] as Pick<AppSettings, "presetArtists">).presetArtists[
        presetVolumeKey(undefined, slot)
      ];
    await run(verbs({ late }).savePreset(album, 12, null));
    expect(kept(12)).toBe("Band");
    await run(verbs({ late }).savePreset(node("Song", { artist: "Guest" }), 13, null));
    expect(kept(13)).toBe("Guest");
    late.current.albumArtist = null as never;
    await run(verbs({ late }).savePreset(album, 14, null));
    expect(kept(14)).toBe("Guest");
  });

  it("fails aloud with the picker left open", async () => {
    api.mediaPresetSave.mockRejectedValue(new Error("full"));
    await expect(verbs().savePreset(node("Record"), 12, "Mine")).rejects.toThrow();
    expect(said).toEqual(["Couldn't save the preset."]);
    expect(closed).toBe(0);
    expect(useStore.getState().toast).toBeNull();
  });
});
