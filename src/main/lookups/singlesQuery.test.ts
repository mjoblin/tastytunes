import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, type MediaNode } from "@shared/model";
import type { MbReleaseAnswer } from "./releaseMatch";

// What a copy's singles are matched against: the year its album first came out and MusicBrainz's
// spellings, from the copy's matched release, and nothing for a compilation. The Blue Album's 2004
// deluxe edition as MusicBrainz answers it (asked 2026-11-30): first released 1994, its second disc
// repeating "Say It Ain’t So" as the original album mix.
const deluxe = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-weezer-blue-album-2004-deluxe.json"),
    "utf8",
  ),
) as MbReleaseAnswer;

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "Weezer",
  album: "Weezer (Deluxe Edition)",
  year: "2004",
  trackNumber: null,
  durationSecs: 200,
  serverUdn: "uuid:nas",
  ...over,
});

// the copy's tags: straight apostrophes and hyphens, the year of the edition
const plain = (t: string): string => t.replace(/[’]/g, "'").replace(/[–‐]/g, "-");
const theirs = (deluxe.media ?? []).flatMap((m) => (m.tracks ?? []).map((t) => t.title ?? ""));
const tracks = theirs.map((t, i) => node({ id: `t${i}`, title: plain(t), trackNumber: i + 1 }));
const album = node({
  id: "a",
  title: "Weezer (Deluxe Edition)",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
  durationSecs: null,
});
const copy = albumCopyOf(album, tracks);

let mod: typeof import("./artistAlbums");
let matches: typeof import("../data/albumMatches");
let answers: typeof import("./releaseAnswers");

beforeEach(async () => {
  const data = app.getPath("userData");
  rmSync(join(data, "album-matches.json"), { force: true });
  rmSync(join(data, "cache", "releases"), { recursive: true, force: true });
  rmSync(join(data, "cache", "releases-index.json"), { force: true });
  vi.resetModules();
  matches = await import("../data/albumMatches");
  answers = await import("./releaseAnswers");
  mod = await import("./artistAlbums");
});

describe("the singles' query", () => {
  it("is the album's first year and MusicBrainz's spellings, from the matched release", () => {
    answers.keepRelease(deluxe);
    matches.setMatch(copy, { release: deluxe.id, how: "tags", at: Date.now() });
    const q = mod.singlesQuery({ album, tracks, copy });
    expect(q?.year).toBe(1994);
    expect(q?.tracks[6]).toEqual(["Say It Ain't So", "Say It Ain’t So"]);
    expect(q?.tracks).toHaveLength(24);
  });

  it("is the tags' year and titles for a copy not matched", () => {
    const q = mod.singlesQuery({ album, tracks, copy });
    expect(q?.year).toBe(2004);
    expect(q?.tracks[6]).toEqual(["Say It Ain't So"]);
  });

  it("is nothing for a compilation", () => {
    const va = { ...album, artist: "Various Artists" };
    expect(mod.singlesQuery({ album: va, tracks, copy })).toBeNull();
  });

  it("names a repeated title's first place, not a deluxe's later take", async () => {
    answers.keepRelease(deluxe);
    matches.setMatch(copy, { release: deluxe.id, how: "tags", at: Date.now() });
    const q = mod.singlesQuery({ album, tracks, copy })!;
    const singles = await mod.albumSingles("Weezer", q, {
      artistUrl: () =>
        Promise.resolve("https://musicbrainz.org/artist/6fe07aa5-fec0-4eca-a456-f29bff451b04"),
      ask: () =>
        Promise.resolve({
          kind: "ok",
          body: JSON.parse(
            readFileSync(
              join(__dirname, "__fixtures__", "musicbrainz-artist-weezer-singles.json"),
              "utf8",
            ),
          ) as unknown,
        }),
    });
    expect(singles?.find((s) => s.title === "Say It Ain’t So")?.track).toBe(6);
    expect(singles?.map((s) => s.title)).toContain("Buddy Holly");
  });
});
