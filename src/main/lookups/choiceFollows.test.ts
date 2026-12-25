import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, type MediaIndexPools, type MediaNode } from "@shared/model";

// A release chosen by hand, and its album's tags changed: the choice is found again by the track
// lengths, and by nothing less.
const R1 = "11111111-1111-4111-8111-111111111111";
const R2 = "22222222-2222-4222-8222-222222222222";
const file = (): string => join(app.getPath("userData"), "album-matches.json");

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: null,
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:a",
  ...over,
});
const FIVE = [201, 187, 254, 243, 199];
function albumOf(artist: string, title: string, secs: Array<number | null> = FIVE, id = title) {
  const tracks = secs.map((durationSecs, i) =>
    node({ id: `${id}-${i}`, title: `Track ${i + 1}`, artist, album: title, durationSecs }),
  );
  const a = node({
    id,
    title,
    artist,
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
  });
  return { album: { ...a, copy: albumCopyOf(a, tracks) }, tracks };
}
type Album = ReturnType<typeof albumOf>;
const library = (...albums: Album[]): MediaIndexPools[] => [
  {
    udn: "uuid:a",
    serverName: "Server",
    albums: albums.map((a) => a.album),
    artists: [],
    tracks: albums.flatMap((a) => a.tracks),
  },
];

let store: typeof import("../data/albumMatches");
let follow: typeof import("./choiceFollows");
let heard: string[];

beforeEach(async () => {
  rmSync(file(), { force: true });
  vi.resetModules();
  store = await import("../data/albumMatches");
  follow = await import("./choiceFollows");
  heard = [];
  (await import("./albumMatch")).onMatchKept((a) => heard.push(a.title));
});

const choose = (a: Album, release: string | null = R1, at = 1): void => {
  const lengths = follow.lengthsOf(a.tracks);
  store.setMatch(a.album.copy, {
    release,
    how: release ? "chosen" : "none",
    at,
    chosen: true,
    ...(lengths ? { lengths } : {}),
  });
};
const chosenFor = (a: Album) => store.matchOf(a.album.copy);

const before = albumOf("Paper Lantern", "Slow Wether");
const after = albumOf("Paper Lantern", "Slow Weather");

describe("a release chosen by hand, and the album's tags changed", () => {
  it("follows the album to its new title, over what the matcher found meanwhile", () => {
    choose(before);
    store.setMatch(after.album.copy, { release: R2, how: "tracklist", at: 2 });
    expect(follow.followRetags(library(after))).toBe(1);
    expect(chosenFor(after)).toMatchObject({ release: R1, how: "chosen", chosen: true, at: 1 });
    expect(chosenFor(before)).toBeUndefined();
    expect(heard).toEqual(["Slow Weather"]);
    // done: the same library again moves nothing
    expect(follow.followRetags(library(after))).toBe(0);
  });

  it("follows one whose artist and title both changed, its tracks in another order", () => {
    const now = albumOf("The Lanterns", "First Light", [...FIVE].reverse());
    choose(before);
    expect(follow.followRetags(library(now))).toBe(1);
    expect(chosenFor(now)?.release).toBe(R1);
  });

  it("follows a choice of none, and back again when the tags are put back", () => {
    choose(before, null);
    follow.followRetags(library(after));
    expect(chosenFor(after)).toMatchObject({ release: null, chosen: true });
    follow.followRetags(library(before));
    expect(chosenFor(before)).toMatchObject({ release: null, chosen: true });
    expect(store.allChoices()).toHaveLength(1);
  });

  it("is kept in the file under the new name alone", async () => {
    choose(before);
    follow.followRetags(library(after));
    const saved = JSON.parse(readFileSync(file(), "utf8")) as Record<string, unknown>;
    expect(Object.keys(saved)).toEqual([after.album.copy.key]);
    vi.resetModules();
    const again = await import("../data/albumMatches");
    expect(again.matchOf(after.album.copy)?.lengths).toEqual([...FIVE].sort((a, b) => a - b));
  });
});

describe("what a choice never follows", () => {
  it("another album while its own is still there", () => {
    choose(before);
    expect(follow.followRetags(library(before, after))).toBe(0);
    expect(chosenFor(before)?.release).toBe(R1);
    expect(chosenFor(after)).toBeUndefined();
  });

  it("an album of the same length as a whole whose tracks differ, or of another format", () => {
    choose(before);
    const total = albumOf("Paper Lantern", "Slow Weather", [211, 177, 254, 243, 199]);
    expect(total.album.copy.secs).toBe(before.album.copy.secs);
    expect(follow.followRetags(library(total))).toBe(0);
    const hires = albumOf("Paper Lantern", "Slow Weather");
    hires.album.copy = {
      ...hires.album.copy,
      key: hires.album.copy.key.replace(/\|\|$/, "|96000|24"),
    };
    expect(follow.followRetags(library(hires))).toBe(0);
    expect(store.allChoices()).toHaveLength(1);
  });

  it("two copies that fit alike, or one with a choice of its own", () => {
    choose(before);
    const other = albumOf("Paper Lantern", "Slow Weather (2)");
    expect(follow.followRetags(library(after, other))).toBe(0);
    choose(after, R2, 2);
    expect(follow.followRetags(library(after))).toBe(0);
    expect(chosenFor(after)?.release).toBe(R2);
  });

  it("a single renamed whole: one length says too little, unless the artist or title stands", () => {
    choose(albumOf("Paper Lantern", "Kettle", [201]));
    expect(follow.followRetags(library(albumOf("Someone Else", "Another Song", [201])))).toBe(0);
    const same = albumOf("Paper Lantern", "The Kettle", [202]);
    expect(follow.followRetags(library(same))).toBe(1);
    expect(chosenFor(same)?.release).toBe(R1);
  });

  it("anything, with a track's length unknown", () => {
    const unknown = albumOf("Paper Lantern", "Slow Wether", [201, null, 254, 243, 199]);
    choose(unknown);
    expect(follow.followRetags(library(after))).toBe(0);
  });
});

describe("a choice made before its lengths were kept", () => {
  it("learns them while its album is there, so a later retag finds it", async () => {
    writeFileSync(
      file(),
      JSON.stringify({
        [before.album.copy.key]: { release: R1, how: "chosen", at: 1, chosen: true },
      }),
    );
    vi.resetModules();
    store = await import("../data/albumMatches");
    follow = await import("./choiceFollows");
    expect(follow.followRetags(library(before))).toBe(0);
    expect(chosenFor(before)?.lengths).toEqual([187, 199, 201, 243, 254]);
    expect(follow.followRetags(library(after))).toBe(1);
    expect(chosenFor(after)?.release).toBe(R1);
  });
});
