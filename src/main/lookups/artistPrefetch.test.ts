import { describe, expect, it, vi } from "vitest";
import type { MediaIndexPools, MediaNode } from "@shared/model";
import { fetchAhead, prefetchOrder, UNANSWERED_MAX } from "./artistPrefetch";

const play = (artist: unknown, kind = "play"): { kind: string; artist?: unknown } => ({
  kind,
  artist,
});

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: over.title ?? "x",
  parentId: "music",
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: null,
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:nas",
  ...over,
});
const album = (title: string, artist: string): MediaNode =>
  node({ title, artist, isContainer: true, upnpClass: "object.container.album.musicAlbum" });
const track = (title: string, artist: string, extra: string[] = []): MediaNode =>
  node({ title, artist, ...(extra.length ? { artists: [artist, ...extra] } : {}) });
const pools = (
  albums: MediaNode[],
  tracks: MediaNode[],
  artists: MediaNode[] = [],
): MediaIndexPools[] => [{ udn: "uuid:nas", serverName: "NAS", albums, tracks, artists }];

describe("the artists fetched ahead", () => {
  it("are the most-played first, by library plays, each as spelled most", () => {
    const events = [
      ...Array.from({ length: 3 }, () => play("The Cure")),
      ...Array.from({ length: 5 }, () => play("Low")),
      play("the cure"),
      play("The Cure"),
      // a radio session and a play with no artist count for nobody
      play("Radio Artist", "radio-session"),
      play(null),
      play("  "),
    ];
    expect(prefetchOrder(events, [])).toEqual(["The Cure", "Low"]);
  });

  it("then every other artist in the libraries, the ones with the most there first, each once", () => {
    const p = pools(
      [album("A1", "Big Band"), album("A2", "Big Band"), album("S1", "Small Act")],
      [track("t1", "Big Band"), track("t2", "Small Act", ["Guest Singer"]), track("t3", "Low")],
      [
        node({
          title: "Only Listed",
          isContainer: true,
          upnpClass: "object.container.person.musicArtist",
        }),
      ],
    );
    expect(prefetchOrder([play("LOW")], p)).toEqual([
      "LOW",
      "Big Band",
      "Small Act",
      "Guest Singer",
      "Only Listed",
    ]);
  });
});

describe("the artists asked about ahead", () => {
  const names = Array.from({ length: 30 }, (_, i) => `Artist ${i}`);
  const deps = (fetch: (name: string) => Promise<unknown>) => ({
    on: () => true,
    room: () => true,
    known: (name: string) => name === "Artist 1",
    fetch: vi.fn(fetch),
    gap: () => Promise.resolve(),
  });

  it("asks each it doesn't know, a none as good an answer as a photo", async () => {
    const d = deps((name) => Promise.resolve(name === "Artist 2" ? null : { name }));
    expect(await fetchAhead(names, d)).toEqual({ ended: null, unanswered: 0 });
    expect(d.fetch).toHaveBeenCalledTimes(names.length - 1);
  });

  it("ends once enough in a row go unanswered, rather than fail through the rest", async () => {
    const d = deps(() => Promise.reject(new Error("no network")));
    expect(await fetchAhead(names, d)).toEqual({
      ended: "unanswered",
      unanswered: UNANSWERED_MAX,
    });
    expect(d.fetch).toHaveBeenCalledTimes(UNANSWERED_MAX);
  });

  it("goes on past one that goes unanswered, and says there was one", async () => {
    const d = deps((name) => Promise.resolve(name === "Artist 7" ? undefined : null));
    expect(await fetchAhead(names, d)).toEqual({ ended: null, unanswered: 1 });
  });

  it("stops when the lookups are turned off, or there is no room for more", async () => {
    const d = deps(() => Promise.resolve(null));
    let left = 3;
    expect(await fetchAhead(names, { ...d, on: () => left-- > 0 })).toEqual({
      ended: "off",
      unanswered: 0,
    });
    expect(await fetchAhead(names, { ...d, room: () => false })).toEqual({
      ended: "full",
      unanswered: 0,
    });
  });
});
