import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MISS_LIFE_MS, missStands } from "./missLife";

// A single played on its release day, before MusicBrainz lists it: the album search finds nothing,
// and that miss now lives MISS_LIFE_MS, as a radio song's does, rather than for good.

const RG = "5d1a2c0e-0000-4000-8000-0000000000aa";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
let asked: string[] = [];
/** Whether MusicBrainz lists the album yet. */
let listed = false;
/** Whether the archive has its cover yet. */
let covered = false;

const searches = (): number => asked.filter((u) => u.includes("/ws/2/release-group?")).length;
const archiveAsks = (): number => asked.filter((u) => u.includes("/front-500")).length;

function answer(url: string): Response {
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  if (url.includes("/ws/2/release-group?"))
    return json(200, {
      "release-groups": listed
        ? [
            {
              id: RG,
              title: "New Single",
              score: 100,
              "primary-type": "Single",
              "artist-credit": [{ name: "Fresh Band", artist: { name: "Fresh Band" } }],
            },
          ]
        : [],
    });
  if (url.includes(`/ws/2/release-group/${RG}`)) return json(200, { relations: [], releases: [] });
  if (url.endsWith(`/release-group/${RG}/front-500`))
    return covered
      ? new Response(PNG, { status: 200, headers: { "content-type": "image/png" } })
      : json(404, {});
  return json(404, {});
}

const cacheDir = (): string => join(app.getPath("userData"), "cache");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  for (const f of ["album.json", "coverart.json", "coverart-index.json"])
    rmSync(join(cacheDir(), f), { force: true });
  rmSync(join(cacheDir(), "coverart"), { recursive: true, force: true });
  asked = [];
  listed = false;
  covered = false;
  vi.stubGlobal("fetch", (url: string | URL) => {
    asked.push(String(url));
    return Promise.resolve(answer(String(url)));
  });
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settle<T>(p: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return p;
}

describe("a name-searched miss", () => {
  it("stands within its life and is asked again after it, an album MusicBrainz lists late found then", async () => {
    const { fetchAlbumInfo } = await import("./albumInfo");
    expect(await settle(fetchAlbumInfo("Fresh Band", "New Single - Single"))).toBeNull();
    vi.setSystemTime(Date.now() + MISS_LIFE_MS - 60_000);
    expect(await settle(fetchAlbumInfo("Fresh Band", "New Single - Single"))).toBeNull();
    expect(searches()).toBe(1);
    listed = true;
    vi.setSystemTime(Date.now() + 120_000);
    const a = await settle(fetchAlbumInfo("Fresh Band", "New Single - Single"));
    expect(a?.musicbrainzUrl).toBe(`https://musicbrainz.org/release-group/${RG}`);
    expect(searches()).toBe(2);
  });

  it("kept before misses had a date is asked again", async () => {
    mkdirSync(cacheDir(), { recursive: true });
    writeFileSync(
      join(cacheDir(), "album.json"),
      JSON.stringify({
        version: 1,
        entries: [["fresh band|new single", { v: null, at: Date.now() }]],
      }),
    );
    const { fetchAlbumInfo, albumInfoKnown } = await import("./albumInfo");
    expect(albumInfoKnown("Fresh Band", "New Single")).toBe(false);
    await settle(fetchAlbumInfo("Fresh Band", "New Single"));
    expect(searches()).toBe(1);
  });

  it("of an album's cover stands within its life and is asked again after it", async () => {
    listed = true;
    const { fetchCoverArt, coverArtSettled } = await import("./coverArt");
    expect(await settle(fetchCoverArt("Fresh Band", "New Single"))).toBeNull();
    expect(coverArtSettled("Fresh Band", "New Single")).toBe(true);
    expect(archiveAsks()).toBe(1);
    covered = true;
    vi.setSystemTime(Date.now() + MISS_LIFE_MS + 60_000);
    expect(coverArtSettled("Fresh Band", "New Single")).toBe(false);
    const cover = await settle(fetchCoverArt("Fresh Band", "New Single"));
    expect(cover).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    expect(archiveAsks()).toBe(2);
  });

  it("is read by one rule: dated and within its life", () => {
    const now = Date.now();
    expect(missStands(now - 1000, now)).toBe(true);
    expect(missStands(now - MISS_LIFE_MS - 1, now)).toBe(false);
    expect(missStands(0, now)).toBe(false);
    expect(missStands(undefined, now)).toBe(false);
  });
});
