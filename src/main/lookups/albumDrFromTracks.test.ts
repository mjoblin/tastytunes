import { describe, expect, it } from "vitest";
import {
  albumDr14,
  audioAnalysisKey,
  type AlbumDr,
  type MediaIndexPools,
  type MediaNode,
} from "@shared/model";
import { albumDrsFromTracks, legacyDrMoves, misreadAlbumDrs } from "./albumDrFromTracks";

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: over.id ?? over.title ?? "x",
  parentId: null,
  title: "x",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
  artUrl: null,
  artist: null,
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  ...over,
});
const album = (title: string, by: string, id = `al-${title}`): MediaNode =>
  node({ id, title, artist: by });
const track = (title: string, on: string, by: string, secs = 200): MediaNode =>
  node({
    id: `t-${on}-${title}`,
    title,
    album: on,
    artist: by,
    durationSecs: secs,
    isContainer: false,
    upnpClass: "object.item.audioItem.musicTrack",
  });
const pools = (albums: MediaNode[], tracks: MediaNode[]): MediaIndexPools[] => [
  { udn: "u", serverName: "s", albums, artists: [], tracks },
];
const sources = (
  drs: Record<string, number>,
  recorded: Record<string, AlbumDr> = {},
  hists: Record<string, number[] | null> = {},
) => ({
  recorded: new Map(Object.entries(recorded)),
  dr: (k: string) => drs[k],
  hist: (k: string) => hists[k],
});

describe("albumDrsFromTracks: an album's DR once its every track is measured", () => {
  const days = [
    track("Why Do Men Sing", "My Days of 58", "Bill Callahan", 418),
    track("Empathy", "My Days of 58", "Bill Callahan", 319),
    track("And Dream Land", "My Days of 58", "Bill Callahan", 265),
  ];
  const p = pools([album("My Days of 58", "Bill Callahan")], days);
  const k = days.map((t) => audioAnalysisKey(t));

  it("records the sweep's own number when every track is measured, a DR0 track included", () => {
    const out = albumDrsFromTracks(p, sources({ [k[0]]: 9, [k[1]]: 13, [k[2]]: 0 }), undefined, 7);
    expect(out).toEqual([
      {
        key: "bill callahan|my days of 58|3||",
        entry: { dr: albumDr14([9, 13, 0]), tracks: 3, analyzedAt: 7, lufs: null, secs: 1002 },
      },
    ]);
  });
  it("records nothing for an album with a track whose DR was withheld", () => {
    const drs = { [k[0]]: 9, [k[1]]: 13, [k[2]]: 0 };
    expect(albumDrsFromTracks(p, sources(drs, {}, { [k[2]]: null }))).toEqual([]);
    // silence is measured as 0, with a histogram that has nothing in it
    const silent = albumDrsFromTracks(p, sources(drs, {}, { [k[2]]: [0, 0] }));
    expect(silent[0]?.entry.dr).toBe(albumDr14([9, 13, 0]));
  });
  it("finds a DR kept with a withheld track counted as 0, and no other", () => {
    const key = "bill callahan|my days of 58|3||";
    const drs = { [k[0]]: 9, [k[1]]: 13, [k[2]]: 0 };
    const kept = (tracks: number): Record<string, AlbumDr> => ({
      [key]: { dr: 7, tracks, analyzedAt: 1 },
    });
    const found = (hist: number[] | null, tracks = 3): string[] =>
      misreadAlbumDrs(p, sources(drs, kept(tracks), { [k[2]]: hist }));
    expect(found(null)).toEqual([key]);
    expect(found([0, 0])).toEqual([]);
    // an album recorded at another track count is recorded again anyway
    expect(found(null, 12)).toEqual([]);
    expect(misreadAlbumDrs(p, sources(drs, {}, { [k[2]]: null }))).toEqual([]);
  });
  it("records nothing while a track is unmeasured", () => {
    expect(albumDrsFromTracks(p, sources({ [k[0]]: 9, [k[1]]: 13 }))).toEqual([]);
  });
  it("leaves an album recorded at its track count, and records one recorded at another", () => {
    const drs = { [k[0]]: 9, [k[1]]: 13, [k[2]]: 8 };
    const at = (tracks: number): Record<string, AlbumDr> => ({
      "bill callahan|my days of 58|3||": { dr: 10, tracks, analyzedAt: 1 },
    });
    expect(albumDrsFromTracks(p, sources(drs, at(3)))).toEqual([]);
    expect(albumDrsFromTracks(p, sources(drs, at(12)))[0]?.entry.tracks).toBe(3);
  });
  it("finds the one album a track is on, each other album left alone", () => {
    const other = track("Riding for the Feeling", "Apocalypse", "Bill Callahan", 366);
    const two = pools(
      [album("My Days of 58", "Bill Callahan"), album("Apocalypse", "Bill Callahan")],
      [...days, other],
    );
    const drs = sources({ [k[0]]: 9, [k[1]]: 13, [k[2]]: 8, [audioAnalysisKey(other)]: 11 });
    const keysFor = (only?: string): string[] =>
      albumDrsFromTracks(two, drs, only).map((r) => r.key.split("|")[1]);
    expect(keysFor()).toEqual(["my days of 58", "apocalypse"]);
    expect(keysFor(k[1])).toEqual(["my days of 58"]);
    expect(keysFor(audioAnalysisKey(other))).toEqual(["apocalypse"]);
    expect(keysFor("no|such|track")).toEqual([]);
  });
  it("integrates the loudness when every track carries a histogram", () => {
    const h = Array.from({ length: 800 }, (_, i) => (i === 500 ? 10 : 0));
    const out = albumDrsFromTracks(
      p,
      sources({ [k[0]]: 9, [k[1]]: 13, [k[2]]: 8 }, {}, { [k[0]]: h, [k[1]]: h, [k[2]]: h }),
    );
    expect(out[0]?.entry.lufs).toBeTypeOf("number");
  });
  it("leaves copies alike in every fact (twin editions) to the sweep", () => {
    const twins = pools(
      [
        album("Frozen Charlotte", "Jack White", "f1"),
        album("Frozen Charlotte", "Jack White", "f2"),
      ],
      [track("She's In A Frenzy", "Frozen Charlotte", "Jack White")],
    );
    const tk = audioAnalysisKey(track("She's In A Frenzy", "Frozen Charlotte", "Jack White"));
    expect(albumDrsFromTracks(twins, sources({ [tk]: 7 }))).toEqual([]);
  });
  it("with a track's key, looks only at the album holding it", () => {
    const other = [track("Solo", "Other", "Someone")];
    const both = pools(
      [album("My Days of 58", "Bill Callahan"), album("Other", "Someone")],
      [...days, ...other],
    );
    const drs = { [k[0]]: 9, [k[1]]: 13, [k[2]]: 8, [audioAnalysisKey(other[0])]: 6 };
    expect(albumDrsFromTracks(both, sources(drs), k[1]).map((x) => x.key)).toEqual([
      "bill callahan|my days of 58|3||",
    ]);
    expect(albumDrsFromTracks(both, sources(drs)).length).toBe(2);
  });

  it("keeps two copies of one album apart: a CD rip and a vinyl rip, each in its own folder", () => {
    const fmt = (rate: number, bits: number) => ({ codec: "FLAC", rate, bits });
    const copy = (folder: string, rate: number, bits: number, secs: number[]) => ({
      album: node({
        id: `al-${folder}`,
        title: "Hunky Dory",
        artist: "David Bowie",
        titlePath: ["Music", folder, "Hunky Dory"],
      }),
      tracks: secs.map((t, i) =>
        node({
          id: `t-${folder}-${i}`,
          title: `Track ${i + 1}`,
          album: "Hunky Dory",
          artist: "David Bowie",
          durationSecs: t,
          isContainer: false,
          upnpClass: "object.item.audioItem.musicTrack",
          titlePath: ["Music", folder, "Hunky Dory"],
          format: fmt(rate, bits),
        }),
      ),
    });
    const cd = copy("CD", 44100, 16, [234, 197, 211]);
    const vinyl = copy("Vinyl", 96000, 24, [236, 199, 214]);
    const p2 = pools([cd.album, vinyl.album], [...cd.tracks, ...vinyl.tracks]);
    const drs: Record<string, number> = {};
    for (const t of cd.tracks) drs[audioAnalysisKey(t)] = 10;
    for (const t of vinyl.tracks) drs[audioAnalysisKey(t)] = 13;
    const out = albumDrsFromTracks(p2, sources(drs));
    expect(out.map((x) => [x.key, x.entry.dr])).toEqual([
      ["david bowie|hunky dory|3|44100|16", albumDr14([10, 10, 10])],
      ["david bowie|hunky dory|3|96000|24", albumDr14([13, 13, 13])],
    ]);
  });
});

describe("legacyDrMoves: the DR values kept per artist and title before copies, read once", () => {
  const copyOf = (key: string, tracks: number, secs: number) => ({ key, tracks, secs });
  const indexed = (copies: Array<{ title: string; copy: ReturnType<typeof copyOf> }>) =>
    pools(
      copies.map((c, i) => node({ id: `a${i}`, title: c.title, artist: "Blur", copy: c.copy })),
      [],
    );
  const old: AlbumDr = { dr: 8, tracks: 18, analyzedAt: 1 };

  it("moves a value to the one copy of its names and track count", () => {
    const p2 = indexed([
      { title: "Blur: The Best Of", copy: copyOf("blur|blur: the best of|18|44100|16", 18, 4500) },
    ]);
    expect(legacyDrMoves(p2, new Map([["blur|blur: the best of", old]]))).toEqual([
      {
        from: "blur|blur: the best of",
        to: "blur|blur: the best of|18|44100|16",
        entry: { ...old, secs: 4500 },
      },
    ]);
  });

  it("moves a value whose one copy two media servers both hold", () => {
    const key = "blur|parklife|18|44100|16";
    const album = (secs: number) =>
      node({ id: "a", title: "Parklife", artist: "Blur", copy: copyOf(key, 18, secs) });
    const p2 = [...pools([album(3200)], []), ...pools([album(3204)], [])];
    expect(legacyDrMoves(p2, new Map([["blur|parklife", old]]))).toEqual([
      { from: "blur|parklife", to: key, entry: { ...old, secs: 3200 } },
    ]);
    // the same key at another length is another copy, and the value could be either's
    const apart = [...pools([album(3200)], []), ...pools([album(4100)], [])];
    expect(legacyDrMoves(apart, new Map([["blur|parklife", old]]))[0].to).toBeNull();
  });

  it("drops one two copies could hold, keeps one no index has, and leaves copy keys alone", () => {
    const p2 = indexed([
      { title: "Parklife", copy: copyOf("blur|parklife|18|44100|16", 18, 3200) },
      { title: "Parklife", copy: copyOf("blur|parklife|18|96000|24", 18, 3210) },
    ]);
    const recorded = new Map<string, AlbumDr>([
      ["blur|parklife", old],
      ["blur|13", old],
      ["blur|parklife|18|44100|16", old],
    ]);
    expect(legacyDrMoves(p2, recorded)).toEqual([{ from: "blur|parklife", to: null, entry: old }]);
  });
});
