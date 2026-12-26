import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/model";
import type { ToolContext, ToolResult } from "./toolkit";

// The lookups' tools with no streamer connected, over stand-in lookups that say what they were
// asked and find nothing.
const asked = vi.hoisted(() => ({ artists: [] as string[], albums: [] as string[] }));
vi.mock("../../data/persist", () => ({
  getSettings: () => ({ ...DEFAULT_SETTINGS, artistInfo: true }),
}));
vi.mock("../../media/upnpBrowser", () => ({}));
vi.mock("../../media/mediaIndex", () => ({ pools: () => [], poolsKept: () => [] }));
vi.mock("../../media/resolveContent", () => ({ indexFinder: () => () => null }));
vi.mock("../../lookups/artistInfo", () => ({
  fetchArtistInfoForCredit: (name: string) => {
    asked.artists.push(name);
    return Promise.resolve(null);
  },
}));
vi.mock("../../lookups/albumInfo", () => ({
  fetchAlbumInfo: (artist: string, album: string) => {
    asked.albums.push(`${artist} / ${album}`);
    return Promise.resolve(null);
  },
}));
vi.mock("../../lookups/lyrics", () => ({ fetchLyrics: () => Promise.resolve(null) }));

const { audioTools } = await import("./audioTools");

const NOT_CONNECTED = "Not connected to a streamer.";
const tools = audioTools({
  dm: {},
  connected: () => {
    throw new Error(NOT_CONNECTED);
  },
} as unknown as ToolContext);
const call = async (name: string, args: Record<string, unknown>): Promise<ToolResult> =>
  tools[name].handler(args);

beforeEach(() => {
  asked.artists = [];
  asked.albums = [];
});

describe("liner notes for an agent, with no streamer connected", () => {
  it("looks up the artist or the album it names", async () => {
    await call("get_artist_info", { artist: "The Cure" });
    await call("get_album_info", { artist: "The Cure", album: "Disintegration" });
    expect(asked).toEqual({ artists: ["The Cure"], albums: ["The Cure / Disintegration"] });
  });

  it("needs one for what is playing", async () => {
    await expect(call("get_artist_info", {})).rejects.toThrow(NOT_CONNECTED);
    await expect(call("get_album_info", { artist: "The Cure" })).rejects.toThrow(NOT_CONNECTED);
    expect(asked).toEqual({ artists: [], albums: [] });
  });
});
