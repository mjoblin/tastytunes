import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// An album credited to several artists, as AirPlay sends it ("NURKO & Dia Frampton"), while
// MusicBrainz credits the record its own way ("NURKO feat. Dia Frampton"): the whole credit finds
// nothing, and the lead artist's search finds it, strictly (lookups/albumInfo byLead).

const SINGLE = "5d1a2c0e-0000-4000-8000-000000000001";
const REMIXES = "5d1a2c0e-0000-4000-8000-000000000002";
const OTHERS = "5d1a2c0e-0000-4000-8000-000000000003";

const nurko = { name: "NURKO", artist: { name: "NURKO" } };
/** The lead artist's search as MusicBrainz answers it: the remix record scores above the single. */
const NURKO_FAITH = [
  {
    id: REMIXES,
    title: "Faith (The Remixes)",
    score: 100,
    "primary-type": "EP",
    "first-release-date": "2020-07-24",
    "artist-credit": [nurko],
  },
  {
    id: SINGLE,
    title: "Faith",
    score: 87,
    "primary-type": "Single",
    "first-release-date": "2020-03-04",
    "artist-credit": [
      { ...nurko, joinphrase: " feat. " },
      { name: "Dia Frampton", artist: { name: "Dia Frampton" } },
    ],
  },
];

let asked: string[] = [];
let leadGroups: unknown[] = NURKO_FAITH;
let leadStatus = 200;
/** How MusicBrainz answers a search by the whole credit (500: it doesn't). */
let wholeStatus = 200;
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** The artist a release-group search asked for, as written in its query. */
const searchedArtist = (url: string): string | null => {
  const q = new URL(url).searchParams.get("query") ?? "";
  return /artist:"([^"]*)"/.exec(q)?.[1] ?? null;
};
const searches = (): Array<string | null> =>
  asked.filter((u) => u.includes("/ws/2/release-group?")).map(searchedArtist);

function answer(url: string): Response {
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  if (url.includes("/ws/2/release-group?")) {
    const artist = searchedArtist(url);
    if (artist === "NURKO") return json(leadStatus, { "release-groups": leadGroups });
    return json(wholeStatus, { "release-groups": [] });
  }
  if (url.includes("/ws/2/release-group/")) return json(200, { relations: [], releases: [] });
  if (url.endsWith(`/release-group/${SINGLE}/front-500`))
    return new Response(PNG, { status: 200, headers: { "content-type": "image/png" } });
  return json(404, {});
}

const cacheDir = (): string => join(app.getPath("userData"), "cache");
function seed(file: string, key: string, value: unknown): void {
  mkdirSync(cacheDir(), { recursive: true });
  writeFileSync(
    join(cacheDir(), file),
    // a miss kept dated, as DiskCache keeps one (lookups/missLife)
    JSON.stringify({
      version: 1,
      entries: [[key, { v: value, at: Date.now(), ...(value === null ? { m: Date.now() } : {}) }]],
    }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  for (const f of ["album.json", "coverart.json"]) rmSync(join(cacheDir(), f), { force: true });
  asked = [];
  leadGroups = NURKO_FAITH;
  leadStatus = 200;
  wholeStatus = 200;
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

describe("an album credited to several artists", () => {
  it("is found by its lead artist when the whole credit finds nothing, by its own title and never a remix record's", async () => {
    const { fetchAlbumInfo } = await import("./albumInfo");
    const a = await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"));
    expect(searches()).toEqual(["NURKO & Dia Frampton", "NURKO"]);
    expect(a?.musicbrainzUrl).toBe(`https://musicbrainz.org/release-group/${SINGLE}`);
    expect(a?.type).toBe("Single");
    // kept: a second look asks nothing
    await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"));
    expect(searches()).toHaveLength(2);
  });

  it("never takes another artist's record of the same title", async () => {
    leadGroups = [
      {
        id: OTHERS,
        title: "Faith",
        score: 95,
        "primary-type": "Album",
        "artist-credit": [{ name: "Another Artist", artist: { name: "Another Artist" } }],
      },
    ];
    const { fetchAlbumInfo } = await import("./albumInfo");
    expect(await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"))).toBeNull();
    // a settled none: asked once
    await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"));
    expect(searches()).toEqual(["NURKO & Dia Frampton", "NURKO"]);
  });

  it("asks again a miss kept before its lead artist was asked, and the archive's cover with it", async () => {
    seed("album.json", "nurko & dia frampton|faith", null);
    seed("coverart.json", "nurko & dia frampton|faith", null);
    const { fetchCoverArt } = await import("./coverArt");
    const cover = await settle(fetchCoverArt("NURKO & Dia Frampton", "Faith - Single"));
    expect(cover).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    // the whole credit's miss is held, so only the lead is searched
    expect(searches()).toEqual(["NURKO"]);
  });

  it("keeps no answer when the lead artist's search goes unanswered, and asks it again", async () => {
    leadStatus = 500;
    const { fetchAlbumInfo, albumInfoKnown } = await import("./albumInfo");
    // unanswered, never nothing on record
    expect(await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"))).toBeUndefined();
    expect(albumInfoKnown("NURKO & Dia Frampton", "Faith - Single")).toBe(false);
    leadStatus = 200;
    const a = await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"));
    expect(a?.musicbrainzUrl).toBe(`https://musicbrainz.org/release-group/${SINGLE}`);
    expect(searches()).toEqual(["NURKO & Dia Frampton", "NURKO", "NURKO"]);
  });

  it("stands on its lead artist's album already found when the whole credit goes unanswered, its cover too", async () => {
    const { fetchAlbumInfo } = await import("./albumInfo");
    // one track found the album by its lead
    await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"));
    expect(searches()).toEqual(["NURKO & Dia Frampton", "NURKO"]);
    // another track of it names another guest, while MusicBrainz is busy
    wholeStatus = 500;
    const { fetchCoverArt } = await import("./coverArt");
    const cover = await settle(fetchCoverArt("NURKO, Kiki & Dia Frampton", "Faith - Single"));
    expect(cover).toBe(`data:image/png;base64,${PNG.toString("base64")}`);
    // the whole credit was asked, the lead's search was not asked again
    expect(
      searches()
        .slice(2)
        .every((a) => a === "NURKO, Kiki & Dia Frampton"),
    ).toBe(true);
    expect(searches().filter((a) => a === "NURKO")).toHaveLength(1);
  });

  it("stays unanswered when the whole credit goes unanswered and its lead artist's album isn't known", async () => {
    wholeStatus = 500;
    const { fetchAlbumInfo } = await import("./albumInfo");
    expect(await settle(fetchAlbumInfo("NURKO & Dia Frampton", "Faith - Single"))).toBeUndefined();
    expect(searches().every((a) => a === "NURKO & Dia Frampton")).toBe(true);
  });
});

describe("an album credited to one artist", () => {
  it("is searched once, by its whole credit", async () => {
    const { fetchAlbumInfo } = await import("./albumInfo");
    expect(await settle(fetchAlbumInfo("Blur", "Think Tank"))).toBeNull();
    expect(searches()).toEqual(["Blur"]);
  });
});
