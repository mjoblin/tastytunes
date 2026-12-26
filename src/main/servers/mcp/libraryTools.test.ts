import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type ConnectionState, type MediaNode } from "@shared/model";
import type { ToolContext } from "./toolkit";

// search_library over a stand-in index of one server, and a streamer that lists a second one with
// no index, searched through it.
const lib = vi.hoisted(() => ({
  saved: [] as Array<{ udn: string; serverName: string }>,
  searched: [] as string[],
  listings: 0,
}));
vi.mock("electron", () => ({ nativeImage: {} }));
vi.mock("../../data/persist", () => ({ getSettings: () => DEFAULT_SETTINGS }));
vi.mock("../../media/upnpBrowser", async (importActual) => ({
  ...(await importActual<typeof import("../../media/upnpBrowser")>()),
  refreshServers: () => {
    lib.listings++;
    return Promise.resolve([
      { udn: "uuid:nas", name: "NAS", model: null, isStreamer: false, searchable: true },
      { udn: "uuid:mac", name: "Mac", model: null, isStreamer: false, searchable: true },
    ]);
  },
}));
vi.mock("../../media/mediaIndex", () => ({
  pools: () => lib.saved.map((p) => ({ ...p, albums: [], artists: [], tracks: [] })),
  poolsKept: () => [],
  status: () => lib.saved.map((p) => ({ udn: p.udn, state: "ready" })),
  ensureFresh: () => {},
  rebuild: () => Promise.resolve(),
  searchServer: (host: string, udn: string) => {
    lib.searched.push(`${udn} through ${host || "none"}`);
    return Promise.resolve({ items: [track], total: 1 });
  },
}));
vi.mock("../../media/resolveContent", () => ({ indexFinder: () => () => null }));

const track: MediaNode = {
  id: "t1",
  parentId: null,
  title: "Plainsong",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "The Cure",
  album: "Disintegration",
  year: null,
  trackNumber: 1,
  durationSecs: 300,
};
const { libraryTools } = await import("./libraryTools");

const NOT_CONNECTED = "Not connected to a streamer.";
async function search(connection: ConnectionState, args: Record<string, unknown> = {}) {
  const tools = libraryTools({
    dm: { connectionNow: connection },
    connected: () => {
      throw new Error(NOT_CONNECTED);
    },
  } as unknown as ToolContext);
  const answer = await tools.search_library.handler({ query: "plainsong", ...args });
  return JSON.parse((answer.content[0] as { text: string }).text) as {
    total: number;
    note?: string;
    results: Array<{ server: string; title: string }>;
  };
}
const off: ConnectionState = { phase: "idle" };

beforeEach(() => {
  lib.saved = [{ udn: "uuid:nas", serverName: "NAS" }];
  lib.searched = [];
  lib.listings = 0;
});

describe("an agent's search of the library", () => {
  it("answers from the saved index with no streamer connected, and says so", async () => {
    const found = await search(off);
    expect(found.results).toMatchObject([{ server: "NAS", title: "Plainsong" }]);
    expect(found.note).toBe(
      "No streamer is connected, so only the saved library indexes were searched.",
    );
    expect(lib).toMatchObject({ searched: ["uuid:nas through none"], listings: 0 });
  });

  it("needs a streamer where no index is saved, or not that server's", async () => {
    await expect(search(off, { server_udn: "uuid:mac" })).rejects.toThrow(NOT_CONNECTED);
    lib.saved = [];
    await expect(search(off)).rejects.toThrow(NOT_CONNECTED);
    expect(lib.searched).toEqual([]);
  });

  it("asks every server the streamer lists while one is connected", async () => {
    const found = await search({ phase: "connected", host: "10.0.0.9" });
    expect(lib.searched).toEqual(["uuid:nas through 10.0.0.9", "uuid:mac through 10.0.0.9"]);
    expect(found.note).toBeUndefined();
  });
});
