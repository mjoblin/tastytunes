import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/model";
import {
  mergeAlbumMatches,
  mergeArrivals,
  mergeArtistChoices,
  mergeFavorites,
  mergePlaylists,
  mergeSettings,
  mergeYear,
  settingsForBackup,
  THIS_COMPUTERS,
} from "./backupMerge";

const station = (name: string, addedAt: number) => ({
  kind: "station",
  name,
  url: `http://radio.test/${name}`,
  addedAt,
});
const track = (title: string) => ({ title, artist: "Harbor Lights", album: "Tides" });
const list = (id: string, name: string, titles: string[], updatedAt: number) => ({
  id,
  name,
  createdAt: 1,
  updatedAt,
  items: titles.map(track),
});

describe("favorites", () => {
  it("add the backup's that aren't here, newest first, and again changes nothing", () => {
    const here = [station("a", 30), station("b", 10)];
    const back = [station("c", 20), station("b", 10)];
    const once = mergeFavorites(here, back) as { name: string }[];
    expect(once.map((f) => f.name)).toEqual(["a", "c", "b"]);
    expect(mergeFavorites(once, back)).toBe(once);
  });
  it("keep a row and a wrapper this version doesn't read", () => {
    const later = { kind: "mood", feel: "calm" };
    expect(mergeFavorites([], { by: "later", items: [later] })).toEqual({
      by: "later",
      items: [later],
    });
    expect(mergeFavorites({ by: "here", items: [later] }, [station("a", 1), later])).toEqual({
      by: "here",
      items: [station("a", 1), later],
    });
  });
});

describe("playlists", () => {
  it("come back when they aren't here, and are left alone when they are the same", () => {
    const here = [list("1", "Mix", ["One"], 5)];
    expect(mergePlaylists(here, [list("1", "Mix", ["One"], 3)])).toBe(here);
    expect(mergePlaylists(here, [list("2", "Night", ["Two"], 3)])).toHaveLength(2);
  });
  it("keep an edit made since, with the backup's beside it once", () => {
    const here = [list("1", "Mix", ["One", "New"], 9)];
    const back = [list("1", "Mix", ["One", "Two"], 3)];
    const once = mergePlaylists(here, back) as ReturnType<typeof list>[];
    expect(once.map((p) => [p.name, p.items.length])).toEqual([
      ["Mix", 2],
      ["Mix (backup)", 2],
    ]);
    expect(once[0]).toBe(here[0]);
    expect(new Set(once.map((p) => p.id)).size).toBe(2);
    expect(mergePlaylists(once, back)).toBe(once);
  });
  it("take the backup's edit when it is the later one", () => {
    const back = [list("1", "Mix", ["One", "Two"], 9)];
    expect(mergePlaylists([list("1", "Mix", ["One"], 3)], back)).toEqual(back);
  });
});

describe("what was chosen", () => {
  it("is the later choice of an artist's picture, and one that isn't here", () => {
    const here = { "nick cave": { kind: "image", url: "https://a.test/1.jpg", at: 5 } };
    const old = { "nick cave": { kind: "image", url: "https://a.test/2.jpg", at: 3 } };
    const late = { "nick cave": { kind: "image", url: "https://a.test/2.jpg", at: 8 } };
    expect(mergeArtistChoices(here, old)).toEqual(here);
    expect(mergeArtistChoices(here, late)).toEqual(late);
    expect(mergeArtistChoices({}, late)).toEqual(late);
  });
  it("stands over a match nobody chose, for the copy of that length alone", () => {
    const key = "band|record|10|44100|16";
    const match = (release: string, at: number, secs: number, chosen?: true) => ({
      release,
      how: chosen ? "chosen" : "tags",
      at,
      secs,
      ...(chosen ? { chosen } : {}),
    });
    const picked = match("r2", 3, 2400, true);
    expect(mergeAlbumMatches({ [key]: match("r1", 9, 2401) }, { [key]: picked })).toEqual({
      [key]: picked,
    });
    const other = match("r1", 9, 1200);
    expect(mergeAlbumMatches({ [key]: other }, { [key]: picked })).toEqual({
      [key]: [other, picked],
    });
    const mine = match("r3", 9, 2400, true);
    expect(mergeAlbumMatches({ [key]: mine }, { [key]: picked })).toEqual({ [key]: mine });
    const later = { release: "r9", why: "a later version's" };
    expect(mergeAlbumMatches({ [key]: later }, { [key]: picked })).toEqual({ [key]: later });
  });
});

describe("when albums arrived", () => {
  it("is the day known on either side, the earlier of two", () => {
    const here = { s: { since: 50, keys: { a: 0, b: 90, c: 70, d: 60 } } };
    const back = {
      s: { since: 20, keys: { a: 40, b: 0, c: 30, e: 10 } },
      t: { since: 1, keys: {} },
    };
    expect(mergeArrivals(here, back)).toEqual({
      s: { since: 20, keys: { a: 40, b: 90, c: 30, d: 60, e: 10 } },
      t: { since: 1, keys: {} },
    });
  });
});

describe("settings", () => {
  const defaults = DEFAULT_SETTINGS as unknown as Record<string, unknown>;
  it("go back to the backup's, but for this computer's own", () => {
    const here = { ...defaults, theme: "dark", lastHost: "10.0.0.2", later: 1 };
    const mcp = { ...DEFAULT_SETTINGS.mcp, enabled: true, token: "t" };
    const out = mergeSettings(here, { theme: "light", lastHost: "10.9.9.9", mcp, lbToken: "x" });
    expect(out).toMatchObject({ theme: "light", lastHost: "10.0.0.2", later: 1 });
    expect(out.mcp).toEqual(DEFAULT_SETTINGS.mcp);
    expect(out).not.toHaveProperty("lbToken");
  });
  it("leave this computer's own and any token out of a backup", () => {
    const out = settingsForBackup({ ...defaults, lbToken: "x" });
    for (const key of [...THIS_COMPUTERS, "lbToken"]) expect(out).not.toHaveProperty(key);
    expect(out).toHaveProperty("schedules");
  });
  it("never raise the volume limit", () => {
    const limit = (a: number | null, b: number | null) =>
      mergeSettings({ volumeLimitPercent: a }, { volumeLimitPercent: b }).volumeLimitPercent;
    expect([
      limit(40, 60),
      limit(60, 40),
      limit(40, null),
      limit(null, 60),
      limit(null, null),
    ]).toEqual([40, 40, 40, 60, null]);
  });
  it("keep both sides' schedules, EQ presets and preset levels, the backup's of one on both", () => {
    const out = mergeSettings(
      {
        schedules: [{ id: "a", time: "06:00" }, { id: "b" }],
        eqPresets: [{ name: "Warm", gains: [1] }],
        presetVolumes: { "s:1": 20, "s:2": 30 },
        presetVolumeNames: { "s:1": "Mine", "s:2": "Two" },
      },
      {
        schedules: [{ id: "a", time: "07:00" }, { id: "c" }],
        eqPresets: [{ name: "Warm", gains: [2] }],
        presetVolumes: { "s:1": 25 },
        presetVolumeNames: {},
      },
    );
    expect(out).toEqual({
      schedules: [{ id: "a", time: "07:00" }, { id: "b" }, { id: "c" }],
      eqPresets: [{ name: "Warm", gains: [2] }],
      presetVolumes: { "s:1": 25, "s:2": 30 },
      // a level whose preset the backup didn't name isn't given the name kept here for another
      presetVolumeNames: { "s:2": "Two" },
    });
  });
});

describe("a year of the listening record", () => {
  const play = (title: string, at: number, playedSeconds = 200, more = {}) =>
    JSON.stringify({ v: 1, at, kind: "play", streamer: "u", title, playedSeconds, ...more });
  it("takes the lines that aren't here, in the order they were played", () => {
    const here = `${play("One", 1_000_000)}\n{"torn\n${play("Three", 3_000_000)}\n`;
    const back = `${play("One", 1_000_000)}\n${play("Two", 2_000_000)}\n{"torn too`;
    expect(mergeYear(here, back)).toEqual({
      file: `${play("One", 1_000_000)}\n{"torn\n${play("Two", 2_000_000)}\n${play("Three", 3_000_000)}\n`,
      added: 1,
    });
    expect(mergeYear(here, here)).toBeNull();
    expect(mergeYear("", back)?.added).toBe(2);
  });
  it("counts one listen kept by two computers once, and a track played again twice", () => {
    const here = play("One", 1_000_000);
    expect(mergeYear(here, play("One", 1_020_000, 180))).toBeNull();
    expect(mergeYear(here, play("One", 1_200_000))?.added).toBe(1);
    expect(mergeYear(here, play("One", 1_020_000, 180, { streamer: "v" }))?.added).toBe(1);
  });
  it("keeps a later version's line", () => {
    const later = JSON.stringify({ v: 9, at: 5, kind: "dance" });
    expect(mergeYear("", later)?.file).toBe(`${later}\n`);
  });
});

describe("what a later version may have written", () => {
  it("a list in a wrapper stays in one, this computer's before the backup's", () => {
    const [a, b] = [station("A", 1), station("B", 2)];
    const wrapped = (...items: unknown[]) => ({ v: 2, items });
    expect(mergeFavorites([a], wrapped(b))).toEqual([b, a]);
    expect(mergeFavorites({ mine: true, items: [a] }, [b])).toEqual({ mine: true, items: [b, a] });
    expect(mergeFavorites([], wrapped(b))).toEqual(wrapped(b));
    expect(mergeFavorites(undefined, [b])).toEqual([b]);
    expect(mergeFavorites([a], { items: "none" })).toEqual([a]);
  });

  it("a playlist this version can't read comes back once, as it is", () => {
    const odd = [{ id: 7, name: "By number" }, "a word", null];
    const once = mergePlaylists([], odd) as unknown[];
    expect(once).toEqual(odd);
    expect(mergePlaylists(once, odd)).toBe(once);
  });

  it("a setting that is a list here and not there is the backup's, and no error", () => {
    const out = mergeSettings({ schedules: [{ id: "a" }], presetVolumes: 5 }, { schedules: [] });
    expect(out).toMatchObject({ schedules: [{ id: "a" }], presetVolumes: 5 });
    expect(mergeSettings({ presetVolumes: 5 }, { presetVolumes: { "s:1": 2 } })).toMatchObject({
      presetVolumes: { "s:1": 2 },
    });
  });
});

describe("a station's announced song, which has no length", () => {
  const song = (at: number, more = {}) =>
    JSON.stringify({ v: 1, at, kind: "radio-track", title: "One", station: "Jazz FM", ...more });
  it("is one within a minute, and another after it", () => {
    expect(mergeYear(song(1_000_000), song(1_059_000))).toBeNull();
    expect(mergeYear(song(1_000_000), song(1_061_000))?.added).toBe(1);
    expect(mergeYear(song(1_000_000), song(1_001_000, { station: "Other FM" }))?.added).toBe(1);
  });
  it("beside one with a length is told by whether they overlap", () => {
    const long = song(1_000_000, { playedSeconds: 200 });
    expect(mergeYear(long, song(1_100_000))?.added).toBe(1);
    expect(mergeYear(long, song(1_100_000, { playedSeconds: 200 }))).toBeNull();
  });
});
