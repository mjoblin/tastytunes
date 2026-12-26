import { describe, expect, it } from "vitest";
import type { MediaIndexPools, MediaNode } from "./model";
import { TRACK_ORDERS, trackComparator, type TrackOrder } from "./trackOrder";

const track = (
  title: string,
  artist: string | null,
  album: string | null,
  trackNumber: number | null,
  year: string | null,
): MediaNode => ({ title, artist, album, trackNumber, year }) as MediaNode;

const tracks = [
  track("Second", "The Cure", "Wish", 2, "1992"),
  track("First", "The Cure", "Wish", 1, "1992"),
  track("Apart", "Blur", "Modern Life", 3, "1993"),
  track("Loose", null, null, null, null),
  track("Älone", "Can", "Ege", 1, "1972"),
];
const pool = (tracks: MediaNode[], albums: MediaNode[] = [], udn = "nas"): MediaIndexPools => ({
  udn,
  serverName: udn,
  albums,
  artists: [],
  tracks,
});
const inOrder = (order: TrackOrder, ...pools: MediaIndexPools[]): string[] =>
  pools
    .flatMap((p) => p.tracks)
    .sort(trackComparator(order, pools))
    .map((t) => t.title);
const names = (order: TrackOrder): string[] => inOrder(order, pool(tracks));

describe("a library's tracks in order", () => {
  it("by title, an accent beside its letter", () => {
    expect(names("title")).toEqual(["Älone", "Apart", "First", "Loose", "Second"]);
  });
  it("by artist, a leading The passed over, each album in its running order, the unnamed last", () => {
    expect(names("artist")).toEqual(["Apart", "Älone", "First", "Second", "Loose"]);
  });
  it("by album, each in its running order, those on none last", () => {
    expect(names("album")).toEqual(["Älone", "Apart", "First", "Second", "Loose"]);
  });
  it("by year, the newest first, the undated last", () => {
    expect(names("year")).toEqual(["Apart", "First", "Second", "Älone", "Loose"]);
  });
  it("one for each order there is", () => {
    for (const o of TRACK_ORDERS) expect(names(o)).toHaveLength(tracks.length);
  });
});

describe("the albums among a library's tracks", () => {
  const BY_ALBUM = ["album", "artist", "year"] as const;
  const album = (title: string, artist: string, over: Partial<MediaNode> = {}): MediaNode =>
    ({ id: `${artist} ${title}`, isContainer: true, title, artist, ...over }) as MediaNode;
  const on = (
    a: MediaNode,
    title: string,
    n: number,
    over: Partial<MediaNode> = {},
  ): MediaNode => ({ ...track(title, a.artist, a.title, n, "1979"), parentId: a.id, ...over });

  it("go disc by disc, whether a server numbers a disc's tracks from 1 or from 101", () => {
    const wall = album("The Wall", "Pink Floyd");
    for (const packed of [0, 100]) {
      const t = (disc: number, n: number): MediaNode =>
        on(wall, `disc ${disc} track ${n}`, disc * packed + n, { discNumber: disc });
      const listed = pool([t(2, 2), t(1, 2), t(2, 1), t(1, 1)], [wall]);
      for (const order of BY_ALBUM)
        expect(inOrder(order, listed)).toEqual([
          "disc 1 track 1",
          "disc 1 track 2",
          "disc 2 track 1",
          "disc 2 track 2",
        ]);
    }
  });

  it("stay as their server lists them where it numbers each disc from 1 and names no disc", () => {
    const set = album("The Wall", "Pink Floyd");
    const listed = [1, 2, 3, 1, 2, 3].map((n, i) => on(set, `track ${i + 1}`, n));
    expect(inOrder("album", pool(listed, [set]))).toEqual(listed.map((t) => t.title));
  });

  it("stand apart under one title, by their artist and then their library", () => {
    // both libraries list every track in one place, as a server that is searched can
    const all = { parentId: "all tracks" };
    const queen = album("Greatest Hits", "Queen");
    const abba = album("Greatest Hits", "ABBA");
    const of = (a: MediaNode, where: string): MediaNode[] =>
      [2, 1].map((n) => on(a, `${a.artist} ${n} (${where})`, n, all));
    const nas = pool([...of(queen, "nas"), ...of(abba, "nas")], [queen, abba]);
    const drive = pool(of(queen, "drive"), [queen], "drive");
    expect(inOrder("album", nas, drive)).toEqual([
      "ABBA 1 (nas)",
      "ABBA 2 (nas)",
      "Queen 1 (nas)",
      "Queen 2 (nas)",
      "Queen 1 (drive)",
      "Queen 2 (drive)",
    ]);
  });

  it("stand apart as two copies in two folders of one library, with the same picture", () => {
    const copies = ["cd", "vinyl"].map((id) => album("Wish", "The Cure", { id, artUrl: "a.jpg" }));
    const listed = [1, 2].flatMap((n) =>
      copies.map((c) => on(c, `${c.id} ${n}`, n, { artUrl: "a.jpg" })),
    );
    for (const order of BY_ALBUM)
      expect(inOrder(order, pool(listed, copies))).toEqual(["cd 1", "cd 2", "vinyl 1", "vinyl 2"]);
  });

  it("keep a compilation in one piece, whoever performs on it", () => {
    const comp = album("Nature's Best", "Various Artists");
    const other = album("Nature's Best", "Aardvark");
    const listed = [
      ...["Zed", "Blur", "Che Fu"].map((who, i) =>
        on(comp, `comp ${i + 1}`, i + 1, { artist: who, albumArtist: "Various Artists" }),
      ),
      ...[1, 2].map((n) => on(other, `other ${n}`, n)),
    ];
    const want = ["other 1", "other 2", "comp 1", "comp 2", "comp 3"];
    expect(inOrder("album", pool(listed, [comp, other]))).toEqual(want);
    expect(inOrder("year", pool(listed, [comp, other]))).toEqual(want);
    // one whose server names each performer as the album artist, which its album claims none of
    const each = listed.slice(0, 3).map((t) => ({ ...t, albumArtist: t.artist ?? undefined }));
    for (const albums of [[comp], []])
      expect(inOrder("album", pool(each, albums))).toEqual(["comp 1", "comp 2", "comp 3"]);
    // and one whose server names no album artist, a guest's track among them
    const bare = listed.slice(0, 3).map((t) => ({ ...t, albumArtist: undefined }));
    expect(inOrder("album", pool(bare, [comp]))).toEqual(["comp 1", "comp 2", "comp 3"]);
    const ram = album("Discovery", "Daft Punk");
    const guest = { artist: "Daft Punk; Romanthony", albumArtist: "Daft Punk" };
    const mixed = [on(ram, "two", 2, guest), on(ram, "three", 3), on(ram, "one", 1)];
    expect(inOrder("album", pool(mixed, [ram]))).toEqual(["one", "two", "three"]);
  });

  it("stand apart by their artists where the library lists no albums", () => {
    const of = (who: string): MediaNode[] =>
      [2, 1].map((n) => on(album("Greatest Hits", who), `${who} ${n}`, n, { parentId: "all" }));
    const [queen, abba] = [of("Queen"), of("ABBA")];
    expect(inOrder("album", pool([queen[0], abba[0], queen[1], abba[1]]))).toEqual([
      "ABBA 1",
      "ABBA 2",
      "Queen 1",
      "Queen 2",
    ]);
  });
});
