import { describe, expect, it } from "vitest";
import { albumCopyOf, audioAnalysisKey, type MediaIndexPools, type MediaNode } from "@shared/model";
import { albumSound, soundsLike, type TrackSound } from "./soundsLike";

// The library's albums closest in measured sound: each album's sound the means of its measured
// tracks' figures (once most are measured), the closest near in all five at once.
const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "Artist",
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: 200,
  serverUdn: "uuid:nas",
  ...over,
});
const album = (id: string, title: string, artist: string): MediaNode =>
  node({
    id,
    title,
    artist,
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    durationSecs: null,
  });
const track = (alb: MediaNode, n: number): MediaNode =>
  node({
    id: `${alb.id}-${n}`,
    parentId: alb.id,
    title: `${alb.title} ${n}`,
    album: alb.title,
    artist: alb.artist,
    trackNumber: n,
  });

describe("sounds like, in your library", () => {
  const warm = album("a", "Warm Record", "One");
  const warmToo = album("b", "Also Warm", "Two");
  const bright = album("c", "Bright Record", "Three");
  const albums = [warm, warmToo, bright];
  const tracks = albums.flatMap((a) => [track(a, 1), track(a, 2)]);
  const pools: MediaIndexPools[] = [
    { udn: "uuid:nas", serverName: "NAS", artists: [], albums, tracks },
  ];
  const figures: Record<string, { dr: number; lufs: number; tone: number[]; width: number }> = {
    a: { dr: 11, lufs: -12, tone: [1, 0.9, 0.7, 0.5, 0.3, 0.2], width: 0.4 },
    b: { dr: 10, lufs: -11, tone: [1, 0.85, 0.7, 0.45, 0.3, 0.2], width: 0.42 },
    c: { dr: 6, lufs: -7, tone: [0.4, 0.5, 0.7, 0.9, 1, 0.9], width: 0.7 },
  };
  const byKey = new Map(tracks.map((t) => [audioAnalysisKey(t), figures[t.parentId as string]]));
  const soundOf: TrackSound = (k) => {
    const f = byKey.get(k);
    return f ? { dr: f.dr, lufs: f.lufs, lra: 6, tone: f.tone, width: f.width } : null;
  };

  it("is an album's tracks' means, once most of its tracks are measured", () => {
    expect(albumSound(tracks.slice(0, 2), soundOf)).toMatchObject({
      dr: 11,
      lufs: -12,
      width: 0.4,
    });
    expect(albumSound([track(album("z", "Unmeasured", "Z"), 1)], soundOf)).toBeNull();
  });

  it("names the warm album nearest the warm one, the bright one after", () => {
    const key = albumKeyOf(warm, tracks);
    const near = soundsLike(key, pools, soundOf);
    expect(near?.near.map((n) => n.copy.title)).toEqual(["Also Warm", "Bright Record"]);
  });

  it("leaves out the album's own other editions, never another artist's album of its title", () => {
    const deluxe = album("dx", "Warm Record (Deluxe Edition)", "One");
    const namesake = album("ns", "Warm Record", "Someone Else");
    const more = [deluxe, namesake];
    const all = [...tracks, ...more.flatMap((a) => [track(a, 1), track(a, 2)])];
    const morePools: MediaIndexPools[] = [
      {
        udn: "uuid:nas",
        serverName: "NAS",
        artists: [],
        albums: [...albums, ...more],
        tracks: all,
      },
    ];
    const like = new Map(all.map((t) => [audioAnalysisKey(t), figures.a]));
    for (const t of all)
      if (t.parentId === "b" || t.parentId === "c")
        like.set(audioAnalysisKey(t), figures[t.parentId]);
    const sound: TrackSound = (k) => {
      const f = like.get(k);
      return f ? { dr: f.dr, lufs: f.lufs, lra: 6, tone: f.tone, width: f.width } : null;
    };
    const near = soundsLike(albumKeyOf(warm, all), morePools, sound);
    const titles = near?.near.map((n) => `${n.copy.title} · ${n.copy.artist}`) ?? [];
    expect(titles).not.toContain("Warm Record (Deluxe Edition) · One");
    expect(titles).toContain("Warm Record · Someone Else");
  });

  it("names an album once however many copies of it there are, a twin's picture kept", () => {
    // another edition (a bonus track) on another server, so another copy, with a picture where the
    // first has none
    const withArt = {
      ...album("e", "Also Warm", "Two"),
      serverUdn: "uuid:pi",
      artUrl: "http://pi/e.jpg",
    };
    const its = [1, 2, 3].map((n) => ({ ...track(withArt, n), serverUdn: "uuid:pi" }));
    const all = [...tracks, ...its];
    const twinPools: MediaIndexPools[] = [
      ...pools,
      { udn: "uuid:pi", serverName: "Pi", artists: [], albums: [withArt], tracks: its },
    ];
    const of = (id: string): string => (id === "a" || id === "c" ? id : "b");
    const twinFigures = new Map(
      all.map((t) => [audioAnalysisKey(t), figures[of(t.parentId as string)]]),
    );
    const twinSound: TrackSound = (k) => {
      const f = twinFigures.get(k);
      return f ? { dr: f.dr, lufs: f.lufs, lra: 6, tone: f.tone, width: f.width } : null;
    };
    const near = soundsLike(albumKeyOf(warm, all), twinPools, twinSound);
    expect(near?.near.map((n) => n.copy.title)).toEqual(["Also Warm", "Bright Record"]);
    expect(near?.near[0].copy.artUrl).toBe("http://pi/e.jpg");
  });

  // MUSIC FIRST, THEN SOUND: with genres given, only albums sharing one, the close ones first
  const genres: Record<string, string[] | null> = {
    a: ["pop rock", "rock"],
    b: ["heavy metal", "hard rock"],
    c: ["pop rock", "rock", "new wave"],
  };
  const idOf = (copy: { key: string }): string =>
    albums.find((x) => albumKeyOf(x, tracks) === copy.key)?.id ?? "";
  const genresOf = (copy: { key: string }): string[] | null => genres[idOf(copy)] ?? null;

  it("with genres given, names only albums sharing one, however close their sound", () => {
    const near = soundsLike(albumKeyOf(warm, tracks), pools, soundOf, genresOf);
    // the warm one is nearest in sound, but heavy metal shares nothing with pop rock
    expect(near?.near.map((n) => n.copy.title)).toEqual(["Bright Record"]);
  });

  it("puts the albums sharing half or more of their genres before the rest, each in order of sound", () => {
    const share: Record<string, string[] | null> = {
      ...genres,
      b: ["rock", "heavy metal", "hard rock", "metal"],
    };
    const near = soundsLike(
      albumKeyOf(warm, tracks),
      pools,
      soundOf,
      (copy) => share[idOf(copy)] ?? null,
    );
    // Bright shares two of three (close), Also Warm one of five: Bright first despite its sound
    expect(near?.near.map((n) => n.copy.title)).toEqual(["Bright Record", "Also Warm"]);
  });

  it("names none for an album whose genres aren't known yet, or that has none", () => {
    expect(
      soundsLike(albumKeyOf(warm, tracks), pools, soundOf, (copy) =>
        idOf(copy) === "a" ? null : ["rock"],
      ),
    ).toBeNull();
    expect(
      soundsLike(albumKeyOf(warm, tracks), pools, soundOf, (copy) =>
        idOf(copy) === "a" ? [] : ["rock"],
      ),
    ).toBeNull();
  });
});

const albumKeyOf = (alb: MediaNode, all: readonly MediaNode[]): string =>
  albumCopyOf(
    alb,
    all.filter((t) => t.parentId === alb.id),
  ).key;
