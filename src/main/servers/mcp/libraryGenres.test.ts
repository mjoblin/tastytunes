import { describe, expect, it, vi } from "vitest";
import { genreReader } from "@shared/genreReader";
import { DEFAULT_SETTINGS, type MediaIndexPools, type MediaNode } from "@shared/model";
import type { ToolContext } from "./toolkit";

// What an agent is told of a library's genres, which is what the app shows: MusicBrainz's and the
// files' tags together, in the counts, the filters and one thing's own facts.
const node = (id: string, over: Partial<MediaNode>): MediaNode => ({
  id,
  parentId: null,
  title: id,
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
  artUrl: null,
  artist: "Ivy Lane",
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "s1",
  serverName: "NAS",
  ...over,
});
const song = (id: string, album: string, genre?: string[]): MediaNode =>
  node(id, {
    album,
    upnpClass: "object.item.audioItem.musicTrack",
    isContainer: false,
    durationSecs: 200,
    ...(genre ? { genre } : {}),
  });
const copy = (key: string) => ({ key, tracks: 1, secs: null });
const pool: MediaIndexPools = {
  udn: "s1",
  serverName: "NAS",
  albums: [
    node("Dawn", { genre: ["Hip-Hop", "My Sundays"], copy: copy("dawn") }),
    node("Dusk", { genre: ["Unknown"], copy: copy("dusk") }),
    node("Noon", { genre: ["Unknown"] }),
  ],
  artists: [node("Ivy Lane", { upnpClass: "object.container.person.musicArtist", artist: null })],
  tracks: [song("t1", "Dawn", ["Hip-Hop"]), song("t2", "Dusk", ["Unknown"]), song("t3", "Noon")],
};
const known = { dawn: ["hip hop", "jazz rap"], dusk: ["hip hop"] };
vi.mock("electron", () => ({ nativeImage: {}, app: { getPath: () => "/nowhere" } }));
vi.mock("../../data/persist", () => ({ getSettings: () => DEFAULT_SETTINGS }));
vi.mock("../../media/mediaIndex", () => ({
  pools: () => [pool],
  poolsKept: () => [pool],
  status: () => [{ udn: "s1", state: "ready" }],
  ensureFresh: () => {},
}));
vi.mock("../../lookups/groupGenres", () => ({
  genresIn: (pools: MediaIndexPools[]) => genreReader(pools, known),
}));
const { libraryTools } = await import("./libraryTools");
const tools = libraryTools({ windowOpen: () => true } as unknown as ToolContext);
const ask = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
  const answer = await tools[name].handler(args);
  return JSON.parse((answer.content[0] as { text: string }).text) as T;
};

describe("a library's genres, as an agent is told them", () => {
  it("are counted from both, a spelling of one counted once, and Unknown is none", async () => {
    const got = await ask<{
      genres: Array<{ name: string; albums: number; tracks: number }>;
      albums_without_genre: number;
    }>("library_facets");
    expect(got.genres.map((g) => [g.name, g.albums, g.tracks])).toEqual([
      ["Hip-Hop", 2, 2],
      ["jazz rap", 1, 1],
      ["My Sundays", 1, 0],
    ]);
    expect(got.albums_without_genre).toBe(1);
  });

  it("find albums and tracks by either", async () => {
    const albums = async (genre: string) =>
      (await ask<{ albums: Array<{ title: string; genres: string[] }> }>("list_albums", { genre }))
        .albums;
    expect((await albums("hip hop")).map((a) => a.title)).toEqual(["Dawn", "Dusk"]);
    expect(await albums("my sundays")).toMatchObject([
      { title: "Dawn", genres: ["Hip-Hop", "jazz rap", "My Sundays"] },
    ]);
    const tracks = await ask<{ tracks: Array<{ title: string }> }>("list_tracks", {
      genre: "hiphop",
    });
    expect(tracks.tracks.map((t) => t.title)).toEqual(["t1", "t2"]);
    expect(await ask("list_albums", { genre: "hip" })).toMatchObject({
      total: 0,
      nearest_genres: expect.arrayContaining(["Hip-Hop"]) as string[],
    });
  });

  it("are said of one album, one track and across an artist's albums", async () => {
    const info = (object_id: string) => ask("get_media_info", { server_udn: "s1", object_id });
    expect(await info("Dawn")).toMatchObject({ genres: ["Hip-Hop", "jazz rap", "My Sundays"] });
    expect(await info("t1")).toMatchObject({ genres: ["Hip-Hop", "jazz rap"] });
    expect(await info("t3")).toMatchObject({ genres: [] });
    expect(await info("Ivy Lane")).toMatchObject({
      genres_across_albums: ["Hip-Hop", "jazz rap", "My Sundays"],
    });
  });
});
