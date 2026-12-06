import { describe, expect, it } from "vitest";
import { copiesOfTrack, playingIsAlbum, readoutDisc } from "./copies";
import type { MediaIndexPools, MediaNode } from "./media";

// A two-disc album a media server merged into one ("X"), its tracks numbered 101 on, while the
// streamer names what plays from the file's tags: "X [Disc 2]"
const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "Nick Cave & the Bad Seeds",
  album: "Abattoir Blues - The Lyre Of Orpheus",
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:asset",
  ...over,
});
const tracks = [
  node({
    id: "a1",
    title: "Get Ready for Love",
    trackNumber: 101,
    discNumber: 1,
    durationSecs: 324,
  }),
  node({ id: "a2", title: "Cannibal's Hymn", trackNumber: 102, discNumber: 1, durationSecs: 293 }),
  node({
    id: "b1",
    title: "The Lyre of Orpheus",
    trackNumber: 201,
    discNumber: 2,
    durationSecs: 336,
  }),
  node({ id: "b2", title: "Breathless", trackNumber: 202, discNumber: 2, durationSecs: 197 }),
];
const album = node({
  id: "al",
  title: "Abattoir Blues - The Lyre Of Orpheus",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
});
const pools: MediaIndexPools[] = [
  { udn: "uuid:asset", serverName: "Asset", albums: [album], artists: [], tracks },
];
const playing = (title: string, album: string, duration: number) => ({
  artist: "Nick Cave & the Bad Seeds",
  title,
  album,
  duration,
});

describe("a playing album named with its disc", () => {
  it("finds the merged album and the track on that disc", () => {
    const found = copiesOfTrack(
      playing("Breathless", "Abattoir Blues - The Lyre Of Orpheus [Disc 2]", 197),
      pools,
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ album: { id: "al" }, at: 3 });
    // as before, the plain name finds it too
    expect(
      copiesOfTrack(playing("Breathless", "Abattoir Blues - The Lyre Of Orpheus", 197), pools)[0]
        ?.at,
    ).toBe(3);
  });

  it("finds nothing for a track the named disc doesn't hold", () => {
    expect(
      copiesOfTrack(
        playing("Breathless", "Abattoir Blues - The Lyre Of Orpheus [Disc 1]", 197),
        pools,
      ),
    ).toEqual([]);
  });

  it("reads a disc marker alone: a Vol. or a Part is an album of its own", () => {
    expect(readoutDisc("X [Disc 2]")).toEqual({ base: "X", disc: 2 });
    expect(readoutDisc("X (CD 1)")).toEqual({ base: "X", disc: 1 });
    expect(readoutDisc("X - Disc Two")).toEqual({ base: "X", disc: 2 });
    expect(readoutDisc("X Vol. 2")).toBeNull();
    expect(readoutDisc("X, Part 2")).toBeNull();
    expect(readoutDisc("X")).toBeNull();
    expect(playingIsAlbum("X [Disc 2]", "X")).toBe(true);
    expect(playingIsAlbum("x", "X")).toBe(true);
    expect(playingIsAlbum("X Vol. 2", "X")).toBe(false);
    expect(playingIsAlbum("X (Deluxe)", "X")).toBe(false);
    expect(playingIsAlbum(null, "X")).toBe(false);
  });
});
