import { describe, expect, it } from "vitest";
import type { ListeningEvent, MediaIndexPools, MediaNode } from "./model";
import { heardElsewhere, mostHeardFirst, radioLine, stationSong } from "./elsewhere";

describe("a station that sends the artist apart from the song", () => {
  it("has the artist put before the song, one named after the artist too", () => {
    expect(radioLine("It Wasn't Me", "Shaggy", "Paradise")).toBe("Shaggy - It Wasn't Me");
    expect(radioLine("Talk Talk", "Talk Talk", "Paradise")).toBe("Talk Talk - Talk Talk");
    expect(radioLine("Hey Bo Diddley", "Bo Diddley", "Paradise")).toBe(
      "Bo Diddley - Hey Bo Diddley",
    );
  });

  it("keeps a title that already names the artist, or whose artist is the station", () => {
    for (const title of ["Shaggy - It Wasn't Me", "It Wasn't Me by Shaggy", "Shaggy-It Wasn't Me"])
      expect(radioLine(title, "Shaggy", "Paradise")).toBe(title);
    expect(radioLine("Morning Show", "Paradise", "Paradise")).toBe("Morning Show");
    expect(radioLine("Morning Show", null, "Paradise")).toBe("Morning Show");
  });
});

describe("the playing station's song", () => {
  it("is its line as artist and song, and nothing when the line is no song", () => {
    const of = (md: object | null, display: object | null = null) => stationSong(md, display);
    expect(of({ title: "Shaggy - It Wasn't Me", station: "Paradise" })).toEqual({
      artist: "Shaggy",
      song: "It Wasn't Me",
    });
    expect(of({ title: "It Wasn't Me", artist: "Shaggy", station: "Paradise" })).toEqual({
      artist: "Shaggy",
      song: "It Wasn't Me",
    });
    expect(of(null, { line1: "Paradise", line2: "Shaggy - It Wasn't Me" })).toMatchObject({
      artist: "Shaggy",
    });
    expect(of({ title: "Paradise", station: "Paradise" })).toBeNull();
    expect(of({ title: "The Morning Show", station: "Paradise" })).toBeNull();
    expect(of(null)).toBeNull();
  });
});

describe("what was heard elsewhere", () => {
  const event = (over: object): ListeningEvent =>
    ({
      at: 1,
      artist: null,
      album: null,
      station: null,
      source: null,
      ...over,
    }) as unknown as ListeningEvent;
  const external = (title: string, at: number, over: object = {}) =>
    event({ kind: "external", title, at, artist: "Band", source: "AirPlay", ...over });
  const radio = (title: string, at: number, over: object = {}) =>
    event({ kind: "radio-track", title, at, station: "Paradise", ...over });
  const node = (over: Partial<MediaNode>): MediaNode =>
    ({ id: "x", isContainer: false, artist: null, album: null, ...over }) as MediaNode;
  const library = (albums: MediaNode[], tracks: MediaNode[]): MediaIndexPools[] => [
    { udn: "s", serverName: "S", albums, artists: [], tracks },
  ];

  it("counts a song by its artist wherever it was heard, the latest hearing's album kept", () => {
    const got = heardElsewhere(
      [
        external("One", 10, { album: "Early" }),
        external("One", 30, { album: "Late" }),
        external("One", 20, { album: "Between", source: "Spotify" }),
        external("One", 40),
        radio("Band - One", 5),
        external("Two", 50, { source: null }),
      ],
      null,
    );
    expect(got.artists).toHaveLength(1);
    const [band] = got.artists;
    expect(band).toMatchObject({ name: "Band", heard: 6, lastAt: 50, ownedTracks: 0 });
    expect(band).toMatchObject({ albums: 0, credits: 0, inLibrary: false });
    expect(band.where[0]).toBe("AirPlay");
    expect([...band.where].sort()).toEqual(["AirPlay", "Another source", "Paradise", "Spotify"]);
    expect(band.tracks.map((t) => [t.title, t.heard, t.lastAt, t.album])).toEqual([
      ["One", 5, 40, "Late"],
      ["Two", 1, 50, null],
    ]);
    expect(band.tracks[0].where[0]).toBe("AirPlay");
    expect(got.sources).toEqual(["AirPlay", "Spotify", "Another source"]);
    expect(got.stations).toBe(1);
  });

  it("leaves out what was no song: a play of the library's own, a station's own line, no title", () => {
    const got = heardElsewhere(
      [
        event({ kind: "play", title: "Mine", artist: "Band" }),
        radio("Paradise", 1),
        external("", 1),
        event({ kind: "radio-track", title: null, station: "Paradise" }),
        event({ kind: "radio-session", title: "Band - One", station: "Paradise" }),
      ],
      null,
    );
    expect(got).toEqual({ artists: [], sources: [], stations: 0 });
  });

  it("says who and what the library holds: by album, by a credit on a track, by the track", () => {
    const pools = library(
      [node({ title: "Record", artist: "Band" }), node({ title: "Second", artist: "Band" })],
      [
        node({ title: "One", artist: "Band", album: "Record" }),
        node({ title: "Duet", artist: "Other", artists: ["Other", "Guest"] }),
      ],
    );
    const got = heardElsewhere(
      [
        external("One", 1),
        external("Not held", 2),
        external("Solo", 3, { artist: "Guest" }),
        external("Unknown", 4, { artist: "Stranger" }),
        // a station that sends the song before its artist
        radio("One - Band", 5),
        radio("A show with no artist", 6),
      ],
      pools,
    );
    const by = (name: string) => got.artists.find((a) => a.name === name);
    expect(by("Band")).toMatchObject({ albums: 2, credits: 1, inLibrary: true, ownedTracks: 1 });
    expect(by("Guest")).toMatchObject({ albums: 0, credits: 1, inLibrary: true, ownedTracks: 0 });
    expect(by("Stranger")).toMatchObject({ albums: 0, credits: 0, inLibrary: false });
    expect(by("One")).toMatchObject({ ownedTracks: 1 });
    expect(by("Unknown artist")).toMatchObject({ heard: 1, inLibrary: false });
  });

  it("has the copy its mark speaks of, which its row opens, or neither", () => {
    const pools = library(
      [],
      [
        node({ id: "duo", title: "Two Lamps", artist: "Band", album: "Record" }),
        node({ id: "far", title: "Is It Far?", artist: "Band", album: "Record" }),
        node({ id: "slow", title: "Slow Road", artist: "Band", album: "Record" }),
        node({ id: "slow2", title: "Slow Road (Remastered)", artist: "Band", album: "The Best" }),
      ],
    );
    const got = heardElsewhere(
      [
        // a guest the library's copy doesn't credit, a stop its title has, another album's cut
        external("Two Lamps", 1, { artist: "Band & Guest" }),
        external("Is It Far", 2),
        external("Slow Road", 3, { album: "The Best" }),
        // a station that names the song first
        radio("Two Lamps - Band", 4),
        // another recording than the one there
        external("Two Lamps (Spanish Version)", 5),
      ],
      pools,
    );
    const copies = Object.fromEntries(
      got.artists.flatMap((a) => a.tracks.map((t) => [`${t.title} / ${t.artist}`, t.copy?.id])),
    );
    expect(copies).toEqual({
      "Two Lamps / Band & Guest": "duo",
      "Is It Far / Band": "far",
      "Slow Road / Band": "slow2",
      "Band / Two Lamps": "duo",
      "Two Lamps (Spanish Version) / Band": undefined,
    });
  });

  it("is listed by how much, then how lately", () => {
    const rows = [
      { heard: 1, lastAt: 9 },
      { heard: 3, lastAt: 1 },
      { heard: 3, lastAt: 5 },
    ];
    expect(rows.sort(mostHeardFirst).map((r) => r.lastAt)).toEqual([5, 1, 9]);
  });
});
