import { describe, expect, it } from "vitest";
import { type Playlist, playlistsInOrder } from "@shared/model";

const list = (id: string, name: string, at: number, secs: number, played?: number): Playlist =>
  ({
    id,
    name,
    createdAt: 10 - at,
    updatedAt: at,
    ...(played ? { lastPlayedAt: played } : {}),
    items: [{ durationSecs: secs }],
  }) as unknown as Playlist;

describe("the playlists' order", () => {
  const all = [list("a", "Moss", 1, 50), list("b", "Amber", 3, 20, 7), list("c", "Tide", 2, 90)];
  const ids = (...o: [Parameters<typeof playlistsInOrder>[1], boolean]): string =>
    playlistsInOrder(all, ...o)
      .map((p) => p.id)
      .join("");

  it("is the one chosen, either way round, and leaves the list given alone", () => {
    expect(ids("updated", false)).toBe("bca");
    expect(ids("created", false)).toBe("acb");
    expect(ids("name", false)).toBe("bac");
    expect(ids("name", true)).toBe("cab");
    expect(ids("length", false)).toBe("cab");
    expect(ids("played", false)[0]).toBe("b");
    expect(all.map((p) => p.id).join("")).toBe("abc");
  });

  it("is the usual one for an order this version doesn't have", () => {
    expect(ids("mood" as never, false)).toBe("bca");
  });
});
