import { describe, expect, it } from "vitest";
import type { ZonePlayState } from "./smoip";
import {
  type Favorite,
  type FavoriteMedia,
  type ListeningPlayEvent,
  type MediaNode,
  albumCopyOf,
  albumOnCopy,
  copiesOf,
  copyMarkOf,
  keptForCopy,
  favoriteIsPlaying,
  favoriteKey,
  heartOf,
  heartPeersFrom,
  queuedFavorite,
  copyStat,
  emptyPlayStats,
  foldPlayEvent,
  nodeFacts,
  playFacts,
  sameCopyRow,
} from "./model";

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: over.id ?? "t",
  parentId: null,
  title: "Close Your Eyes",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "The Artist",
  album: "Songbooks+",
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:nas",
  ...over,
});

let at = 1_700_000_000_000;
const play = (over: Partial<ListeningPlayEvent>): ListeningPlayEvent => ({
  v: 1,
  at: (at += 600_000),
  tzOffsetMin: 0,
  kind: "play",
  title: "Close Your Eyes",
  artist: "The Artist",
  album: "Songbooks+",
  playedSeconds: 200,
  duration: null,
  codec: "FLAC",
  sampleRate: 44100,
  bitDepth: 16,
  lossless: true,
  source: null,
  sourceId: "MEDIA_PLAYER",
  ...over,
});

describe("copiesOf: which copies a play's facts could be", () => {
  const disc2 = node({ id: "d2", durationSecs: 241, trackNumber: 7, discNumber: 2 });
  const disc5 = node({ id: "d5", durationSecs: 263, trackNumber: 3, discNumber: 5 });

  it("tells two takes on one album apart by length, within the slack", () => {
    expect(copiesOf({ secs: 262 }, [disc2, disc5], nodeFacts)).toEqual([disc5]);
    expect(copiesOf({ secs: 240 }, [disc2, disc5], nodeFacts)).toEqual([disc2]);
  });

  it("keeps every copy when the facts say nothing", () => {
    expect(copiesOf({}, [disc2, disc5], nodeFacts)).toEqual([disc2, disc5]);
    expect(copiesOf({ secs: null }, [disc2, disc5], nodeFacts)).toEqual([disc2, disc5]);
  });

  it("sets aside a fact that would rule out every copy (a transcode, a re-rip)", () => {
    expect(copiesOf({ secs: 500 }, [disc2, disc5], nodeFacts)).toEqual([disc2, disc5]);
    const cd = node({ id: "cd", format: { codec: "FLAC", rate: 44100, bits: 16 } });
    const hires = node({ id: "hr", format: { codec: "FLAC", rate: 96000, bits: 24 } });
    // a server that converts everything to 48k: neither rate matches, neither copy is lost
    expect(copiesOf({ rate: 48000, bits: 24 }, [cd, hires], nodeFacts)).toEqual([hires]);
    expect(copiesOf({ rate: 48000 }, [cd, hires], nodeFacts)).toEqual([cd, hires]);
  });

  it("tells a server's copy from the streamer drive's by the picture's host", () => {
    const usb = node({
      id: "u",
      serverUdn: "uuid:evo",
      artUrl: "http://192.168.1.45:8080/a/1.jpg",
    });
    const nas = node({ id: "n", artUrl: "http://192.168.1.10:9790/minimserver/x.jpg" });
    expect(copiesOf({ host: "192.168.1.10" }, [usb, nas], nodeFacts)).toEqual([nas]);
    expect(copiesOf({ host: "192.168.1.45" }, [usb, nas], nodeFacts)).toEqual([usb]);
  });

  it("prefers the picture's own address over everything else", () => {
    const a = node({
      id: "a",
      artUrl: "http://nas:9790/Toto IV (JP)/folder.jpg",
      durationSecs: 330,
    });
    const b = node({
      id: "b",
      artUrl: "http://nas:9790/Toto IV (US)/folder.jpg",
      durationSecs: 330,
    });
    expect(
      copiesOf({ art: "http://nas:9790/Toto IV (US)/folder.jpg", secs: 330 }, [a, b], nodeFacts),
    ).toEqual([b]);
  });
});

describe("sameCopyRow: one track of one copy, seen twice", () => {
  it("is the listing's row and the index's entry, whatever their ids", () => {
    const listing = node({ id: "0$album$7", durationSecs: 241, trackNumber: 7 });
    const index = node({ id: "0$search$99", durationSecs: 241, trackNumber: 7 });
    expect(sameCopyRow(listing, index)).toBe(true);
  });
  it("is not another edition, alike in all but its picture", () => {
    const jp = node({
      durationSecs: 330,
      trackNumber: 1,
      artUrl: "http://nas/Toto IV (JP)/folder.jpg",
    });
    const us = node({
      durationSecs: 330,
      trackNumber: 1,
      artUrl: "http://nas/Toto IV (US)/folder.jpg",
    });
    expect(sameCopyRow(jp, us)).toBe(false);
    expect(sameCopyRow(jp, node({ ...jp, id: "other", artUrl: `${jp.artUrl}?size=160` }))).toBe(
      true,
    );
  });
  it("is not another take or another server's copy", () => {
    const a = node({ durationSecs: 241, trackNumber: 7 });
    expect(sameCopyRow(a, node({ durationSecs: 263, trackNumber: 3 }))).toBe(false);
    expect(sameCopyRow(a, node({ durationSecs: 241, trackNumber: 7, serverUdn: "uuid:evo" }))).toBe(
      false,
    );
  });
});

describe("copyStat: a row's own tally", () => {
  it("splits a past record between two takes by length", () => {
    const stats = emptyPlayStats();
    for (let i = 0; i < 3; i++) foldPlayEvent(stats, play({ duration: 241 }));
    foldPlayEvent(stats, play({ duration: 263 }));
    const disc2 = node({ id: "d2", durationSecs: 241, trackNumber: 7, discNumber: 2 });
    const disc5 = node({ id: "d5", durationSecs: 263, trackNumber: 3, discNumber: 5 });
    expect(copyStat(stats, disc2, [disc2, disc5])?.plays).toBe(3);
    expect(copyStat(stats, disc5, [disc2, disc5])?.plays).toBe(1);
    // alone (no other copy known), a row keeps the whole tally, as before
    expect(copyStat(stats, disc2, [])?.plays).toBe(4);
  });

  it("counts a play it cannot place on every copy", () => {
    const stats = emptyPlayStats();
    foldPlayEvent(stats, play({ duration: null }));
    const disc2 = node({ id: "d2", durationSecs: 241, trackNumber: 7 });
    const disc5 = node({ id: "d5", durationSecs: 263, trackNumber: 3 });
    expect(copyStat(stats, disc2, [disc5])?.plays).toBe(1);
    expect(copyStat(stats, disc5, [disc2])?.plays).toBe(1);
  });

  it("gives a new play to the copy whose picture it showed", () => {
    const stats = emptyPlayStats();
    foldPlayEvent(
      stats,
      play({ duration: 330, artUrl: "http://nas:9790/Toto IV (US)/folder.jpg", artHost: "nas" }),
    );
    const jp = node({
      id: "jp",
      artUrl: "http://nas:9790/Toto IV (JP)/folder.jpg",
      durationSecs: 330,
    });
    const us = node({
      id: "us",
      artUrl: "http://nas:9790/Toto IV (US)/folder.jpg?size=160",
      durationSecs: 330,
      trackNumber: 2,
    });
    expect(copyStat(stats, us, [jp])?.plays).toBe(1);
    expect(copyStat(stats, jp, [us])).toBeNull();
  });

  it("keeps one bucket per set of facts, and the plain tally beside them", () => {
    const stats = emptyPlayStats();
    foldPlayEvent(stats, play({ duration: 241 }));
    foldPlayEvent(stats, play({ duration: 241.4 }));
    foldPlayEvent(stats, play({ duration: 263 }));
    const key = Object.keys(stats.tracks)[0];
    expect(stats.tracks[key].plays).toBe(3);
    expect(stats.variants[key]).toHaveLength(2);
    expect(playFacts(play({ duration: 241, artHost: "nas" }))).toMatchObject({
      secs: 241,
      host: "nas",
    });
  });
});

const album = (over: Partial<MediaNode>): MediaNode =>
  node({
    title: "Toto IV",
    artist: "Toto",
    album: null,
    isContainer: true,
    upnpClass: "object.container.album.musicAlbum",
    ...over,
  });
const heart = (over: Partial<FavoriteMedia>): FavoriteMedia => ({
  kind: "album",
  addedAt: 1,
  title: "Toto IV",
  artist: "Toto",
  album: null,
  artUrl: null,
  serverUdn: null,
  serverName: null,
  objectId: null,
  titlePath: null,
  ...over,
});
const asItem = (n: MediaNode) => ({
  kind: n.isContainer ? ("album" as const) : ("track" as const),
  title: n.title,
  artist: n.artist,
  album: n.isContainer ? null : n.album,
  artUrl: n.artUrl,
  serverUdn: n.serverUdn ?? null,
  durationSecs: n.isContainer ? null : n.durationSecs,
});

describe("heartOf: the heart a copy carries", () => {
  const jp = album({ id: "jp", artUrl: "http://nas/Toto IV (JP)/folder.jpg" });
  const us = album({ id: "us", artUrl: "http://nas/Toto IV (US)/folder.jpg" });
  const usb = album({ id: "u", serverUdn: "uuid:evo", artUrl: "http://192.168.1.45:8080/a.jpg" });
  const library = [jp, us, usb];

  it("lights the copy a heart from before 0.13.0 was made on, and no other", () => {
    const old = heart({ serverUdn: "uuid:nas", objectId: "us", artUrl: us.artUrl });
    expect(heartOf(asItem(us), [old], library)).toBe(old);
    expect(heartOf(asItem(jp), [old], library)).toBeNull();
    expect(heartOf(asItem(usb), [old], library)).toBeNull();
  });

  it("keeps a heart per copy, each lighting its own", () => {
    const a = heart({
      serverUdn: "uuid:nas",
      objectId: "us",
      artUrl: us.artUrl,
      copy: "uuid:nas|us",
    });
    const b = heart({
      serverUdn: "uuid:evo",
      objectId: "u",
      artUrl: usb.artUrl,
      copy: "uuid:evo|u",
    });
    expect(favoriteKey(a)).not.toBe(favoriteKey(b));
    expect(heartOf(asItem(us), [a, b], library)).toBe(a);
    expect(heartOf(asItem(usb), [a, b], library)).toBe(b);
    expect(heartOf(asItem(jp), [a, b], library)).toBeNull();
  });

  it("finds a drive copy's heart after a standby moved its picture", () => {
    const b = heart({ serverUdn: "uuid:evo", artUrl: "http://192.168.1.45:8080/old-mount/a.jpg" });
    expect(heartOf(asItem(usb), [b], library)).toBe(b);
    expect(heartOf(asItem(us), [b], library)).toBeNull();
  });

  it("with no other copy known, lights unless the facts contradict", () => {
    const onNas = heart({ serverUdn: "uuid:nas", artUrl: us.artUrl });
    expect(heartOf(asItem(us), [onNas])).toBe(onNas);
    expect(heartOf(asItem(usb), [onNas])).toBeNull();
    expect(heartOf(asItem(usb), [heart({})])).not.toBeNull();
  });

  it("lights every copy for a heart whose copy has left the library", () => {
    const gone = heart({ serverUdn: "uuid:old-nas", artUrl: "http://old-nas/x.jpg" });
    expect(heartOf(asItem(us), [gone], library)).toBe(gone);
    expect(heartOf(asItem(jp), [gone], library)).toBe(gone);
  });

  it("tells the playing copy's heart by what the streamer says of it", () => {
    const usTrack = node({
      id: "ust",
      title: "Rosanna",
      album: "Toto IV",
      artist: "Toto",
      artUrl: us.artUrl,
      durationSecs: 331,
    });
    const jpTrack = node({
      id: "jpt",
      title: "Rosanna",
      album: "Toto IV",
      artist: "Toto",
      artUrl: jp.artUrl,
      durationSecs: 331,
    });
    const playing = {
      kind: "track" as const,
      title: "Rosanna",
      artist: "Toto",
      album: "Toto IV",
      artUrl: `${jp.artUrl}?size=500`,
      serverUdn: null,
      durationSecs: 331,
    };
    const onJp = heart({
      kind: "track",
      title: "Rosanna",
      album: "Toto IV",
      serverUdn: "uuid:nas",
      objectId: "jpt",
      artUrl: jp.artUrl,
      durationSecs: 331,
    });
    expect(heartOf(playing, [onJp], [usTrack, jpTrack])).toBe(onJp);
    expect(heartOf({ ...playing, artUrl: us.artUrl }, [onJp], [usTrack, jpTrack])).toBeNull();
  });

  it("is one heart whichever of its names says who made the song", () => {
    const onComp = (id: string, title: string, artist: string, durationSecs: number): MediaNode =>
      node({ id, title, artist, albumArtist: "Various Artists", album: "Kiwi Mix", durationSecs });
    const rough = onComp("r", "Intro", "Rough", 200);
    const citizen = onComp("c", "Intro", "Citizen", 240);
    const duet = node({
      id: "d",
      title: "Crush",
      artist: "Duo; Guest",
      artists: ["Duo", "Guest"],
      albumArtist: "Duo",
      album: "Memories",
      durationSecs: 337,
    });
    const copies = heartPeersFrom([{ albums: [], tracks: [rough, citizen, duet] }]);
    const lit = (n: { title: string; artist: string | null }, of: FavoriteMedia): boolean =>
      heartOf(
        n as Parameters<typeof heartOf>[0],
        [of],
        copies(n as Parameters<typeof copies>[0]),
      ) != null;
    const saved = (n: MediaNode): FavoriteMedia =>
      heart({ ...asItem(n), kind: "track", serverUdn: "uuid:nas", copy: `uuid:nas|${n.id}` });
    // the streamer's own words for each: the album's artist, no server, its picture's address
    const queued = (n: MediaNode) => ({ ...asItem(n), artist: n.albumArtist!, serverUdn: null });

    // hearted in the library, met in the queue; its namesake beside it on the album isn't it
    expect(lit(queued(citizen), saved(citizen))).toBe(true);
    expect(lit(queued(rough), saved(citizen))).toBe(false);
    expect(lit(queued(duet), saved(duet))).toBe(true);
    // hearted in the queue, met in the library
    const fromQueue = heart({ ...queued(citizen), kind: "track", copy: "t5" });
    expect(lit(asItem(citizen), fromQueue)).toBe(true);
    expect(lit(asItem(rough), fromQueue)).toBe(false);
    // no library read: only its own name
    expect(heartOf(queued(citizen), [saved(citizen)])).toBeNull();
  });

  it("marks a new heart by its server and item, else by when it was made", () => {
    expect(copyMarkOf({ serverUdn: "uuid:nas", objectId: "us" }, 5)).toBe("uuid:nas|us");
    expect(copyMarkOf({ serverUdn: null, objectId: null }, 5)).toBe("t5");
  });
});

describe("albumCopyOf and keptForCopy: an album's facts kept per copy", () => {
  const track = (secs: number | null, rate = 44100, bits = 16): MediaNode =>
    ({
      id: `t${secs}`,
      title: "x",
      durationSecs: secs,
      format: { codec: "FLAC", rate, bits },
    }) as unknown as MediaNode;
  const album = { title: "Blur: The Best Of", artist: "Blur" };

  it("names a copy by its names, track count and format, its length beside", () => {
    expect(albumCopyOf(album, [track(121.4), track(200.3)])).toEqual({
      key: "blur|blur: the best of|2|44100|16",
      tracks: 2,
      secs: 322,
    });
    expect(albumCopyOf(album, [track(null)]).secs).toBeNull();
  });

  it("reads a copy's value when the lengths agree, never another length's", () => {
    const copy = albumCopyOf(album, [track(121), track(200)]);
    const node = { id: "a", serverUdn: "u", ...album, copy } as unknown as MediaNode;
    const kept = { [copy.key]: { dr: 8, secs: 322 } };
    expect(keptForCopy(kept, node, [])).toEqual({ dr: 8, secs: 322 });
    // the same key and a remaster's length
    expect(keptForCopy({ [copy.key]: { dr: 8, secs: 400 } }, node, [])).toBeNull();
  });

  it("finds a browsed row's copy in its index, and an unindexed album's one value by its names", () => {
    const copy = albumCopyOf(album, [track(121), track(200)]);
    const indexed = { id: "a", serverUdn: "u", ...album, copy } as unknown as MediaNode;
    const browsed = { id: "a", serverUdn: "u", ...album } as unknown as MediaNode;
    const kept = { [copy.key]: { dr: 8, secs: null } };
    expect(keptForCopy(kept, browsed, [{ udn: "u", albums: [indexed] }])).toEqual({
      dr: 8,
      secs: null,
    });
    const alone = { id: "z", ...album } as unknown as MediaNode;
    expect(keptForCopy(kept, alone, [])).toEqual({ dr: 8, secs: null });
    // two copies under the names: no telling which
    expect(
      keptForCopy(
        { ...kept, "blur|blur: the best of|2|96000|24": { dr: 11, secs: null } },
        alone,
        [],
      ),
    ).toBeNull();
  });
});

describe("albumOnCopy: a page's album on its copy in the index", () => {
  const album = (over: Partial<MediaNode>): MediaNode =>
    node({
      upnpClass: "object.container.album.musicAlbum",
      isContainer: true,
      album: null,
      ...over,
    });
  const track = (n: number, over: Partial<MediaNode> = {}): MediaNode =>
    node({ id: `t${n}`, title: `Song ${n}`, album: "Songbooks", trackNumber: n, ...over });
  const pool = {
    udn: "uuid:nas",
    serverName: "NAS",
    artists: [],
    albums: [
      album({ id: "alb-1", title: "Songbooks" }),
      album({ id: "alb-2", title: "Other Days" }),
    ],
    tracks: [track(1), track(2), track(1, { id: "o1", album: "Other Days" })],
  };

  it("finds the index's album by its server and id, its tracks in order and no place on them", () => {
    const on = albumOnCopy(album({ id: "alb-1", title: "Songbooks" }), [pool]);
    expect(on?.album.id).toBe("alb-1");
    expect(on?.tracks.map((t) => t.id)).toEqual(["t1", "t2"]);
    expect(on?.at).toBe(-1);
  });

  it("finds a folder browsed under another id by its title and artist, or its title alone", () => {
    expect(albumOnCopy(album({ id: "folder-9", title: "Songbooks" }), [pool])?.album.id).toBe(
      "alb-1",
    );
    expect(
      albumOnCopy(album({ id: "folder-9", title: "Songbooks", artist: null }), [pool])?.album.id,
    ).toBe("alb-1");
    expect(
      albumOnCopy(album({ id: "folder-9", title: "Songbooks", artist: "Someone" }), [pool]),
    ).toBe(null);
  });

  it("is nothing on another server, or when two albums could be it", () => {
    expect(albumOnCopy(album({ id: "alb-1", serverUdn: "uuid:other" }), [pool])).toBe(null);
    const twice = { ...pool, albums: [...pool.albums, album({ id: "alb-3", title: "Songbooks" })] };
    expect(albumOnCopy(album({ id: "folder-9", title: "Songbooks" }), [twice])).toBe(null);
  });
});

describe("whether a favorite is what plays", () => {
  const station: Favorite = {
    kind: "station",
    addedAt: 1,
    name: "KCRW Eclectic 24",
    url: "https://kcrw.example/e24",
    favicon: null,
    radioBrowserUuid: null,
  };
  const album: Favorite = {
    kind: "album",
    addedAt: 2,
    title: "Disintegration",
    artist: "The Cure",
    album: null,
    artUrl: null,
    serverUdn: null,
    serverName: null,
    objectId: null,
    titlePath: null,
  };
  const track: Favorite = {
    ...album,
    kind: "track",
    title: "Pictures of You",
    album: "Disintegration",
  };
  const playing = (md: Record<string, unknown>, state = "play"): ZonePlayState =>
    ({ state, metadata: md }) as unknown as ZonePlayState;

  it("lights a station by the playing station's name, while it plays", () => {
    const radio = { class: "stream.radio", station: "kcrw eclectic 24", source: "IR" };
    expect(favoriteIsPlaying(station, playing(radio), false)).toBe(true);
    expect(favoriteIsPlaying(station, playing(radio, "stop"), false)).toBe(false);
  });

  it("lights an album or a track by the playing track's names, only while the queue plays", () => {
    const md = { title: "Pictures of You", album: "Disintegration", artist: "The Cure" };
    expect(favoriteIsPlaying(album, playing(md), true)).toBe(true);
    expect(favoriteIsPlaying(track, playing(md), true)).toBe(true);
    expect(favoriteIsPlaying(album, playing(md), false)).toBe(false);
    expect(favoriteIsPlaying(album, playing({ ...md, artist: "Someone Else" }), true)).toBe(false);
  });

  it("lights and finds a compilation's song whichever of its names is said", () => {
    const mix = node({
      title: "Godzone",
      artist: "Citizen",
      albumArtist: "Various Artists",
      album: "Kiwi Mix",
    });
    const copies = heartPeersFrom([{ albums: [], tracks: [mix] }]);
    const song: Favorite = { ...track, title: "Godzone", artist: "Citizen", album: "Kiwi Mix" };
    const whole: Favorite = { ...album, title: "Kiwi Mix", artist: "Various Artists" };
    const said = (artist: string) => ({ title: "Godzone", artist, album: "Kiwi Mix" });
    for (const artist of ["Various Artists", "Citizen"])
      for (const f of [song, whole])
        expect(favoriteIsPlaying(f, playing(said(artist)), true, copies)).toBe(true);
    expect(favoriteIsPlaying(song, playing(said("Rough")), true, copies)).toBe(false);
    const queue = [{ id: 7, metadata: said("Various Artists") }];
    expect(queuedFavorite(song, queue, null, copies)?.id).toBe(7);
    expect(queuedFavorite(song, queue, null)).toBeNull();
  });
});
