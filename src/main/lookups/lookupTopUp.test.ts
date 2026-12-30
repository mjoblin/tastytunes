import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlbumInfo } from "@shared/model";

// An album's answer saved before rc.5 (no secondary types or Wikidata entry) is topped up by the
// MusicBrainz id it holds when someone looks: never searched for again, so never saved as nothing
// found, and everything held is kept. The search in this fake would find nothing, to prove it is
// never asked. (A track's top-up went in 0.18.0: the track cache's version 3 set every earlier
// answer aside, so none could need it.)
let fetchAlbumInfo: (
  a: string,
  b: string,
  force?: boolean,
  urgent?: boolean,
) => Promise<AlbumInfo | null | undefined>;
let asked: string[] = [];
let byIdStatus = 200;

const FIX = join(__dirname, "__fixtures__", "wikidata");
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIX, name), "utf8"));
const RG = "dfcd3696-5f2d-317f-aa61-baf5094ad6e4";

function answer(url: string): { status: number; body: unknown } {
  if (url.includes("/ws/2/release-group?") || url.includes("/ws/2/recording?"))
    return { status: 200, body: { "release-groups": [], recordings: [] } };
  if (url.includes(`/ws/2/release-group/${RG}?`))
    return byIdStatus === 200
      ? {
          status: 200,
          body: {
            "secondary-types": ["Compilation"],
            relations: [
              { type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q785415" } },
            ],
            // the group's curated genres as MusicBrainz answers them (asked 2026-12-01)
            genres: [
              { name: "alternative rock", count: 5 },
              { name: "art rock", count: 1 },
              { name: "britpop", count: 5 },
              { name: "indie rock", count: 2 },
              { name: "pop", count: 1 },
              { name: "rock", count: 2 },
            ],
          },
        }
      : { status: byIdStatus, body: {} };
  if (url.includes(`/ws/2/release?release-group=${RG}&`))
    return {
      status: 200,
      body: {
        releases: [
          {
            date: "2000-10-20",
            "label-info": [{ label: { name: "EMI Music Group Australasia" } }],
          },
          { date: "2000-10-30", "label-info": [{ label: { name: "Food" } }] },
          { date: "2000", "label-info": [{ label: { name: "Food" } }] },
        ],
      },
    };
  const entry = /Special:EntityData\/(Q\d+)\.json/.exec(url);
  if (entry) return { status: 200, body: fixture(`${entry[1]}.json`) };
  if (url.includes("action=wbgetentities")) return { status: 200, body: fixture("labels.json") };
  return { status: 404, body: {} };
}

const cacheDir = (): string => join(app.getPath("userData"), "cache");
function seed(file: string, version: number, key: string, value: unknown): void {
  mkdirSync(cacheDir(), { recursive: true });
  writeFileSync(
    join(cacheDir(), file),
    JSON.stringify({ version, entries: [[key, { v: value, at: Date.now() }]] }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  for (const f of ["album.json", "wikidataNames.json"])
    rmSync(join(cacheDir(), f), { force: true });
  asked = [];
  byIdStatus = 200;
  vi.stubGlobal("fetch", (url: string | URL) => {
    asked.push(String(url));
    const { status, body } = answer(String(url));
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    );
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function settle<T>(p: Promise<T>): Promise<T> {
  await vi.runAllTimersAsync();
  return p;
}
const searched = (): boolean => asked.some((u) => /\/ws\/2\/(release-group|recording)\?/.test(u));

const savedAlbum: AlbumInfo = {
  title: "Blur: The Best Of",
  year: "2000",
  type: "Album",
  label: "EMI Music Group Australasia",
  genres: ["britpop"],
  credits: [],
  summary: "A greatest hits album, as saved.",
  wikipediaUrl: "https://en.wikipedia.org/wiki/Blur:_The_Best_Of",
  musicbrainzUrl: `https://musicbrainz.org/release-group/${RG}`,
};

describe("an album saved before rc.5", () => {
  async function load(): Promise<void> {
    seed("album.json", 1, "blur|blur: the best of", savedAlbum);
    vi.resetModules();
    ({ fetchAlbumInfo } = await import("./albumInfo"));
  }

  it("is topped up by its release group's id for someone looking, never searched for, and kept whole", async () => {
    await load();
    const a = await settle(fetchAlbumInfo("Blur", "Blur: The Best Of", false, true));
    expect(searched()).toBe(false);
    expect(asked[0]).toContain(`/ws/2/release-group/${RG}?`);
    expect(a).toMatchObject({
      // the earliest release's label made the one its first year's releases name
      label: "Food",
      yearLabels: [
        { name: "Food", releases: 2 },
        { name: "EMI Music Group Australasia", releases: 1 },
      ],
      summary: "A greatest hits album, as saved.",
      // the saved tags' genres made the curated ones
      genres: ["alternative rock", "britpop", "indie rock", "rock"],
      genresCurated: true,
      secondaryTypes: ["Compilation"],
      wikidata: "Q785415",
    });
    expect(a?.wikidataFacts?.labels).toEqual([{ id: "Q5465369", name: "Food Records" }]);
  });

  it("is taken as it is by cover art, which no one is waiting on", async () => {
    await load();
    const a = await settle(fetchAlbumInfo("Blur", "Blur: The Best Of", false, false));
    expect(asked).toEqual([]);
    expect(a?.summary).toBe("A greatest hits album, as saved.");
  });

  it("keeps everything held when MusicBrainz no longer knows its id, the new facts none", async () => {
    await load();
    byIdStatus = 404;
    const a = await settle(fetchAlbumInfo("Blur", "Blur: The Best Of", false, true));
    expect(a).toMatchObject({
      summary: "A greatest hits album, as saved.",
      secondaryTypes: [],
      wikidata: null,
    });
    expect(searched()).toBe(false);
  });

  it("keeps the held answer, unchanged, when the request fails", async () => {
    await load();
    byIdStatus = 500;
    const a = await settle(fetchAlbumInfo("Blur", "Blur: The Best Of", false, true));
    expect(a).toEqual(savedAlbum);
  });
});

describe("a matched album's notes, by its release group", () => {
  it("are read by the group's id with no search, and kept under it", async () => {
    vi.resetModules();
    const { fetchAlbumInfoOfGroup } = await import("./albumInfo");
    const a = await settle(fetchAlbumInfoOfGroup(RG));
    expect(searched()).toBe(false);
    expect(asked[0]).toContain(`/ws/2/release-group/${RG}?inc=url-rels+genres+`);
    expect(a?.musicbrainzUrl).toBe(`https://musicbrainz.org/release-group/${RG}`);
    expect(a?.secondaryTypes).toEqual(["Compilation"]);
    // kept: a second look asks MusicBrainz nothing more
    const before = asked.filter((u) => u.includes("/ws/2/")).length;
    await settle(fetchAlbumInfoOfGroup(RG));
    expect(asked.filter((u) => u.includes("/ws/2/")).length).toBe(before);
  });
});
