import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaRef } from "./mediaRef";

vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { useStore } = await import("@/store");
const { albumMenuItems, artistMenuItems, trackMenuItems } = await import("./mediaMenus");

// Open in Liner Notes on every menu of a piece of music, from what the menu's row knows of it: an
// album by its library copy, an artist by name, a track by its names, playing or not.
const ref = (over: Partial<MediaRef>): MediaRef => ({
  kind: "track",
  title: "Low Water",
  artist: "Saltmarsh",
  album: "Tidewater",
  artUrl: null,
  durationSecs: 200,
  url: null,
  serverUdn: null,
  serverName: null,
  objectId: null,
  rate: null,
  bits: null,
  ...over,
});
const notes = (items: ReturnType<typeof trackMenuItems>) =>
  items.filter((i) => i.label === "Open in Liner Notes");

describe("Open in Liner Notes, on a menu", () => {
  beforeEach(() => useStore.setState({ screen: "queue", linerHold: null, linerTab: "track" }));

  it("holds the screen on a track, on its Track tab, with no library copy needed", () => {
    const track = ref({});
    const [item, more] = notes(trackMenuItems(track));
    expect(more).toBeUndefined();
    item.run();
    const s = useStore.getState();
    expect([s.screen, s.linerTab, s.linerHold]).toEqual(["liner-notes", "track", { track }]);
  });

  it("isn't offered for a track with no artist to ask about", () => {
    expect(notes(trackMenuItems(ref({ artist: null })))).toEqual([]);
    expect(notes(trackMenuItems(ref({ artist: "  " })))).toEqual([]);
  });

  it("is the surface's own where it has one: the playing track's follows the music", () => {
    const linerNotes = vi.fn();
    const items = notes(trackMenuItems(ref({}), { linerNotes }));
    expect(items).toHaveLength(1);
    items[0].run();
    expect(linerNotes).toHaveBeenCalledOnce();
  });

  it("holds an artist by name, and an album by its library copy alone", () => {
    expect(notes(artistMenuItems(ref({ kind: "artist", title: "Saltmarsh" })))).toHaveLength(1);
    const album = ref({ kind: "album", title: "Tidewater" });
    expect(notes(albumMenuItems(album))).toEqual([]);
    expect(notes(albumMenuItems({ ...album, serverUdn: "u", objectId: "9" }))).toHaveLength(1);
  });
});
