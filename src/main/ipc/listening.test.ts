import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { playAlbumKey, playKey, type MediaIndexPools, type MediaNode } from "@shared/model";
import { ask } from "./__fixtures__/handlers";

// History's own reads and files: which cover a play is drawn with, and what is written where.
const did: string[] = [];
let picked: string | null = null;
let offered = "";
let pools: MediaIndexPools[] = [];
let caught: Record<string, string> = {};
let byAlbum = new Map<string, string>();
vi.mock("electron", () => ({
  app: { getPath: () => "/downloads", on: () => {} },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: {
    showSaveDialog: (o: { defaultPath: string }) => {
      offered = o.defaultPath;
      return Promise.resolve({ canceled: picked === null, filePath: picked ?? undefined });
    },
  },
}));
vi.mock("../app/guard", async () => (await import("./__fixtures__/handlers")).guard);
vi.mock("../app/broadcast", () => ({
  broadcastListening: () => did.push("listening"),
  broadcastPlayStats: () => did.push("play counts"),
}));
vi.mock("../app/runtime", () => ({ deviceManager: { snapshot: () => ({ systemInfo: null }) } }));
vi.mock("../app/windows", () => ({ getMainWindow: () => null }));
vi.mock("../data/playStats", () => ({ playStatsFromRecord: () => Promise.resolve({}) }));
vi.mock("../data/listeningRecord", () => ({
  listeningRecord: {
    clear: () => Promise.resolve(void did.push("cleared")),
    stats: () => ({ events: 0 }),
    readYear: (y: number) => `year ${y}`,
    presetLastAlbum: (_udn: string | null, slot: number) => `slot ${slot}`,
    exportToFile: () => Promise.resolve(12),
  },
}));
vi.mock("../lookups/recentArt", () => ({
  recentArtGet: (k: string) => caught[k] ?? null,
  capturesByAlbum: () => byAlbum,
}));
vi.mock("../media/mediaIndex", () => ({ pools: () => pools }));
const { registerListeningIpc } = await import("./listening");
registerListeningIpc();

const track = (title: string, artUrl: string | null, album = "Record"): MediaNode =>
  ({ id: title, title, artist: "Band", album, artUrl }) as MediaNode;
const inLibrary = (...tracks: MediaNode[]): MediaIndexPools[] => [
  { udn: "s", serverName: "S", albums: [], artists: [], tracks },
];
const key = (title: string, album = "Record"): string => playKey(title, "Band", album);
const art = async (...keys: unknown[]) => ask("libraryArtByKeys", [keys]);

beforeEach(() => {
  did.length = 0;
  picked = null;
  pools = [];
  caught = {};
  byAlbum = new Map();
  vi.unstubAllEnvs();
});

describe("the cover a play is drawn with", () => {
  it("is the track's own in the library, a later copy's when the first has none", async () => {
    pools = inLibrary(track("One", null), track("One", "own.jpg"), track("One", "later.jpg"));
    caught = { [key("One")]: "caught.jpg" };
    expect(await art(key("One"))).toEqual({ [key("One")]: "own.jpg" });
  });

  it("else the one caught as it played, else its album's in the library, else its album's caught", async () => {
    pools = inLibrary(track("One", null), track("Two", "album.jpg"));
    caught = { [key("One")]: "caught.jpg" };
    expect(await art(key("One"))).toEqual({ [key("One")]: "caught.jpg" });
    caught = {};
    expect(await art(key("One"))).toEqual({ [key("One")]: "album.jpg" });
    expect(await art(key("Not held"))).toEqual({ [key("Not held")]: "album.jpg" });
    pools = [];
    byAlbum = new Map([[playAlbumKey(key("One")) as string, "another of its tracks.jpg"]]);
    expect(await art(key("One"))).toEqual({ [key("One")]: "another of its tracks.jpg" });
    byAlbum = new Map();
    expect(await art(key("One"))).toEqual({ [key("One")]: null });
  });

  it("is never another album's, or anything for a play of no album", async () => {
    pools = inLibrary(track("Two", "other.jpg", "Another"));
    expect(await art(key("One"))).toEqual({ [key("One")]: null });
    const loose = playKey("One", "Band", null);
    expect(await art(loose)).toEqual({ [loose]: null });
  });

  it("is asked of keys alone", async () => {
    expect(await art()).toEqual({});
    expect(await art(5, null)).toEqual({});
    expect(await ask("libraryArtByKeys", ["no list"])).toEqual({});
  });
});

describe("the record", () => {
  it("cleared, tells every window", async () => {
    expect(await ask("listeningClear")).toEqual({ events: 0 });
    await vi.waitFor(() => expect(did).toHaveLength(3));
    expect(did[0]).toBe("cleared");
  });

  it("is read by a year or a slot that is a number", async () => {
    expect(await ask("listeningYear", [2026])).toBe("year 2026");
    expect(await ask("listeningYear", ["2026"])).toEqual({ events: [], unreadable: 0 });
    expect(await ask("presetLastAlbum", [5])).toBe("slot 5");
    expect(await ask("presetLastAlbum", ["5"])).toBeNull();
  });

  it("exported says how many and by what name; nothing when the dialog is closed", async () => {
    expect(await ask("listeningExport")).toBeNull();
    picked = "/somewhere/mine.jsonl";
    expect(await ask("listeningExport")).toEqual({ file: "mine.jsonl", events: 12 });
  });
});

describe("the stats picture", () => {
  const png = new Uint8Array([1, 2, 3]);
  it("is written where it is asked for, offered under its name in Downloads", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tt-card-"));
    picked = join(dir, "card.png");
    expect(await ask("statsCardSave", [png, "my year 2026.png"])).toEqual({ file: "card.png" });
    expect(offered).toBe(join("/downloads", "my_year_2026.png"));
    expect([...readFileSync(picked)]).toEqual([1, 2, 3]);
  });

  it("is never named out of its folder", async () => {
    const dir = mkdtempSync(join(tmpdir(), "tt-card-"));
    vi.stubEnv("TASTYTUNES_TEST_SAVE_DIR", dir);
    await ask("statsCardSave", [png, "../../elsewhere.png"]);
    await ask("statsCardSave", [png, ""]);
    expect(readdirSync(dir).sort()).toEqual(["elsewhere.png", "tastytunes-listening.png"]);
    expect(existsSync(join(dir, "..", "..", "elsewhere.png"))).toBe(false);
  });

  it("is a picture, with a name", async () => {
    await expect(ask("statsCardSave", ["not one", "a.png"])).rejects.toThrow("bad card");
    await expect(ask("statsCardSave", [png, 5])).rejects.toThrow("bad card");
    expect(await ask("statsCardSave", [png, "a.png"])).toBeNull();
  });
});
