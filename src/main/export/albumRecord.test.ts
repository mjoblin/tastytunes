import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { buildAlbumRecord, type AlbumInputs } from "./albumRecord";

// album.json as an agent reads it: what the library says first, the notes where it is silent, and a
// gap the tracks share said once.
const album = { id: "al", title: "Record", artist: "Band" } as MediaNode;
const lyricsGap = { what: "lyrics", why: "off", remedy: "turn them on" };
const track = (n: number, over: Partial<MediaNode> = {}, analyzed = true, missing = [lyricsGap]) =>
  ({
    folder: `0${n}`,
    node: { id: `t${n}`, title: `T${n}`, artist: "Band", trackNumber: n, ...over } as MediaNode,
    record: {
      track: { lyrics: n === 1 ? { synced: true } : null },
      analysis: analyzed ? {} : null,
      timeline: { sections: [], moments: [] },
      missing,
    },
  }) as AlbumInputs["tracks"][number];
const build = (over: Partial<AlbumInputs> = {}) =>
  buildAlbumRecord({
    album,
    genres: [],
    serverUdn: "s",
    serverName: "Shelf",
    tracks: [track(1, { durationSecs: 100.4 }), track(2, { durationSecs: 50.4, discNumber: 2 })],
    notes: { kind: "none" },
    measured: { dr: 9, lufs: -12.345 },
    hearted: true,
    ...over,
  });

describe("an album exported", () => {
  it("is its library's facts, its length and discs added up, and its tracks in order", () => {
    const { album: a } = build();
    expect(a.identity).toMatchObject({
      title: "Record",
      artist: "Band",
      year: null,
      genres: [],
      tracks: 2,
      discs: 2,
      duration_seconds: 151,
      server_name: "Shelf",
      server_udn: "s",
      object_id: "al",
    });
    expect(a.measured).toMatchObject({ tracks_analyzed: 2, of: 2, dr: 9, lufs: -12.3 });
    expect(a.held_by).toEqual({ hearted: true });
    expect(a.tracks).toMatchObject([
      { disc: null, number: 1, title: "T1", duration_seconds: 100, folder: "01" },
      { disc: 2, title: "T2", duration_seconds: 50, folder: "02" },
    ]);
    expect((a.tracks as Array<{ synced_lyrics: boolean }>).map((t) => t.synced_lyrics)).toEqual([
      true,
      false,
    ]);
  });

  it("takes its year from the notes only where the library has none, and its genres from both", () => {
    const notes = { kind: "found", value: { year: 1989, genres: ["rock"] } } as never;
    expect(build({ notes }).album.identity).toMatchObject({ year: 1989, genres: ["rock"] });
    const dated = { ...album, year: 1990 } as never;
    expect(build({ notes, album: dated, genres: ["Rock", "pop"] }).album.identity).toMatchObject({
      year: 1990,
      genres: ["Rock", "pop"],
    });
  });

  it("says no measure it hasn't", () => {
    const measured = (m: AlbumInputs["measured"]) => build({ measured: m }).album.measured;
    expect(measured(null)).toMatchObject({ dr: null, lufs: null });
    expect(measured({ dr: 0, lufs: null })).toMatchObject({ dr: null, lufs: null });
    const some = build({ tracks: [track(1), track(2, {}, false)] }).album;
    expect(some.measured).toMatchObject({ tracks_analyzed: 1, of: 2 });
    expect(some.tracks).toMatchObject([
      { analyzed: true, duration_seconds: null },
      { analyzed: false },
    ]);
  });

  it("says a gap once, with how many of its tracks it touches", () => {
    const other = { ...lyricsGap, why: "none found" };
    const { missing } = build({
      tracks: [track(1), track(2), track(3, {}, true, [other]), track(4, {}, true, [])],
    });
    expect(missing.filter((m) => m.what.startsWith("lyrics"))).toEqual([
      { ...lyricsGap, what: "lyrics (2 of 4 tracks)" },
      { ...other, what: "lyrics (1 of 4 tracks)" },
    ]);
    expect(missing.length).toBe(3);
    const found = { kind: "found", value: { year: 1, genres: [] } } as never;
    expect(build({ notes: found }).missing).toHaveLength(1);
  });
});
