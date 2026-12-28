import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LyricsQuery } from "@shared/model";
import { MISS_LIFE_MS } from "./missLife";

// LRCLIB stood in for: /get answers for the exact names, /search with every record whose title holds
// the words, in no useful order.
interface Rec {
  trackName: string;
  artistName: string;
  duration: number;
  plainLyrics: string | null;
  syncedLyrics: string | null;
  instrumental: boolean;
}
let exact: Rec | null = null;
let list: Rec[] = [];
let asked: string[] = [];
/** What /search answers for one title alone. */
let byTitle: Record<string, Rec[]> = {};
vi.mock("../netlog", () => ({
  USER_AGENT: "test",
  loggedFetch: (_service: string, url: string) => {
    asked.push(url);
    const named = new URL(url).searchParams.get("track_name") ?? "";
    const body = url.includes("/search?") ? (byTitle[named] ?? list) : exact;
    return Promise.resolve(
      new Response(JSON.stringify(body ?? {}), { status: body == null ? 404 : 200 }),
    );
  },
}));

const rec = (trackName: string, duration: number, synced: boolean, artistName = "A Band"): Rec => ({
  trackName,
  artistName,
  duration,
  plainLyrics: `the words of ${trackName}`,
  syncedLyrics: synced ? `[00:01.00] the words of ${trackName}` : null,
  instrumental: false,
});
const song = (title: string, duration: number | null = 200, artist = "A Band"): LyricsQuery => ({
  artist,
  title,
  album: null,
  duration,
});
const cacheDir = (): string => join(app.getPath("userData"), "cache");

let lyrics: typeof import("./lyrics");
beforeEach(async () => {
  byTitle = {};
  rmSync(cacheDir(), { recursive: true, force: true });
  exact = null;
  list = [];
  asked = [];
  vi.resetModules();
  lyrics = await import("./lyrics");
});

describe("a song's lyrics", () => {
  it("are its own plain ones, never another song's timed ones near its length", async () => {
    exact = rec("Home", 200, false);
    list = [rec("Coming Home", 201, true), exact];
    expect(await lyrics.fetchLyrics(song("Home"))).toMatchObject({
      plain: "the words of Home",
      synced: null,
    });
  });

  it("are none when only other songs hold its words, whatever their length", async () => {
    list = [rec("Coming Home", 200, true), rec("Home Again", 331, true)];
    expect(await lyrics.fetchLyrics(song("Home"))).toBeNull();
    expect(await lyrics.fetchLyrics(song("Home", null))).toBeNull();
  });

  it("are the timed ones of the same recording under another version's name", async () => {
    exact = rec("Home", 200, false);
    list = [rec("Coming Home", 200, true), rec("Home (Remastered 2009)", 203, true)];
    expect(await lyrics.fetchLyrics(song("Home"))).toMatchObject({
      synced: "[00:01.00] the words of Home (Remastered 2009)",
    });
  });

  it("are found by the song's own name where its remaster's note finds nothing", async () => {
    byTitle = { "Home - 2015 Remaster": [], Home: [rec("Home", 201, true)] };
    const got = await lyrics.fetchLyrics(song("Home - 2015 Remaster"));
    expect(got).toMatchObject({ synced: "[00:01.00] the words of Home" });
    asked = [];
    // a live take's words are never asked for by the studio song's name
    expect(await lyrics.fetchLyrics(song("Home - Live at the Hall"))).toBeNull();
    expect(asked.filter((u) => u.includes("/search?"))).toHaveLength(1);
  });

  it("are the words alone of a version of another length", async () => {
    list = [rec("Coming Home", 260, true), rec("Home (Live)", 320, true)];
    expect(await lyrics.fetchLyrics(song("Home"))).toMatchObject({
      plain: "the words of Home (Live)",
      synced: null,
    });
  });

  it("are a record's whose names can't settle it only when its length agrees", async () => {
    list = [rec("Gruppa Krovi", 203, true, "Kino")];
    expect(await lyrics.fetchLyrics(song("Gruppa Krovi", 200, "Кино"))).toMatchObject({
      plain: "the words of Gruppa Krovi",
    });
    expect(await lyrics.fetchLyrics(song("Gruppa Krovi", 290, "Кино"))).toBeNull();
  });

  it("kept before the names were compared are asked for again", async () => {
    mkdirSync(cacheDir(), { recursive: true });
    const wrong = { plain: "the words of Coming Home", synced: null, instrumental: false };
    writeFileSync(
      join(cacheDir(), "lyrics2.json"),
      JSON.stringify({
        version: 1,
        entries: [["a band|home||200", { v: wrong, at: Date.now() }]],
      }),
    );
    exact = rec("Home", 200, true);
    expect(await lyrics.fetchLyrics(song("Home"))).toMatchObject({ plain: "the words of Home" });
  });

  it("found nowhere are asked for again a few days later, a new song's words arriving after it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      expect(await lyrics.fetchLyrics(song("Home"))).toBeNull();
      const asks = asked.length;
      expect(await lyrics.fetchLyrics(song("Home"))).toBeNull();
      expect(lyrics.cachedLyrics(song("Home"))).toBeNull();
      expect(asked).toHaveLength(asks);
      exact = rec("Home", 200, true);
      vi.setSystemTime(Date.now() + MISS_LIFE_MS + 60_000);
      expect(lyrics.cachedLyrics(song("Home"))).toBeUndefined();
      expect(await lyrics.fetchLyrics(song("Home"))).toMatchObject({ plain: "the words of Home" });
    } finally {
      vi.useRealTimers();
    }
  });
});
