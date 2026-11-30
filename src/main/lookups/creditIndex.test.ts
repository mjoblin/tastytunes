import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, type MediaIndexPools, type MediaNode } from "@shared/model";
import type { MbReleaseAnswer } from "./releaseMatch";

// Who is on what across the library: the people a kept release answer credits, and the other
// artists two albums link through a shared person, or a person's own album, by MusicBrainz id.
const blur = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-blur-the-best-of.json"),
    "utf8",
  ),
) as MbReleaseAnswer;

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
  artUrl: null,
  artist: "x",
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:nas",
  ...over,
});
const album = (id: string, title: string, artist: string): MediaNode => {
  const a = node({ id, title, artist });
  return { ...a, copy: albumCopyOf(a, [{ durationSecs: 200 }]) };
};
const rid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = { id: rid(900), name: "Pat Producer" };
const M = { id: rid(901), name: "Mo Member" };
const answer = (n: number, people: Array<{ type: string; artist: { id: string; name: string } }>) =>
  ({
    id: rid(n),
    title: `Release ${n}`,
    "release-group": { id: rid(100 + n) },
    media: [{ tracks: [{ recording: { id: rid(200 + n), relations: people } }] }],
  }) as unknown as MbReleaseAnswer;

let mod: typeof import("./creditIndex");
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
  mod = await import("./creditIndex");
});

const matched = (a: MediaNode, r: MbReleaseAnswer): void => {
  answers.keepRelease(r);
  matches.setMatch(a.copy!.key, { release: r.id, how: "tags", at: Date.now() });
};

describe("the credits index", () => {
  it("reads a release's players, producers and writers, each once a role", () => {
    const credits = mod.creditsOf(blur);
    expect(credits.some((c) => c.name === "Stephen Street" && c.role === "Producer")).toBe(true);
    expect(credits.some((c) => c.name === "Damon Albarn")).toBe(true);
    const keys = credits.map((c) => `${c.id ?? c.name}|${c.role}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("links two artists through a shared producer, and a member's own album", async () => {
    const mine = album("a1", "First", "The Artist");
    const theirs = album("b1", "Other Record", "Someone Else");
    const solo = album("m1", "Solo Turn", "Mo Member");
    matched(
      mine,
      answer(1, [
        { type: "producer", artist: P },
        { type: "instrument", artist: M },
      ]),
    );
    matched(theirs, answer(2, [{ type: "producer", artist: P }]));
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [mine, theirs, solo] },
    ];
    const rows = await mod.workedWith("The Artist", pools);
    expect(rows.map((r) => [r.artist, r.people, r.albums.map((a) => a.title)])).toEqual([
      ["Mo Member", [{ name: "Mo Member", role: null }], ["Solo Turn"]],
      ["Someone Else", [{ name: "Pat Producer", role: "Producer" }], ["Other Record"]],
    ]);
  });

  it("finds the albums a credited name is on or made, by the name as asked", async () => {
    const mine = album("a1", "First", "The Artist");
    const theirs = album("b1", "Other Record", "Someone Else");
    const solo = album("m1", "Solo Turn", "Mo Member");
    matched(
      mine,
      answer(1, [
        { type: "producer", artist: P },
        { type: "instrument", artist: M },
      ]),
    );
    matched(theirs, answer(2, [{ type: "producer", artist: P }]));
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [mine, theirs, solo] },
    ];
    const across = await mod.albumsOfPeople(["Pat Producer", "Mo Member", "Nobody"], pools);
    expect(across["Pat Producer"].map((a) => [a.copy.title, a.roles])).toEqual([
      ["First", ["Producer"]],
      ["Other Record", ["Producer"]],
    ]);
    expect(across["Mo Member"].map((a) => [a.copy.title, a.roles])).toEqual([
      ["First", ["Instrument"]],
      ["Solo Turn", []],
    ]);
    expect(across["Nobody"]).toBeUndefined();
  });

  it("names no one for an artist with no matched album", async () => {
    const pools: MediaIndexPools[] = [
      {
        udn: "uuid:nas",
        serverName: "NAS",
        artists: [],
        tracks: [],
        albums: [album("a1", "First", "Nobody")],
      },
    ];
    expect(await mod.workedWith("Nobody", pools)).toEqual([]);
  });
});
