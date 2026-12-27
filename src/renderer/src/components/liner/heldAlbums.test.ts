import { describe, expect, it, vi } from "vitest";
import type { MediaNode } from "@shared/model";
import { albumsUnder, asDiscography } from "./heldAlbums";

vi.mock("@/hooks/useIndexPools", () => ({ useAlbumPools: () => null }));

const album = (id: string, title: string, over: Partial<MediaNode> = {}): MediaNode =>
  ({
    id,
    title,
    artist: "Isola",
    year: null,
    artUrl: null,
    serverUdn: "nas",
    ...over,
  }) as MediaNode;

describe("the library's albums that stand in the discography while the rest are asked for", () => {
  it("are the artist's by their album artist, from every library, oldest first", () => {
    const shelves = [
      {
        albums: [
          album("2", "Night Ferry", { year: "2004-05-01" }),
          album("9", "Elsewhere", { artist: "Tern Vale" }),
        ],
      },
      {
        albums: [
          album("1", "Early Hours", { year: "1999", artist: "ISOLA" }),
          album("3", "Undated"),
        ],
      },
    ];
    expect(albumsUnder("Isola", shelves).map((a) => a.title)).toEqual([
      "Early Hours",
      "Night Ferry",
      "Undated",
    ]);
    expect(albumsUnder("Isola", null)).toEqual([]);
  });

  it("are one of each title, each known by its copy, in the library", () => {
    const held = asDiscography([
      album("1", "Night Ferry", { year: "2004", artUrl: "http://nas/1.jpg" }),
      album("2", "Night Ferry (Deluxe Edition)", { year: "2014" }),
      album("3", "Adrift", { serverUdn: undefined }),
      album("4", "Low Tide"),
    ]);
    expect(held.map((a) => [a.id, a.title, a.year, a.cover])).toEqual([
      ["nas|1", "Night Ferry", 2004, "http://nas/1.jpg"],
      ["nas|4", "Low Tide", null, null],
    ]);
    expect(held.every((a) => a.copy?.serverUdn === "nas")).toBe(true);
  });
});
