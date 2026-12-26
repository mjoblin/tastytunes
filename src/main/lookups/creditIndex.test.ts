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

// Jeff Buckley's Grace as MusicBrainz answers it (asked 2026-11-30): a solo artist on their own
// album, and two songs written by others ("Hallelujah", Leonard Cohen's; "Corpus Christi Carol",
// Benjamin Britten's)
const grace = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-jeff-buckley-grace.json"),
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
  matches.setMatch(a.copy!, { release: r.id, how: "tags", at: Date.now() });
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

  it("reads an album's people from its release kept later, the lookups cleared since the match", async () => {
    const { clearLookupCaches } = await import("./diskCache");
    const mine = album("a1", "First", "The Artist");
    const theirs = album("b1", "Other Record", "Someone Else");
    const one = answer(1, [{ type: "producer", artist: P }]);
    const two = answer(2, [{ type: "producer", artist: P }]);
    matched(mine, one);
    matched(theirs, two);
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [mine, theirs] },
    ];
    const others = async (): Promise<string[]> =>
      (await mod.workedWith("The Artist", pools)).map((r) => r.artist);
    expect(await others()).toEqual(["Someone Else"]);
    clearLookupCaches();
    expect(await others()).toEqual([]);
    // the quiet pass asks for each release again: its people are back as it lands
    answers.keepRelease(one);
    expect(await others()).toEqual([]);
    answers.keepRelease(two);
    expect(await others()).toEqual(["Someone Else"]);
  });

  it("reads an album's people from the release its own was joined into, once that answers", async () => {
    const mine = album("a1", "First", "The Artist");
    const theirs = album("b1", "Other Record", "Someone Else");
    matched(mine, answer(1, [{ type: "producer", artist: P }]));
    matches.setMatch(theirs.copy!, { release: rid(9), how: "tags", at: Date.now() });
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [mine, theirs] },
    ];
    expect(await mod.workedWith("The Artist", pools)).toEqual([]);
    const two = answer(2, [{ type: "producer", artist: P }]);
    const got = await answers.releaseAnswer(rid(9), false, () =>
      Promise.resolve({ kind: "ok", body: two }),
    );
    if (got) answers.keepRelease(got);
    expect((await mod.workedWith("The Artist", pools)).map((r) => r.artist)).toEqual([
      "Someone Else",
    ]);
  });

  it("leads to an album's new place after the library is read again under new ids, its release opened once", async () => {
    const mine = album("a1", "First", "The Artist");
    const theirs = album("b1", "Other Record", "Someone Else");
    matched(mine, answer(1, [{ type: "producer", artist: P }]));
    matched(theirs, answer(2, [{ type: "producer", artist: P }]));
    const of = (albums: MediaNode[]): MediaIndexPools[] => [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums },
    ];
    const ids = async (pools: MediaIndexPools[]): Promise<string[]> =>
      (await mod.workedWith("The Artist", pools)).flatMap((r) => r.albums.map((a) => a.id));
    expect(await ids(of([mine, theirs]))).toEqual(["b1"]);
    const moved = [
      { ...mine, id: "a1-new" },
      { ...theirs, id: "b1-new" },
    ];
    expect(await ids(of(moved))).toEqual(["b1-new"]);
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
    const across = await mod.albumsOfPeople([P, M, { name: "Nobody", id: null }], pools);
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

  it("reads a real release's credits by kind and source, a sleeve's design and photography none", () => {
    const credits = mod.creditsOf(grace);
    const cohen = credits.filter((c) => c.name === "Leonard Cohen");
    expect(cohen.length).toBeGreaterThan(0);
    expect(cohen.every((c) => c.via === "song" && c.kind === "writing")).toBe(true);
    expect(credits.some((c) => c.name === "Andy Wallace" && c.role === "Producer")).toBe(true);
    expect(credits.some((c) => /photography|art direction|design/i.test(c.role))).toBe(false);
    expect(mod.artistIdsOf(grace)).toEqual(["e6e879c0-3d56-4f12-b3c5-3ce459661a8e"]);
  });

  it("never joins two artists through the writer of a song one of them covered", async () => {
    const buckley = album("g1", "Grace", "Jeff Buckley");
    const cohen = album("c1", "Various Positions", "Leonard Cohen");
    const lucas = album("l1", "Skeleton at the Feast", "Gary Lucas");
    matched(buckley, grace);
    const pools: MediaIndexPools[] = [
      {
        udn: "uuid:nas",
        serverName: "NAS",
        artists: [],
        tracks: [],
        albums: [buckley, cohen, lucas],
      },
    ];
    const rows = await mod.workedWith("Jeff Buckley", pools);
    // Gary Lucas played on Grace; Leonard Cohen only wrote a song on it
    expect(rows.map((r) => r.artist)).toEqual(["Gary Lucas"]);
    // and the artist's own credits on their own album are not someone they worked with
    expect(rows.some((r) => r.people.some((p) => p.name === "Jeff Buckley"))).toBe(false);
  });

  it("finds a credited person by their id, never a namesake's album", async () => {
    const buckley = album("g1", "Grace", "Jeff Buckley");
    const namesake = album("w1", "Another Record", "Andy Wallace");
    matched(buckley, grace);
    matched(namesake, {
      ...answer(3, []),
      "artist-credit": [{ name: "Andy Wallace", artist: { id: rid(950), name: "Andy Wallace" } }],
    });
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [buckley, namesake] },
    ];
    const wallace = mod
      .creditsOf(grace)
      .find((c) => c.name === "Andy Wallace" && c.role === "Producer");
    const across = await mod.albumsOfPeople([{ name: "Andy Wallace", id: wallace!.id }], pools);
    expect(across["Andy Wallace"].map((a) => a.copy.title)).toEqual(["Grace"]);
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
