import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Favorite } from "@shared/model";

const root = (): string => app.getPath("userData");
const at = (...p: string[]): string => join(root(), ...p);
const read = (...p: string[]): unknown => JSON.parse(readFileSync(at(...p), "utf-8"));

/** The stores as a launch on another computer has them: no files, nothing read yet. */
async function computer(files: Record<string, unknown> = {}) {
  for (const f of existsSync(root()) ? readdirSync(root()) : [])
    rmSync(at(f), { recursive: true, force: true });
  mkdirSync(root(), { recursive: true });
  for (const [name, v] of Object.entries(files)) writeFileSync(at(name), JSON.stringify(v));
  vi.resetModules();
  return {
    backup: await import("./backup"),
    favorites: await import("./favorites"),
    playlists: await import("./playlists"),
    choices: await import("./artistChoices"),
    matches: await import("./albumMatches"),
    arrivals: await import("./albumArrivals"),
    persist: await import("./persist"),
    record: (await import("./listeningRecord")).listeningRecord,
  };
}
type Computer = Awaited<ReturnType<typeof computer>>;

const station = (name: string, addedAt: number): Favorite =>
  ({ kind: "station", name, url: `http://radio.test/${name}`, addedAt }) as unknown as Favorite;
const play = (title: string, when: number): string =>
  JSON.stringify({ v: 1, at: when, kind: "play", title, playedSeconds: 200, duration: 200 });
const NEW_YEARS_EVE = new Date(2025, 11, 31, 12).getTime();
const copy = { key: "band|record|10|44100|16", secs: 2400, tracks: 10 };
const release = "46000000-0000-4000-8000-000000000001";

/** A computer with one of everything a backup holds, and what it mustn't. */
async function lived(): Promise<Computer & { picture: string }> {
  const c = await computer({
    "settings.json": {
      theme: "light",
      lastHost: "10.0.0.5",
      lbToken: "a-saved-token",
      volumeLimitPercent: 70,
      eqPresets: [{ name: "Warm", gains: [1, 2] }],
      aLaterSetting: { kept: true },
    },
    "secrets.json": { fanartKey: "a-saved-key" },
  });
  c.favorites.addFavorite(station("Lounge", 5));
  c.playlists.createPlaylist("Evening", []);
  const picture = c.choices.keepAsItCame(Buffer.from("<svg/>"), "image/svg+xml") as string;
  c.choices.setChoice("Band", { kind: "file", file: picture });
  c.matches.setMatch(copy, { release, how: "chosen", at: 5, chosen: true });
  writeFileSync(at("album-arrivals.json"), JSON.stringify({ s: { since: 1, keys: { a: 7 } } }));
  mkdirSync(at("history"), { recursive: true });
  writeFileSync(at("history", "2025.jsonl"), `${play("One", NEW_YEARS_EVE)}\n`);
  return { ...c, picture };
}

const saved = async (c: Computer): Promise<string> =>
  JSON.stringify(await c.backup.makeBackup("0.0.1"));

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a backup", () => {
  it("holds a person's own things, and no key, token or address", async () => {
    const text = await saved(await lived());
    expect(text).not.toMatch(/a-saved-token|a-saved-key|10\.0\.0\.5/);
    const { readBackup, summaryOf } = await import("./backup");
    const b = readBackup(text);
    if (typeof b === "string") throw new Error(b);
    expect(summaryOf(b)).toMatchObject({ playlists: 1, favorites: 1, plays: 1 });
  });

  it("comes back whole on another computer, read at once", async () => {
    const was = await lived();
    const text = await saved(was);
    const c = await computer({ "settings.json": { lastHost: "10.0.0.9" } });
    expect(c.persist.getSettings().theme).not.toBe("light");
    expect(c.favorites.getFavorites()).toEqual([]);
    c.backup.restoreBackup(c.backup.readBackup(text) as never);
    expect(c.persist.getSettings()).toMatchObject({
      theme: "light",
      lastHost: "10.0.0.9",
      volumeLimitPercent: 70,
      eqPresets: [{ name: "Warm", gains: [1, 2] }],
      aLaterSetting: { kept: true },
    });
    expect(c.favorites.getFavorites()).toMatchObject([{ name: "Lounge" }]);
    expect(c.playlists.getPlaylists()).toMatchObject([{ name: "Evening" }]);
    expect(c.choices.choiceOf("Band")).toMatchObject({ kind: "file", file: was.picture });
    expect(readFileSync(at("artist-pictures", was.picture), "utf-8")).toBe("<svg/>");
    expect(c.matches.matchOf(copy)).toMatchObject({ release, chosen: true });
    expect(c.arrivals.arrivalsOf("s")).toEqual({ a: 7 });
    expect((await c.record.stats()).events).toBe(1);
    expect(existsSync(at("secrets.json"))).toBe(false);
  });

  it("adds to what is here, keeps the files as they were, and changes nothing run again", async () => {
    const text = await saved(await lived());
    const c = await computer();
    c.favorites.addFavorite(station("Kitchen", 9));
    mkdirSync(at("history"), { recursive: true });
    writeFileSync(at("history", "2025.jsonl"), `${play("Two", NEW_YEARS_EVE + 600_000)}\n`);
    const b = c.backup.readBackup(text) as never;
    c.backup.restoreBackup(b, new Date(2026, 0, 1));
    const names = (): string[] =>
      c.favorites.getFavorites().map((f) => (f as { name: string }).name);
    expect(names()).toEqual(["Kitchen", "Lounge"]);
    const titles = (): unknown[] =>
      c.record.readYear(2025).events.map((e) => (e as { title: string }).title);
    expect(titles()).toEqual(["One", "Two"]);
    expect(read("before-restore", "2026-01-01T00-00-00", "favorites.json")).toMatchObject([
      { name: "Kitchen" },
    ]);
    for (const day of [2, 3, 4]) c.backup.restoreBackup(b, new Date(2026, 0, day));
    expect(names()).toEqual(["Kitchen", "Lounge"]);
    expect(titles()).toEqual(["One", "Two"]);
    expect(readdirSync(at("before-restore"))).toHaveLength(3);
  });

  it("touches nothing when the files here can't be kept first", async () => {
    const text = await saved(await lived());
    const c = await computer();
    // a folder where a file goes can't be copied
    mkdirSync(at("playlists.json"));
    expect(() => c.backup.restoreBackup(c.backup.readBackup(text) as never)).toThrow();
    expect(c.favorites.getFavorites()).toEqual([]);
    expect(c.persist.getSettings().theme).not.toBe("light");
  });

  it("restores the rest when a part can't be, and says which", async () => {
    const text = await saved(await lived());
    const c = await computer({ "artist-pictures": "a file where the folder goes" });
    expect(() => c.backup.restoreBackup(c.backup.readBackup(text) as never)).toThrow(/pictures/);
    expect(c.favorites.getFavorites()).toHaveLength(1);
    expect(c.persist.getSettings().theme).toBe("light");
  });

  it("writes a picture only under the name its own bytes make", async () => {
    const c = await computer();
    const evil = {
      ...(JSON.parse(await saved(c)) as object),
      pictures: {
        "../settings.json": "e30=",
        "0123456789abcdef01234567.png": "e30=",
      },
    };
    c.backup.restoreBackup(c.backup.readBackup(JSON.stringify(evil)) as never);
    expect(existsSync(at("artist-pictures"))).toBe(false);
  });

  it("is told from another file, and from a later version's", async () => {
    const { readBackup } = (await computer()).backup;
    expect(readBackup("not json")).toBe("not-a-backup");
    expect(readBackup("[]")).toBe("not-a-backup");
    expect(readBackup('{"format":"tastytunes.export/1"}')).toBe("not-a-backup");
    expect(readBackup('{"format":"tastytunes.backup/2"}')).toBe("later");
    expect(readBackup('{"format":"tastytunes.backup/1"}')).toMatchObject({
      files: {},
      history: {},
    });
  });

  it("is read as far as each part of it is what it should be", async () => {
    const { readBackup, summaryOf } = (await computer()).backup;
    const odd = {
      format: "tastytunes.backup/1",
      app: 5,
      made: ["today"],
      files: "none",
      pictures: { "a.png": "e30=", "b.png": 7 },
      history: { "2025": "one\n\n  \ntwo\n", "2026": null },
    };
    const b = readBackup(`\uFEFF${JSON.stringify(odd)}`) as Exclude<
      ReturnType<typeof readBackup>,
      string
    >;
    expect(b).toEqual({
      format: "tastytunes.backup/1",
      app: "",
      made: "",
      files: {},
      pictures: { "a.png": "e30=" },
      history: { "2025": "one\n\n  \ntwo\n" },
    });
    expect(summaryOf(b)).toEqual({ made: 0, playlists: 0, favorites: 0, plays: 2 });
    const made = "2026-01-02T03:04:05.000Z";
    const files = { "favorites.json": [1, 2], "playlists.json": { items: [1] } };
    expect(summaryOf({ ...b, made, files })).toEqual({
      made: Date.parse(made),
      playlists: 1,
      favorites: 2,
      plays: 2,
    });
    expect(readBackup('{"format":5}')).toBe("not-a-backup");
    expect(readBackup('{"files":{}}')).toBe("not-a-backup");
  });

  it("restored again and again keeps the files as they were from the last few times", async () => {
    const c = await lived();
    const b = c.backup.readBackup(await saved(c)) as never;
    for (let day = 1; day <= 9; day++) c.backup.restoreBackup(b, new Date(2026, 0, day));
    const held = readdirSync(at("before-restore")).sort();
    expect(held.length).toBeLessThan(9);
    expect(held.length).toBeGreaterThan(1);
    expect(held.at(-1)).toContain("2026-01-09");
    expect(existsSync(at("before-restore", held.at(-1)!, "favorites.json"))).toBe(true);
    expect(existsSync(at("before-restore", held.at(-1)!, "history", "2025.jsonl"))).toBe(true);
  });
});
