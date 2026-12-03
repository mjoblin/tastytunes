import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlbumInfo, TrackInfo } from "@shared/model";

// An album's and a track's answer saved before rc.5 (no secondary types, dates, performance or
// Wikidata entry) is topped up by the MusicBrainz id it holds when someone looks: never searched
// for again, so never saved as nothing found, and everything held is kept. The search in this
// fake would find nothing, to prove it is never asked.
let fetchAlbumInfo: (
  a: string,
  b: string,
  force?: boolean,
  urgent?: boolean,
) => Promise<AlbumInfo | null>;
let fetchTrackInfo: (q: {
  artist: string;
  title: string;
  album: string | null;
  duration: number | null;
}) => Promise<TrackInfo | null>;
let asked: string[] = [];
let byIdStatus = 200;

const FIX = join(__dirname, "__fixtures__", "wikidata");
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIX, name), "utf8"));
const RG = "dfcd3696-5f2d-317f-aa61-baf5094ad6e4";
const REC = "b39b7227-c271-4ab8-912b-cb1fe2fc0e5e";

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
          },
        }
      : { status: byIdStatus, body: {} };
  if (url.includes(`/ws/2/recording/${REC}?`))
    return {
      status: 200,
      body: {
        id: REC,
        "first-release-date": "1997-01-29",
        releases: [
          { title: "Blur", date: "1997-02-10" },
          { title: "Blur: The Best Of", date: "2000-10-30" },
        ],
        relations: [
          { type: "performance", "target-type": "work", attributes: [], work: { id: "w-song2" } },
        ],
      },
    };
  if (url.includes("/ws/2/work/w-song2?"))
    return {
      status: 200,
      body: {
        relations: [
          { type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q85357" } },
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
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  for (const f of ["album.json", "track.json", "wikidataNames.json"])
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
      label: "EMI Music Group Australasia",
      summary: "A greatest hits album, as saved.",
      genres: ["britpop"],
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

describe("a track saved before rc.5", () => {
  it("is topped up by its recording's id, its credits and summary kept, never searched for", async () => {
    const saved: TrackInfo = {
      title: "Song 2",
      performers: [{ role: "Lead vocals", name: "Damon Albarn" }],
      production: [],
      writing: [],
      musicbrainzUrl: `https://musicbrainz.org/recording/${REC}`,
      summary: "A song, as saved.",
      wikipediaUrl: "https://en.wikipedia.org/wiki/Song_2",
    };
    // the track cache's current version (3 set the earlier answers aside); a held answer behind
    // in it is topped up, never searched for again
    seed("track.json", 3, "blur|blur: the best of|song 2", saved);
    vi.resetModules();
    ({ fetchTrackInfo } = await import("./trackInfo"));
    const t = await settle(
      fetchTrackInfo({
        artist: "Blur",
        title: "Song 2",
        album: "Blur: The Best Of",
        duration: 121,
      }),
    );
    expect(searched()).toBe(false);
    expect(t).toMatchObject({
      performers: [{ role: "Lead vocals", name: "Damon Albarn" }],
      summary: "A song, as saved.",
      firstReleased: "1997-01-29",
      albumYear: 2000,
      performance: [],
      wikidata: "Q85357",
    });
    expect(t?.wikidataFacts?.album).toEqual({ id: "Q548770", name: "Blur" });
  });
});
