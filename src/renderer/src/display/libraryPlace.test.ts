import { describe, expect, it, vi } from "vitest";
import type { MediaNode } from "@shared/model";

vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { artistAt, openLibraryAt, placeOf, sameNode } = await import("./libraryPlace");
const { useStore } = await import("@/store");

const node = (id: string, over = {}): MediaNode => ({ id, serverUdn: "u", ...over }) as MediaNode;
const album = node("al", { title: "Slow", albumArtist: "Isola", artist: "Isola" });
const tracks = [node("t1"), node("t2")];
const copy = { album, tracks, at: 1 };

describe("where Liner Notes' tab is in the Library", () => {
  it("is the track, the album or the artist the tab is about", () => {
    const s = { artist: "Isola & Friends" };
    expect(placeOf("track", s, copy)).toEqual({ tab: "tracks", node: tracks[1] });
    expect(placeOf("album", s, copy)).toEqual({ tab: "albums", node: album });
    expect(placeOf("artist", s, copy)).toMatchObject({ tab: "artists" });
  });

  it("is the artist where the library has no copy, and nowhere with no one named", () => {
    expect(placeOf("track", { artist: "Isola" }, null)).toEqual({
      tab: "artists",
      keys: ["isola"],
    });
    expect(placeOf("album", { artist: null }, null)).toBeNull();
    expect(placeOf("artist", null, null)).toBeNull();
  });

  it("finds a guest's track under the album's artist when the guest has no card", () => {
    const place = placeOf("artist", { artist: "Isola feat. Nobody" }, copy);
    const keys = place?.tab === "artists" ? place.keys : [];
    expect(artistAt([{ key: "aldous" }, { key: "isola" }], keys)).toBe(1);
    expect(artistAt([{ key: "aldous" }], keys)).toBe(-1);
  });

  it("tells an album from another library's of the same id", () => {
    expect(sameNode(album, node("al"))).toBe(true);
    expect(sameNode(album, node("al", { serverUdn: "v" }))).toBe(false);
  });

  it("opens the Library over Liner Notes, a step Back returns from", () => {
    useStore.setState({ screen: "liner-notes", navBackStack: [] });
    openLibraryAt(null);
    expect(useStore.getState().screen).toBe("library");
    expect(useStore.getState().navBackStack.map((e) => e.screen)).toEqual(["liner-notes"]);
  });
});
