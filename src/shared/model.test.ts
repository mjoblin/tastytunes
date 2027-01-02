/**
 * The shared model's rules: the ones that were each learned the hard way and
 * now have ONE home here, read by main, the renderer and MCP alike.
 *
 * Grouped by the question each answers: who is on a track, what order an
 * album plays in, what format it is, whether a play was a listen, where to
 * pick up again, and how a title meets the library. The names in the
 * fixtures are placeholders chosen to show a shape.
 */
import { describe, expect, it, vi } from "vitest";
import {
  UNHURRIED_BYTES_PER_SECOND,
  unhurried,
  albumFormat,
  albumTracksOf,
  albumVolume,
  sharedYear,
  compareTrackOrder,
  discCountIn,
  discGroups,
  emptyPlayStats,
  eventEnd,
  fmtBytes,
  foldPlayEvent,
  formatLabel,
  groupSessions,
  inLibraryIndex,
  indexAlbumFor,
  integrateLoudnessHistograms,
  isCompilation,
  isHiRes,
  isListen,
  LISTEN_DEFINITION,
  listenThresholdSecs,
  LOUD_HIST_BINS,
  LOUD_HIST_MIN,
  LOUD_HIST_STEP,
  nameSortKey,
  albumStart,
  orderTracks,
  queuedFavorite,
  performerLine,
  PLAY_STATS_RECENT,
  playAlbum,
  playAlbumKey,
  savedArtKey,
  playKey,
  resumeRun,
  resumeTarget,
  sameArt,
  SESSION_GAP_MS,
  titleIndexOf,
  trackArtists,
  trackInAlbumOf,
  trackPosition,
  type ListeningExternalEvent,
  type ListeningPlayEvent,
  type ListeningRadioTrackEvent,
  type MediaFormat,
  type MediaNode,
  type ResumeRun,
  KEY_CONFIDENCE_FLOOR,
  TEMPO_CONFIDENCE_FLOOR,
  currentFeatures,
  FEATURES_SINCE,
  FEATURES_VERSION,
  keyFromStored,
  keyMatches,
  keyName,
  keyOfChroma,
  KEY_VERSION,
  parseKeyName,
  beatGaps,
  evenBpm,
  tempoBpm,
  withoutAppended,
  favoriteKey,
  favoritesOutside,
  type FavoriteMedia,
} from "./model";

// ------------------------------------------------------------------ fixtures

const track = (id: string, title: string, f: Partial<MediaNode> = {}): MediaNode => ({
  id,
  parentId: null,
  title,
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: null,
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  ...f,
});

/** A track that only carries a position, for the ordering rules. */
const at = (trackNumber: number | null, discNumber?: number) => ({
  trackNumber,
  ...(discNumber != null ? { discNumber } : {}),
});

const T0 = Date.UTC(2026, 0, 10, 20, 0, 0);
const MIN = 60_000;

function play(
  atMs: number,
  title: string,
  album: string | null,
  playedSeconds: number,
  duration: number | null = 240,
): ListeningPlayEvent {
  return {
    v: 1,
    at: atMs,
    tzOffsetMin: 0,
    kind: "play",
    title,
    artist: "Band",
    album,
    playedSeconds,
    duration,
    codec: null,
    sampleRate: null,
    bitDepth: null,
    lossless: null,
    source: null,
    sourceId: null,
  };
}

// ---------------------------------------------------------- who is on a track

describe("trackArtists: the only way to ask who is on a track", () => {
  it("is the split performers when the server packed several", () => {
    expect(trackArtists({ artist: "Lead; Guest", artists: ["Lead", "Guest"] })).toEqual([
      "Lead",
      "Guest",
    ]);
  });

  it("is the single artist otherwise, and nobody when there is none", () => {
    expect(trackArtists({ artist: "Solo" })).toEqual(["Solo"]);
    expect(trackArtists({ artist: "Solo", artists: [] })).toEqual(["Solo"]);
    expect(trackArtists({ artist: null })).toEqual([]);
  });
});

describe("trackInAlbumOf: does a track belong to an album credited to someone", () => {
  it("the album artist decides when the server sends one", () => {
    // a featured track: performers "Lead; Guest", album artist Lead
    const featured = { artist: "Lead; Guest", artists: ["Lead", "Guest"], albumArtist: "Lead" };
    expect(trackInAlbumOf(featured, "lead ")).toBe(true);
    // the guest performs on it, but it is not in the guest's album
    expect(trackInAlbumOf(featured, "Guest")).toBe(false);
  });

  it("without an album artist, any performer matching counts", () => {
    const duet = { artist: "Lead; Guest", artists: ["Lead", "Guest"] };
    expect(trackInAlbumOf(duet, "Guest")).toBe(true);
    expect(trackInAlbumOf(duet, "Other")).toBe(false);
  });

  it("a track with no artist, or an album with no credit, is not held against the match", () => {
    expect(trackInAlbumOf({ artist: null }, "Anyone")).toBe(true);
    expect(trackInAlbumOf({ artist: "Someone" }, null)).toBe(true);
  });
});

describe("performerLine: a row's performers, one rule everywhere", () => {
  const featured = { artist: "Lead; Guest", artists: ["Lead", "Guest"], albumArtist: "Lead" };

  it("names the album artist, then the guests as feat.", () => {
    expect(performerLine(featured, "Lead")).toBe("Lead feat. Guest");
    const two = { artist: "Lead; G1; G2", artists: ["Lead", "G1", "G2"] };
    expect(performerLine(two, "lead")).toBe("Lead feat. G1, G2");
  });

  it("names performers without the album's artist as a credit reads, never the packed string", () => {
    expect(performerLine(featured, null)).toBe("Lead & Guest");
    expect(performerLine(featured, "Someone Else")).toBe("Lead & Guest");
    const three = { artist: "A; B; C", artists: ["A", "B", "C"] };
    expect(performerLine(three, "Various Artists")).toBe("A, B & C");
  });

  it("shows one performer as it stands", () => {
    expect(performerLine({ artist: "Solo" }, "Solo")).toBe("Solo");
    expect(performerLine({ artist: "Solo" }, null)).toBe("Solo");
    expect(performerLine({ artist: null }, "Solo")).toBeNull();
  });
});

describe("isCompilation", () => {
  it("is named so by its album artist, in the spellings taggers use", () => {
    for (const name of [
      "Various Artists",
      "various",
      "VA",
      "V.A.",
      "V/A",
      "Verschiedene Interpreten",
      "Varios Artistas",
      "Vários Artistas",
      "Artistes Divers",
      "Artisti Vari",
      "オムニバス",
    ])
      expect(isCompilation({ artist: name }), name).toBe(true);
    for (const name of ["Vaya Con Dios", "Various Cruelties", "Diverse", "Vast"])
      expect(isCompilation({ artist: name }), name).toBe(false);
  });

  it("is credited to an album artist none of its performers is", () => {
    const soundtrack = [{ artist: "Singer A" }, { artist: "Singer B" }];
    expect(isCompilation({ artist: "Film Label" }, soundtrack)).toBe(true);
  });

  it("is NOT an album whose guests join its own artist", () => {
    const tracks = [
      { artist: "Lead" },
      { artist: "Lead; Guest", artists: ["Lead", "Guest"], albumArtist: "Lead" },
    ];
    expect(isCompilation({ artist: "Lead" }, tracks)).toBe(false);
  });

  it("needs two tracks and two different performers before it can say from the tracks", () => {
    expect(isCompilation({ artist: "Label" }, [{ artist: "Singer" }])).toBe(false);
    // one performer under another name (an alias) is not a compilation
    expect(isCompilation({ artist: "Alias" }, [{ artist: "Real" }, { artist: "Real" }])).toBe(
      false,
    );
    expect(isCompilation({ artist: "Label" })).toBe(false);
  });

  it("knows its album artist however its accents were saved", () => {
    const tracks = [
      { artist: "Bjo\u0308rk" },
      { artist: "Bjo\u0308rk; Guest", artists: ["Bjo\u0308rk"] },
    ];
    expect(isCompilation({ artist: "Bj\u00f6rk" }, tracks)).toBe(false);
  });
});

// --------------------------------------------------------------- album order

describe("trackPosition: the number a row shows", () => {
  it("decodes Asset's disc×100+track packing when the disc agrees with it", () => {
    expect(trackPosition(at(212, 2))).toBe(12);
    expect(trackPosition(at(113, 1))).toBe(13);
  });

  it("leaves a number whose hundreds are not the disc as it is", () => {
    expect(trackPosition(at(105, 2))).toBe(105);
    expect(trackPosition(at(12, 2))).toBe(12);
    expect(trackPosition(at(112))).toBe(112);
    expect(trackPosition(at(null, 1))).toBeNull();
    expect(trackPosition({ ...at(101, 1), plainNumber: true })).toBe(101);
  });
});

describe("compareTrackOrder", () => {
  it("sorts by disc, then position; a track with no disc is on disc 1", () => {
    const tracks = [at(1, 2), at(3), at(201, 2), at(2, 1), at(1)];
    // at(1, 2) and at(201, 2) are both disc 2 track 1: the sort is stable
    expect([...tracks].sort(compareTrackOrder)).toEqual([
      at(1),
      at(2, 1),
      at(3),
      at(1, 2),
      at(201, 2),
    ]);
  });

  it("puts unnumbered tracks after the numbered ones, keeping their order", () => {
    const tracks = [
      { ...at(null), id: "x" },
      { ...at(2), id: "b" },
      { ...at(null), id: "y" },
      { ...at(1), id: "a" },
    ];
    expect([...tracks].sort(compareTrackOrder).map((t) => t.id)).toEqual(["a", "b", "x", "y"]);
  });
});

describe("orderTracks: sort only when (disc, position) is unique", () => {
  it("sorts when every key is unique, decoding packed positions", () => {
    const listing = [at(202, 2), at(102, 1), at(201, 2), at(101, 1)];
    expect(orderTracks(listing)).toEqual([at(101, 1), at(102, 1), at(201, 2), at(202, 2)]);
  });

  it("keeps a listing that reads as discs: per-disc numbers with no disc (minidlna)", () => {
    // sorting 1, 2, 3, 1, 2, 3 by number alone would interleave the discs
    const listing = [1, 2, 3, 1, 2, 3].map((n, i) => ({ ...at(n), id: i }));
    expect(orderTracks(listing)).toEqual(listing);
  });

  it("sorts by position when a repeated listing does not read as discs (a search by title)", () => {
    // interleaved but ordered: the best a title-ordered listing allows
    const listing = [2, 1, 1, 2].map((n, i) => ({ ...at(n), id: i }));
    expect(orderTracks(listing).map((t) => t.id)).toEqual([1, 2, 0, 3]);
  });

  it("keeps a box set's listing: each disc starts again from the lowest number", () => {
    const listing = [1, 2, 11, 1, 2, 11].map((n, i) => ({ ...at(n), id: i }));
    expect(orderTracks(listing)).toEqual(listing);
  });

  it("sorts a title order whose drops land anywhere, however few", () => {
    // two 17-track albums under one title, every track on disc 1, listed by title: 16 drops in
    // 34 tracks, under half, read as discs and kept the alphabetical order
    const byTitle = [
      1, 2, 5, 1, 8, 9, 7, 4, 14, 15, 12, 14, 10, 4, 5, 12, 6, 7, 3, 11, 17, 13, 3, 8, 15, 10, 13,
      11, 16, 2, 17, 16, 9, 6,
    ];
    const listing = byTitle.map((n, i) => ({ ...at(n, 1), id: i }));
    const ordered = orderTracks(listing).map((t) => t.trackNumber);
    expect(ordered).toEqual(Array.from({ length: 34 }, (_, i) => Math.floor(i / 2) + 1));
  });

  it("never reorders the caller's array", () => {
    const listing = [at(2), at(1)];
    orderTracks(listing);
    expect(listing).toEqual([at(2), at(1)]);
  });
});

describe("discCountIn: the count after a track's place", () => {
  it("counts the track's own disc", () => {
    const album = [at(1, 1), at(2, 1), at(1, 2), at(2, 2), at(3, 2)];
    expect(discCountIn(at(3, 2), album)).toBe(3);
  });

  it("counts a whole album without discs whose numbers do not repeat", () => {
    expect(discCountIn(at(2), [at(1), at(2), at(3)])).toBe(3);
  });

  it("says no count when there are no discs and the numbers repeat (MinimServer's box sets)", () => {
    // a user's box set: track 11 of the box is on several discs the server never named
    const box = [1, 2, 11, 1, 2, 11].map((n, i) => ({ ...at(n), id: i }));
    expect(discCountIn(at(11), box)).toBeNull();
  });
});

describe("discGroups: the quiet Disc N dividers", () => {
  it("is one undivided group when the album is one disc", () => {
    const tracks = [at(1, 1), at(2, 1)];
    expect(discGroups(tracks)).toEqual([{ disc: null, tracks }]);
  });

  it("reads no disc as disc 1, so a partly tagged album is still one disc", () => {
    const tracks = [at(1, 1), at(2), at(3, 1)];
    expect(discGroups(tracks)).toEqual([{ disc: null, tracks }]);
  });

  it("groups consecutive runs of one disc when the list spans discs", () => {
    const tracks = [at(1), at(2, 1), at(1, 2), at(2, 2)];
    expect(discGroups(tracks)).toEqual([
      { disc: 1, tracks: [at(1), at(2, 1)] },
      { disc: 2, tracks: [at(1, 2), at(2, 2)] },
    ]);
  });
});

describe("sharedYear: a set's year", () => {
  it("is the year every volume shares, and none when they differ or one has none", () => {
    expect(sharedYear([{ year: "2017" }, { year: "2017" }])).toBe("2017");
    expect(sharedYear([{ year: "2017" }, { year: "2019" }])).toBeNull();
    expect(sharedYear([{ year: "2017" }, { year: null }])).toBeNull();
    expect(sharedYear([{ year: null }, { year: null }])).toBeNull();
  });
});

describe("albumVolume: a member of a multi-volume set", () => {
  it("reads a trailing disc, volume or part marker in digits, words or Roman numerals", () => {
    expect(albumVolume("Nature's Best 2 [Disc 1]")).toEqual({ base: "Nature's Best 2", volume: 1 });
    expect(albumVolume("Symphonies Vol. 3")).toEqual({ base: "Symphonies", volume: 3 });
    expect(albumVolume("Anthology, Part Two")).toEqual({ base: "Anthology", volume: 2 });
    expect(albumVolume("Greatest Hits Volume IV")).toEqual({ base: "Greatest Hits", volume: 4 });
    expect(albumVolume("Live (CD 2)")).toEqual({ base: "Live", volume: 2 });
  });

  it("needs the keyword and a real number, and a base before it", () => {
    for (const title of ["Rocky IV", "Formula One", "Part Time", "Disc 1", "Plain Album"])
      expect(albumVolume(title), title).toBeNull();
  });
});

describe("indexAlbumFor: an arrived album as the index knows it", () => {
  const album = (id: string, title: string, artist: string): MediaNode =>
    track(id, title, { isContainer: true, artist, albumArtist: artist });
  const pool = {
    albums: [
      album("a1", "Record", "Lead"),
      album("a2", "Greatest Hits", "Lead"),
      album("a3", "Greatest Hits", "Other Band"),
    ],
  };

  it("finds the album by its id, then by a title only one album has", () => {
    expect(indexAlbumFor({ id: "a3", title: "Greatest Hits" }, pool)?.artist).toBe("Other Band");
    expect(indexAlbumFor({ id: "stale", title: " record " }, pool)?.id).toBe("a1");
  });

  it("says nothing when two albums share the title or none has it", () => {
    expect(indexAlbumFor({ id: "stale", title: "Greatest Hits" }, pool)).toBeNull();
    expect(indexAlbumFor({ id: "stale", title: "Unknown" }, pool)).toBeNull();
  });
});

describe("sameArt: telling twin editions apart", () => {
  it("compares art without its size query, and unknown on either side matches", () => {
    expect(sameArt("http://s/art/1.jpg?size=300", "http://s/art/1.jpg?size=600")).toBe(true);
    expect(sameArt("http://s/art/1.jpg", "http://s/art/2.jpg")).toBe(false);
    expect(sameArt(null, "http://s/art/2.jpg")).toBe(true);
  });
});

describe("albumTracksOf: an album's tracks from an index pool", () => {
  const lead = { artist: "Lead", albumArtist: "Lead" };

  it("takes the album's title and credit, featured tracks included, in album order", () => {
    const pool = {
      albums: [
        { title: "Record", artist: "Lead" },
        { title: "Record", artist: "Other Band" },
      ],
      tracks: [
        track("t2", "Two", { album: "Record", trackNumber: 2, ...lead }),
        track("t1", "One", {
          album: "record",
          trackNumber: 1,
          artist: "Lead; Guest",
          artists: ["Lead", "Guest"],
          albumArtist: "Lead",
        }),
        track("x", "Elsewhere", { album: "Record", trackNumber: 1, artist: "Other Band" }),
      ],
    };
    const album = { title: "Record", artist: "Lead", artUrl: null };
    expect(albumTracksOf(album, pool).map((t) => t.id)).toEqual(["t1", "t2"]);
    const theirs = { title: "Record", artist: "Other Band", artUrl: null };
    expect(albumTracksOf(theirs, pool).map((t) => t.id)).toEqual(["x"]);
  });

  it("gives an album alone under its title every track of it but another album artist's", () => {
    // a compilation from a server without an AlbumArtist role: each track credits its performer
    const pool = {
      albums: [{ title: "Mixtape", artist: "Various Artists" }],
      tracks: [
        track("m2", "B", { album: "Mixtape", trackNumber: 2, artist: "Someone Else" }),
        track("m1", "A", { album: "Mixtape", trackNumber: 1, artist: "Someone" }),
        track("o", "C", { album: "Mixtape", artist: "Band", albumArtist: "Band" }),
      ],
    };
    const album = { title: "Mixtape", artist: "Various Artists", artUrl: null };
    expect(albumTracksOf(album, pool).map((t) => t.id)).toEqual(["m1", "m2"]);
  });

  it("takes a walked album's tracks from its own folder, two copies with the same art each its own", () => {
    // a drive's two copies of one album in two folders (0.14.0): by title and art each claimed both
    const at = (folder: string): string[] => ["Drive", "Music", folder, "Frozen Charlotte"];
    const pool = {
      albums: [
        { title: "Frozen Charlotte", artist: "Jack White" },
        { title: "Frozen Charlotte", artist: "Jack White" },
      ],
      tracks: [
        track("a2", "Two", {
          album: "Frozen Charlotte",
          trackNumber: 2,
          artUrl: "art",
          titlePath: at("A"),
        }),
        track("a1", "One", {
          album: "Frozen Charlotte",
          trackNumber: 1,
          artUrl: "art",
          titlePath: at("A"),
        }),
        track("b1", "One", {
          album: "Frozen Charlotte",
          trackNumber: 1,
          artUrl: "art",
          titlePath: at("B"),
        }),
      ],
    };
    const copyA = {
      title: "Frozen Charlotte",
      artist: "Jack White",
      artUrl: "art",
      titlePath: at("A"),
    };
    const copyB = {
      title: "Frozen Charlotte",
      artist: "Jack White",
      artUrl: "art",
      titlePath: at("B"),
    };
    expect(albumTracksOf(copyA, pool).map((t) => t.id)).toEqual(["a1", "a2"]);
    expect(albumTracksOf(copyB, pool).map((t) => t.id)).toEqual(["b1"]);
  });

  it("falls back to the title rule where a walked album's folder holds none of its tracks", () => {
    const pool = {
      albums: [{ title: "Loose", artist: "Lead" }],
      tracks: [
        track("l1", "One", {
          album: "Loose",
          trackNumber: 1,
          ...lead,
          titlePath: ["Drive", "Other"],
        }),
      ],
    };
    const album = { title: "Loose", artist: "Lead", artUrl: null, titlePath: ["Drive", "Loose"] };
    expect(albumTracksOf(album, pool).map((t) => t.id)).toEqual(["l1"]);
  });

  it("splits twin editions (same title, same artist) by the art each track carries", () => {
    const pool = {
      albums: [
        { title: "Record", artist: "Lead" },
        { title: "Record", artist: "Lead" },
      ],
      tracks: [
        track("cd1", "One", { album: "Record", artUrl: "http://s/art/cd.jpg", ...lead }),
        track("hr1", "One", { album: "Record", artUrl: "http://s/art/hires.jpg", ...lead }),
      ],
    };
    const hires = { title: "Record", artist: "Lead", artUrl: "http://s/art/hires.jpg?size=600" };
    expect(albumTracksOf(hires, pool).map((t) => t.id)).toEqual(["hr1"]);
  });
});

// -------------------------------------------------------------------- format

describe("isHiRes: one definition", () => {
  it("is above CD-class: more than 16 bits or more than 48 kHz", () => {
    expect(isHiRes({ bits: 16, rate: 44_100 })).toBe(false);
    // 48 kHz counts as CD-class, not hi-res
    expect(isHiRes({ bits: 16, rate: 48_000 })).toBe(false);
    expect(isHiRes({ bits: 24, rate: 44_100 })).toBe(true);
    expect(isHiRes({ bits: 16, rate: 88_200 })).toBe(true);
    expect(isHiRes({})).toBe(false);
  });

  it("or MQA, whatever its bit depth and rate", () => {
    expect(isHiRes({ bits: 16, rate: 44_100, mqa: "studio" })).toBe(true);
    expect(isHiRes({ bits: 16, rate: 44_100, mqa: "none" })).toBe(false);
  });
});

describe("formatLabel", () => {
  it("says bits/kHz for lossless and kbps for lossy, degrading to what is known", () => {
    const cases: [MediaFormat, string][] = [
      [{ codec: "FLAC", bits: 16, rate: 44_100 }, "FLAC · 16/44.1"],
      [{ codec: "ALAC", bits: 24, rate: 96_000 }, "ALAC · 24/96"],
      [{ codec: "FLAC", rate: 48_000 }, "FLAC · 48 kHz"],
      [{ codec: "FLAC", bits: 24 }, "FLAC · 24-bit"],
      [{ codec: "WAV" }, "WAV"],
      [{ codec: "MP3", kbps: 320 }, "MP3 · 320 kbps"],
      // a lossy stream has a bitrate, not a word length
      [{ codec: "AAC", bits: 16, rate: 44_100, kbps: 256 }, "AAC · 256 kbps"],
      [{ codec: "MP3" }, "MP3"],
    ];
    for (const [f, label] of cases) expect(formatLabel(f)).toBe(label);
    expect(formatLabel(undefined)).toBeNull();
  });
});

describe("albumFormat: the headline and the notes a header and its rows share", () => {
  const cd: MediaFormat = { codec: "FLAC", bits: 16, rate: 44_100 };
  const hires: MediaFormat = { codec: "FLAC", bits: 24, rate: 96_000 };
  const mp3: MediaFormat = { codec: "MP3", kbps: 320 };

  it("headlines the format every track shares, with no notes", () => {
    expect(albumFormat([{ format: cd }, { format: cd }])).toEqual({
      label: "FLAC · 16/44.1",
      notes: [null, null],
    });
  });

  it("headlines the predominant format and notes every exception", () => {
    const tracks = [{ format: cd }, { format: hires }, { format: cd }, { format: mp3 }];
    expect(albumFormat(tracks)).toEqual({
      label: "FLAC · 16/44.1",
      notes: [null, "FLAC · 24/96", null, "MP3 · 320 kbps"],
    });
  });

  it("says mixed formats, and every track says its own, when nothing reaches half", () => {
    const tracks = [{ format: cd }, { format: hires }, { format: mp3 }];
    expect(albumFormat(tracks)).toEqual({
      label: "mixed formats",
      notes: ["FLAC · 16/44.1", "FLAC · 24/96", "MP3 · 320 kbps"],
    });
  });

  it("counts only the tracks it knows, and has no headline when it knows none", () => {
    expect(albumFormat([{ format: cd }, {}, {}])).toEqual({
      label: "FLAC · 16/44.1",
      notes: [null, null, null],
    });
    expect(albumFormat([{}, {}])).toEqual({ label: null, notes: [null, null] });
  });
});

describe("fmtBytes", () => {
  it("prints KB, MB, then GB with one decimal under ten", () => {
    expect(fmtBytes(512)).toBe("1 KB");
    expect(fmtBytes(300 * 1024)).toBe("300 KB");
    expect(fmtBytes(940 * 1024 ** 2)).toBe("940 MB");
    expect(fmtBytes(1.23 * 1024 ** 3)).toBe("1.2 GB");
    expect(fmtBytes(12.6 * 1024 ** 3)).toBe("13 GB");
  });
});

// --------------------------------------------------------------- a listen

describe("isListen: the one definition of a listen", () => {
  it("is half the track, or four minutes, whichever comes first", () => {
    expect(listenThresholdSecs(300)).toBe(150);
    expect(listenThresholdSecs(600)).toBe(240);
    expect(listenThresholdSecs(null)).toBe(240);
    expect(isListen(149, 300)).toBe(false);
    expect(isListen(150, 300)).toBe(true);
    expect(isListen(240, 3600)).toBe(true);
  });

  it("never counts a track shorter than the 30 second floor", () => {
    expect(isListen(29, 29)).toBe(false);
    expect(isListen(15, 30)).toBe(true);
  });

  it("the words say the same thing as the numbers", () => {
    expect(LISTEN_DEFINITION).toContain("half its track");
    expect(LISTEN_DEFINITION).toContain(`${listenThresholdSecs(null) / 60} minutes`);
  });
});

describe("playAlbumKey: the part of a play's key its picture shares with its album", () => {
  it("is the artist and album, whatever the title", () => {
    expect(playAlbumKey(playKey("Baby steps", "Quadeca", "Life 1"))).toBe("quadeca|life 1");
    expect(playAlbumKey(playKey("Dark magic", " QUADECA", "Life  1"))).toBe("quadeca|life 1");
  });
  it("keeps a title that holds the separator out of the album", () => {
    expect(playAlbumKey(playKey("A | B", "Band", "Record"))).toBe("band|record");
  });
  it("is a favorite album's own, as it is its tracks'", () => {
    const of = { artist: "Band", title: "Record", album: null };
    expect(playAlbum(savedArtKey({ kind: "album", ...of }))).toEqual({
      artist: "band",
      album: "record",
    });
    expect(savedArtKey({ kind: "track", ...of, title: "Song", album: "Record" })).toBe(
      playKey("Song", "Band", "Record"),
    );
  });
  it("names no album without an artist or an album", () => {
    expect(playAlbumKey(playKey("Song", "Band", null))).toBeNull();
    expect(playAlbumKey(playKey("Song", null, "Record"))).toBeNull();
    expect(playAlbumKey("")).toBeNull();
  });
});

describe("playKey: the record's content key", () => {
  it("is trimmed, lowercased and whitespace-collapsed, field by field", () => {
    expect(playKey("  Some   Song ", "BAND", null)).toBe("some song|band|");
    expect(playKey("Song", "Band", "Record")).toBe(playKey(" song", "band ", "RECORD"));
  });
});

describe("foldPlayEvent: folding the record into play stats", () => {
  it("tallies plays, listens, seconds and the latest start by content key", () => {
    const stats = emptyPlayStats();
    foldPlayEvent(stats, play(T0, "Song", "Record", 200));
    foldPlayEvent(stats, play(T0 + 10 * MIN, "SONG ", "record", 60));
    expect(stats.tracks[playKey("Song", "Band", "Record")]).toEqual({
      plays: 2,
      listens: 1,
      lastAt: T0 + 10 * MIN,
      seconds: 260,
    });
    expect(stats.since).toBe(T0);
  });

  it("counts library plays only: external and radio lines never count", () => {
    const stats = emptyPlayStats();
    const airplay: ListeningExternalEvent = {
      v: 1,
      at: T0,
      tzOffsetMin: 0,
      kind: "external",
      source: "AirPlay",
      sourceId: "AIRPLAY",
      title: "Song",
      artist: "Band",
      album: "Record",
      playedSeconds: 240,
      duration: 240,
    };
    const sighting: ListeningRadioTrackEvent = {
      v: 1,
      at: T0,
      tzOffsetMin: 0,
      kind: "radio-track",
      station: "A Station",
      title: "Song",
      artist: "Band",
    };
    foldPlayEvent(stats, airplay);
    foldPlayEvent(stats, sighting);
    expect(stats).toEqual(emptyPlayStats());
  });

  it("an album's run continues across plays within the session gap", () => {
    const stats = emptyPlayStats();
    foldPlayEvent(stats, play(T0, "One", "Record", 200)); // a listen
    foldPlayEvent(stats, play(T0 + 200_000, "Two", "Record", 60)); // not a listen
    const runs = stats.albumRuns[playKey(null, null, "Record")];
    expect(runs).toEqual([
      {
        startAt: T0,
        endAt: T0 + 260_000,
        plays: 2,
        listened: [playKey("One", "Band", "Record")],
        // which copy the run was (0.13.0): its first play's facts, less the length
        facts: { art: null, host: null, secs: null, rate: null, bits: null },
      },
    ]);
  });

  it("opens a new run after the gap, or when another album came between", () => {
    const stats = emptyPlayStats();
    const key = playKey(null, null, "Record");
    foldPlayEvent(stats, play(T0, "One", "Record", 100));
    // 100 s played, then more than the gap before the next start
    foldPlayEvent(stats, play(T0 + 100_000 + SESSION_GAP_MS + 1, "Two", "Record", 100));
    expect(stats.albumRuns[key]).toHaveLength(2);
    // another album, then back: a third run
    foldPlayEvent(stats, play(T0 + 2 * SESSION_GAP_MS, "Else", "Other", 100));
    foldPlayEvent(stats, play(T0 + 2 * SESSION_GAP_MS + 2 * MIN, "Three", "Record", 100));
    expect(stats.albumRuns[key]).toHaveLength(3);
  });

  it("keeps only the most recent plays", () => {
    const stats = emptyPlayStats();
    for (let i = 0; i < PLAY_STATS_RECENT + 5; i++)
      foldPlayEvent(stats, play(T0 + i * MIN, `Song ${i}`, null, 40));
    expect(stats.recent).toHaveLength(PLAY_STATS_RECENT);
    expect(stats.recent[0].title).toBe("Song 5");
  });
});

describe("resumeRun and resumeTarget: pick up where you left off", () => {
  const album = ["One", "Two", "Three", "Four"].map((t, i) =>
    track(`t${i + 1}`, t, { album: "Record", trackNumber: i + 1 }),
  );
  /** The run, which these cases need to exist. */
  const runOf = (recent: ListeningPlayEvent[], now: number): ResumeRun => {
    const run = resumeRun(recent, now);
    if (!run) throw new Error("expected a resume run");
    return run;
  };

  it("finds the latest run of one album, back to the last gap or album change", () => {
    const recent = [
      play(T0 - 2 * 60 * MIN, "Old", "Record", 240), // before the gap
      play(T0 - 10 * MIN, "Else", "Other", 240), // another album
      play(T0, "One", "Record", 240),
      play(T0 + 4 * MIN, "Two", "Record", 240),
    ];
    const run = runOf(recent, T0 + 60 * MIN);
    expect(run.plays.map((p) => p.title)).toEqual(["One", "Two"]);
    expect(run).toMatchObject({ album: "Record", artist: "Band", lastListened: true });
  });

  it("offers nothing when the last play was a week ago, or had no album", () => {
    const last = play(T0, "One", "Record", 240);
    expect(resumeRun([last], T0 + 4 * MIN + 7 * 86_400_000 + 1)).toBeNull();
    expect(resumeRun([play(T0, "Single", null, 240)], T0 + MIN)).toBeNull();
    expect(resumeRun([], T0)).toBeNull();
  });

  it("resumes after the last listened track", () => {
    const run = runOf([play(T0, "two", "Record", 240)], T0 + 5 * MIN);
    expect(resumeTarget(run, album)?.id).toBe("t3");
  });

  it("resumes the interrupted track itself when its play never became a listen", () => {
    const run = runOf([play(T0, "Two", "Record", 30)], T0 + MIN);
    expect(resumeTarget(run, album)?.id).toBe("t2");
  });

  it("tells several tracks of one name apart by what was played before", () => {
    const names = ["Sonata", "Allegro", "Largo", "Allegro", "Finale"];
    const record = names.map((t, i) => track(`t${i + 1}`, t, { album: "Record" }));
    const heard = (...titles: string[]) =>
      resumeTarget(
        runOf(
          titles.map((t, i) => play(T0 + i * 4 * MIN, t, "Record", 240)),
          T0 + 30 * MIN,
        ),
        record,
      )?.id;
    expect(heard("Allegro", "Largo", "Allegro")).toBe("t5");
    expect(heard("Sonata", "Allegro")).toBe("t3");
    expect(heard("Allegro")).toBe("t3");
  });

  it("offers nothing when the run reached the end, or the track is not on the album", () => {
    const ended = runOf([play(T0, "Four", "Record", 240)], T0 + 5 * MIN);
    expect(resumeTarget(ended, album)).toBeNull();
    const stray = runOf([play(T0, "Bonus", "Record", 240)], T0 + 5 * MIN);
    expect(resumeTarget(stray, album)).toBeNull();
    // a one-track album has nowhere to resume to
    const single = runOf([play(T0, "One", "Record", 30)], T0 + MIN);
    expect(resumeTarget(single, album.slice(0, 1))).toBeNull();
  });
});

describe("groupSessions: the Timeline's unit", () => {
  it("joins lines at most the gap apart, from one line's end to the next's start, in time order", () => {
    const a = play(T0, "One", "Record", 240);
    const b = play(T0 + 4 * MIN + SESSION_GAP_MS, "Two", "Record", 240); // exactly the gap
    const c = play(T0 + 8 * MIN + 2 * SESSION_GAP_MS + 1, "Three", "Record", 240); // past it
    const sessions = groupSessions([c, a, b]);
    expect(sessions.map((s) => s.events)).toEqual([[a, b], [c]]);
    expect(sessions[0]).toMatchObject({ startAt: a.at, endAt: eventEnd(b) });
  });

  it("a radio sighting has no played time: it ends where it starts", () => {
    const sighting: ListeningRadioTrackEvent = {
      v: 1,
      at: T0,
      tzOffsetMin: 0,
      kind: "radio-track",
      station: null,
      title: "Song",
      artist: null,
    };
    expect(eventEnd(sighting)).toBe(T0);
    expect(eventEnd(play(T0, "One", null, 90))).toBe(T0 + 90_000);
  });
});

// ------------------------------------------------- a title meets the library

describe("nameSortKey", () => {
  it("files a leading The under what follows, and only The", () => {
    expect(nameSortKey("The Cure")).toBe("Cure");
    expect(nameSortKey("the national")).toBe("national");
    expect(nameSortKey("A Tribe Called Quest")).toBe("A Tribe Called Quest");
    expect(nameSortKey("Theo")).toBe("Theo");
    expect(nameSortKey("The")).toBe("The");
  });
});

describe("inLibraryIndex: does the library hold this track", () => {
  const index = titleIndexOf([
    {
      tracks: [
        track("t1", "Song (Remastered)", {
          artist: "Lead; Guest",
          artists: ["Lead", "Guest"],
          albumArtist: "Lead",
        }),
        track("t2", "Other Song", { artist: "Solo" }),
      ],
    },
  ]);

  it("matches by editionless title when the line names no artist", () => {
    expect(inLibraryIndex(index, "Song - Live", null)?.id).toBe("t1");
    expect(inLibraryIndex(index, "Missing", null)).toBeNull();
  });

  it("matches any performer or the album artist against a streaming credit's names", () => {
    expect(inLibraryIndex(index, "Song", "Guest")?.id).toBe("t1");
    expect(inLibraryIndex(index, "Song", "Lead & Someone")?.id).toBe("t1");
    expect(inLibraryIndex(index, "Song", "Someone feat. Guest")?.id).toBe("t1");
    expect(inLibraryIndex(index, "Other Song", "SOLO")?.id).toBe("t2");
  });

  it("does not match the title under someone else's name", () => {
    expect(inLibraryIndex(index, "Song", "Someone Else")).toBeNull();
  });

  it("is the copy on the album the line names, then the one titled as the line is", () => {
    const by = { artist: "Solo" };
    const copies = titleIndexOf([
      {
        tracks: [
          track("live", "Song (Live)", { ...by, album: "On Stage" }),
          track("first", "Song", { ...by, album: "Record" }),
          track("best", "Song", { ...by, album: "The Best" }),
        ],
      },
    ]);
    expect(inLibraryIndex(copies, "Song", "Solo")?.id).toBe("first");
    expect(inLibraryIndex(copies, "Song", "Solo", "The Best")?.id).toBe("best");
    expect(inLibraryIndex(copies, "Song", "Solo", "On Stage")?.id).toBe("live");
    expect(inLibraryIndex(copies, "Song (Live)", "Solo", "Elsewhere")?.id).toBe("live");
    expect(inLibraryIndex(copies, "Song - 2011 Remaster", "Solo")?.id).toBe("live");
  });
});

// -------------------------------------------------------- album loudness

describe("integrateLoudnessHistograms: one loudness over several tracks' blocks", () => {
  /** A histogram with `count` blocks at `lufs` (the bin it falls in). */
  const blocksAt = (lufs: number, count: number): number[] => {
    const h = new Array<number>(LOUD_HIST_BINS).fill(0);
    h[Math.floor((lufs - LOUD_HIST_MIN) / LOUD_HIST_STEP)] = count;
    return h;
  };
  /** The loudness a bin stands for: its centre. */
  const centre = (lufs: number): number =>
    LOUD_HIST_MIN + (Math.floor((lufs - LOUD_HIST_MIN) / LOUD_HIST_STEP) + 0.5) * LOUD_HIST_STEP;

  it("is the bin's own loudness when every block sits in one bin", () => {
    expect(integrateLoudnessHistograms([blocksAt(-14, 50)])).toBeCloseTo(centre(-14), 9);
  });

  it("averages energy, not loudness, across tracks", () => {
    // equal time at two levels 10 LU apart: 10·log10((1 + 0.1) / 2) ≈ −2.60 LU
    // under the louder one, well inside the −10 LU relative gate
    const album = integrateLoudnessHistograms([blocksAt(-20, 100), blocksAt(-30, 100)]);
    expect(album).toBeCloseTo(centre(-20) + 10 * Math.log10(1.1 / 2), 9);
  });

  it("applies the relative gate over the combined distribution", () => {
    // blocks 20 LU under the rest fall below the gate and do not count
    const album = integrateLoudnessHistograms([blocksAt(-20, 100), blocksAt(-40, 100)]);
    expect(album).toBeCloseTo(centre(-20), 9);
  });

  it("is null with no blocks at all", () => {
    expect(integrateLoudnessHistograms([])).toBeNull();
    expect(integrateLoudnessHistograms([new Array<number>(LOUD_HIST_BINS).fill(0)])).toBeNull();
  });
});

describe("measured facts: tempo and key, said once (0.12.0)", () => {
  it("rounds a confident tempo and withholds a guess", () => {
    expect(tempoBpm({ bpm: 80.6, confidence: 0.6 })).toBe(81);
    expect(tempoBpm({ bpm: 120, confidence: TEMPO_CONFIDENCE_FLOOR })).toBe(120);
    expect(tempoBpm({ bpm: 120, confidence: 0.2 })).toBeNull();
    expect(tempoBpm({ bpm: 0, confidence: 0.9 })).toBeNull();
    expect(tempoBpm(null)).toBeNull();
  });

  it("reads a tempo from its beats, as they are or as they are stored", () => {
    // 116 bpm, its beats on whole hundredths: 51.7 apart, found as 52 (115.4)
    const times = Array.from({ length: 200 }, (_, i) => Math.round(30 + (i * 6000) / 116) / 100);
    const gaps = times.map((t, i) => Math.round((t - (times[i - 1] ?? 0)) * 100));
    const stored = btoa(String.fromCharCode(...gaps.flatMap((g) => [g & 255, g >> 8])));
    expect(evenBpm(115.38, beatGaps(times))).toBeCloseTo(116, 1);
    expect(evenBpm(115.38, beatGaps(stored))).toBeCloseTo(116, 1);
    expect(tempoBpm({ bpm: 115.38, confidence: 0.6, times: stored })).toBe(116);
    // a missed beat now and then is left out of it
    expect(evenBpm(115.38, beatGaps(times.filter((_, i) => i % 9 !== 4)))).toBeCloseTo(116, 1);
    // too few beats, or beats mostly elsewhere, leave the tempo as it was found
    expect(evenBpm(115.38, beatGaps(times.slice(0, 6)))).toBe(115.38);
    expect(evenBpm(60, beatGaps(times))).toBe(60);
  });

  it("names a confident key with its sharps and flats, and withholds a guess", () => {
    expect(keyName({ tonic: 9, mode: "minor", confidence: 0.5 })).toBe("A minor");
    expect(keyName({ tonic: 1, mode: "minor", confidence: 0.5 })).toBe("C♯ minor");
    expect(keyName({ tonic: 3, mode: "major", confidence: KEY_CONFIDENCE_FLOOR })).toBe("E♭ major");
    expect(keyName({ tonic: 9, mode: "minor", confidence: 0.1 })).toBeNull();
    expect(keyName({ tonic: 12, mode: "major", confidence: 0.9 })).toBeNull();
    expect(keyName(undefined)).toBeNull();
  });

  it("reads a key as a person or an agent writes it, for a filter", () => {
    expect(parseKeyName("A minor")).toEqual({ tonic: 9, mode: "minor" });
    expect(parseKeyName("F# major")).toEqual({ tonic: 6, mode: "major" });
    expect(parseKeyName("B♭ minor")).toEqual({ tonic: 10, mode: "minor" });
    expect(parseKeyName("bb min")).toEqual({ tonic: 10, mode: "minor" });
    expect(parseKeyName("C♯m")).toEqual({ tonic: 1, mode: "minor" });
    expect(parseKeyName("Am")).toEqual({ tonic: 9, mode: "minor" });
    expect(parseKeyName("bm")).toEqual({ tonic: 11, mode: "minor" });
    expect(parseKeyName("Cb maj")).toEqual({ tonic: 11, mode: "major" });
    expect(parseKeyName("E♭")).toEqual({ tonic: 3, mode: null });
    expect(parseKeyName(" Minor ")).toEqual({ tonic: null, mode: "minor" });
    expect(parseKeyName("H minor")).toBeNull();
    expect(parseKeyName("A dorian")).toBeNull();
    expect(parseKeyName("")).toBeNull();
  });

  it("matches a key only above its floor, by tonic and mode as asked", () => {
    const am = { tonic: 9, mode: "minor" as const, confidence: 0.5 };
    expect(keyMatches(am, { tonic: 9, mode: "minor" })).toBe(true);
    expect(keyMatches(am, { tonic: 9, mode: null })).toBe(true);
    expect(keyMatches(am, { tonic: null, mode: "minor" })).toBe(true);
    expect(keyMatches(am, { tonic: 9, mode: "major" })).toBe(false);
    expect(keyMatches(am, { tonic: 0, mode: null })).toBe(false);
    expect(keyMatches({ ...am, confidence: 0.1 }, { tonic: 9, mode: "minor" })).toBe(false);
    expect(keyMatches(null, { tonic: null, mode: null })).toBe(false);
  });

  it("says a tempo or key only from features whose facts still stand", () => {
    const now = { version: FEATURES_VERSION, beats: { bpm: 81, confidence: 0.8 } };
    expect(currentFeatures(now)).toBe(now);
    // the last version to change either, so an update that changed neither blanks neither
    const stands = { ...now, version: FEATURES_SINCE };
    expect(currentFeatures(stands)).toBe(stands);
    expect(FEATURES_SINCE).toBeLessThanOrEqual(FEATURES_VERSION);
    expect(currentFeatures({ ...now, version: FEATURES_SINCE - 1 })).toBeNull();
    expect(currentFeatures(null)).toBeNull();
    expect(currentFeatures(undefined)).toBeNull();
  });

  // a dense mix: every pitch class high (each frame is normalized to its loudest), the scale's
  // notes a little higher and the triad's higher still, as a full band's chroma averages out
  const mix = (scale: number[], triad: number[], frames = 8): Uint8Array => {
    const frame = Array.from(
      { length: 12 },
      (_, p) => 0.6 + (scale.includes(p) ? 0.15 : 0) + (triad.includes(p) ? 0.1 : 0),
    );
    return Uint8Array.from({ length: frames * 12 }, (_, i) => Math.round(frame[i % 12] * 255));
  };
  const cMajor = mix([0, 2, 4, 5, 7, 9, 11], [0, 4, 7]);
  const aMinor = mix([9, 11, 0, 2, 4, 5, 7], [9, 0, 4]);
  const b64 = (u8: Uint8Array): string => btoa(String.fromCharCode(...u8));

  it("names a dense mix's key by correlation, major as readily as minor", () => {
    // the raw dot product this replaced read the C major mix as E minor at 0.023
    expect(keyName(keyOfChroma(cMajor))).toBe("C major");
    expect(keyName(keyOfChroma(aMinor))).toBe("A minor");
    expect(keyName(keyOfChroma(mix([7, 9, 11, 0, 2, 4, 6], [7, 11, 2])))).toBe("G major");
  });

  it("withholds a key when nothing stands out or there is too little to read", () => {
    expect(keyOfChroma(new Uint8Array(8 * 12).fill(200))).toBeNull();
    expect(keyOfChroma(cMajor.subarray(0, 36))).toBeNull();
    // the C and G triads both loud over C major's scale: two keys a fifth apart fit almost
    // equally, and the lead is under the floor
    expect(keyName(keyOfChroma(mix([0, 2, 4, 5, 7, 9, 11], [0, 4, 7, 11, 2])))).toBeNull();
  });

  it("reads a stored key of an older estimator again from the stored chroma", () => {
    const chroma = { fps: 2, data: b64(cMajor) };
    const older = { key: { tonic: 4, mode: "minor" as const, confidence: 0.023 }, chroma };
    expect(keyName(keyFromStored(older))).toBe("C major");
    const made = {
      key: { tonic: 7, mode: "major" as const, confidence: 0.8, v: KEY_VERSION },
      chroma,
    };
    expect(keyName(keyFromStored(made))).toBe("G major");
    expect(keyFromStored({ key: older.key, chroma: null })).toBeNull();
    expect(keyFromStored(null)).toBeNull();
  });
});

describe("withoutAppended: an undo of an add takes out only what it added", () => {
  const t = (title: string) => ({
    title,
    artist: "Glass Orchard",
    album: "Paper Moons",
    artUrl: null,
    serverUdn: null,
    serverName: null,
    objectId: null,
    durationSecs: null,
  });
  it("keeps a reorder and a later add made since", () => {
    // [A, B] then the add of [C, D], then D moved to the front and E added
    const now = [t("D"), t("A"), t("B"), t("C"), t("E")];
    expect(withoutAppended(now, [t("C"), t("D")]).map((i) => i.title)).toEqual(["A", "B", "E"]);
  });
  it("takes the last copy of a track the playlist already had, once per copy added", () => {
    const now = [t("A"), t("B"), t("A")];
    expect(withoutAppended(now, [t("A")]).map((i) => i.title)).toEqual(["A", "B"]);
    // a track removed since is simply not there to take
    expect(withoutAppended([t("B")], [t("A")]).map((i) => i.title)).toEqual(["B"]);
  });
});

describe("the unhurried pace, one rule for both of the analysis's reads", () => {
  it("waits so the bytes read stay at the pace or under, and never waits once behind it", () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    try {
      const due = unhurried();
      expect(due(UNHURRIED_BYTES_PER_SECOND)).toBe(1000);
      vi.setSystemTime(1000);
      expect(due(UNHURRIED_BYTES_PER_SECOND / 2)).toBe(500);
      vi.setSystemTime(5000);
      expect(due(UNHURRIED_BYTES_PER_SECOND)).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("albumStart: the track an album's play starts from", () => {
  const t = (id: string, title: string, trackNumber: number, discNumber?: number) => ({
    id,
    title,
    trackNumber,
    discNumber,
  });
  const set = [t("a", "Intro", 1, 1), t("b", "Song", 2, 1), t("c", "Intro", 1, 2)];

  it("is a place on the album, or nothing past its end", () => {
    expect(albumStart(set, { place: 3 })?.id).toBe("c");
    expect(albumStart(set, { place: 4 })).toBeNull();
  });

  it("is a track by its id, else by its title, its disc and place telling two of one title apart", () => {
    expect(albumStart(set, { track: t("b", "renamed since", 9) })?.id).toBe("b");
    expect(albumStart(set, { track: t("elsewhere", "intro", 1, 2) })?.id).toBe("c");
    expect(albumStart(set, { track: t("elsewhere", "Song", 7) })?.id).toBe("b");
    expect(albumStart(set, { track: t("elsewhere", "Not on it", 1) })).toBeNull();
  });
});

describe("favoritesOutside: the favorites no library holds", () => {
  const node = (id: string, title: string, over: Partial<MediaNode> = {}): MediaNode => ({
    id,
    parentId: null,
    title,
    upnpClass: "object.item.audioItem.musicTrack",
    isContainer: false,
    artUrl: null,
    artist: "Someone",
    album: "One",
    year: null,
    trackNumber: null,
    durationSecs: null,
    ...over,
  });
  const fav = (title: string, over: Partial<FavoriteMedia> = {}): FavoriteMedia => ({
    kind: "track",
    addedAt: 1,
    title,
    artist: "Someone",
    album: "One",
    artUrl: null,
    serverUdn: null,
    serverName: null,
    objectId: null,
    titlePath: null,
    ...over,
  });
  const album = (id: string, title: string): MediaNode =>
    node(id, title, {
      isContainer: true,
      upnpClass: "object.container.album.musicAlbum",
      album: null,
    });
  const pool = {
    udn: "a",
    albums: [album("al1", "One")],
    tracks: [
      node("t1", "Song"),
      node("t2", "Shared", { artist: "A Singer", albumArtist: "Various Artists", album: "Mix" }),
      node("t3", "Duet", { artist: "A; B", artists: ["A", "B"], album: "Two" }),
      node("t4", "Renamed since"),
    ],
  };
  const out = (f: FavoriteMedia, pools = [pool], libraries = [{ udn: "a" }]): boolean | null =>
    favoritesOutside([f], pools, libraries)?.has(favoriteKey(f)) ?? null;

  it("says so of a song and an album found nowhere, and not of one that is there", () => {
    expect(out(fav("Song"))).toBe(false);
    expect(out(fav("Song from elsewhere"))).toBe(true);
    expect(out(fav("Song", { album: "Another" }))).toBe(true);
    expect(out(fav("One", { kind: "album", album: null }))).toBe(false);
    expect(out(fav("Two", { kind: "album", album: null }))).toBe(true);
  });

  it("knows a song saved under its album's artist, or under its performers joined up", () => {
    expect(out(fav("Shared", { artist: "Various Artists", album: "Mix" }))).toBe(false);
    expect(out(fav("Shared", { artist: "Various Artists", album: "Other mix" }))).toBe(true);
    expect(out(fav("Duet", { artist: "B", album: "Two" }))).toBe(false);
    expect(out(fav("Duet", { artist: "B; C", album: "Two" }))).toBe(false);
    expect(out(fav("Duet", { artist: "C", album: "Two" }))).toBe(true);
  });

  it("knows one by its own item, whatever it is called now", () => {
    expect(out(fav("As it was", { serverUdn: "a", objectId: "t4" }))).toBe(false);
    expect(out(fav("As it was", { serverUdn: "a", objectId: "gone" }))).toBe(true);
  });

  it("says nothing while a library isn't read, or of one whose own library is away", () => {
    expect(favoritesOutside([fav("Song from elsewhere")], [pool], [])).toBeNull();
    expect(out(fav("Song from elsewhere"), [pool], [{ udn: "a" }, { udn: "b" }])).toBeNull();
    expect(out(fav("Song from elsewhere", { serverUdn: "b", objectId: "x" }))).toBe(false);
  });

  it("never says it of a station", () => {
    const st = {
      kind: "station" as const,
      addedAt: 1,
      name: "Harbour FM",
      url: "http://x/1",
      favicon: null,
      radioBrowserUuid: null,
    };
    expect(favoritesOutside([st], [pool], [{ udn: "a" }])).toEqual(new Set());
  });
});

describe("queuedFavorite: a track favorite already in the queue", () => {
  const row = (id: number, title: string, album: string | null) => ({
    id,
    metadata: { title, artist: "Someone", album },
  });
  const queue = [row(1, "Song", "One"), row(2, "Other", "One"), row(3, "Song", null)];
  const fav = { title: "Song", artist: "Someone", album: "One" };

  it("is the next of its copies from the playing row on, else the first", () => {
    expect(queuedFavorite(fav, queue, 2)?.id).toBe(3);
    expect(queuedFavorite(fav, queue, 1)?.id).toBe(1);
    expect(queuedFavorite(fav, queue.slice(0, 2), 2)?.id).toBe(1);
  });

  it("is nothing where another album's song has its title", () => {
    expect(queuedFavorite({ ...fav, album: "Two" }, queue.slice(0, 2), 1)).toBeNull();
  });
});
