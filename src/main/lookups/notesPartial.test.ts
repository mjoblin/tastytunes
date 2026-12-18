import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Fetched } from "./mb";

// Notes that come in part: MusicBrainz answers the search but not a later request (busy, as it
// often is), so the answer is shown as far as it goes, marked incomplete, never kept, and the log
// says what it is without and why (lookups/trackInfo, lookups/albumInfo, lookups/lookupReport).

const REC = "3b0c1a2e-0000-4000-8000-000000000001";
const WORK = "3b0c1a2e-0000-4000-8000-000000000002";
const RG = "3b0c1a2e-0000-4000-8000-000000000003";

let asked: string[] = [];
let workAnswers = true;
let searchAnswers = true;
let searchFinds = true;
let groupSearchAnswers = true;
let groupAnswers = true;
const busy: Fetched = { kind: "error", status: 503 };

const answer = (url: string): Promise<Fetched> => {
  asked.push(url);
  const ok = (body: unknown): Promise<Fetched> => Promise.resolve({ kind: "ok", body });
  if (url.includes("/ws/2/recording?") && searchAnswers && !searchFinds)
    return ok({ recordings: [] });
  if (url.includes("/ws/2/recording?"))
    return searchAnswers
      ? ok({
          recordings: [
            {
              id: REC,
              title: "I Need",
              score: 100,
              length: 189_000,
              releases: [{ title: "I Need", date: "2026-08-28" }],
            },
          ],
        })
      : Promise.resolve(busy);
  if (url.includes(`/ws/2/recording/${REC}?`))
    return ok({
      relations: [
        { type: "producer", "target-type": "artist", artist: { id: "p1", name: "Seven Lions" } },
        { type: "performance", "target-type": "work", work: { id: WORK } },
      ],
    });
  if (url.includes(`/ws/2/work/${WORK}?`))
    return workAnswers
      ? ok({
          relations: [
            { type: "writer", "target-type": "artist", artist: { id: "w1", name: "Julia Church" } },
          ],
        })
      : Promise.resolve(busy);
  if (url.includes("/ws/2/release-group?"))
    return groupSearchAnswers
      ? ok({ "release-groups": [{ id: RG, title: "Think Tank", score: 100 }] })
      : Promise.resolve(busy);
  if (url.includes(`/ws/2/release-group/${RG}?`))
    return groupAnswers ? ok({ relations: [], releases: [] }) : Promise.resolve(busy);
  return Promise.resolve({ kind: "error" });
};
vi.mock("./mb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mb")>()),
  mbFetch: (url: string) => answer(url),
  wikipediaFromRels: () =>
    Promise.resolve({
      summary: null,
      wikipediaUrl: null,
      image: null,
      definitive: true,
      wikidata: null,
      entity: null,
    }),
}));
vi.mock("../media/mediaIndex", () => ({ pools: () => [] }));

let told: string[] = [];
type Info = typeof import("./trackInfo");
type Album = typeof import("./albumInfo");
let info: Info;
let album: Album;

const cacheDir = (): string => join(app.getPath("userData"), "cache");
beforeEach(async () => {
  for (const f of ["track.json", "album.json", "album-matches.json"])
    rmSync(join(cacheDir(), f), { force: true });
  asked = [];
  told = [];
  workAnswers = true;
  searchAnswers = true;
  searchFinds = true;
  groupSearchAnswers = true;
  groupAnswers = true;
  vi.resetModules();
  (await import("./lookupReport")).setNotesReport((text) => told.push(text));
  info = await import("./trackInfo");
  album = await import("./albumInfo");
});

const q = {
  artist: "Seven Lions & Kill the Noise",
  title: "I Need",
  album: "I Need - Single",
  duration: 189,
};

describe("a track's notes that come in part", () => {
  it("are shown as far as they go, marked incomplete, never kept, and the log says what they lack", async () => {
    workAnswers = false;
    const got = await info.fetchTrackInfo(q, false, null);
    expect(got?.production.map((c) => c.name)).toEqual(["Seven Lions"]);
    expect(got?.writing).toEqual([]);
    expect(got?.incomplete).toBe(true);
    expect(info.cachedTrackInfo(q)).toBeUndefined();
    expect(told).toEqual([
      `"Seven Lions & Kill the Noise - I Need": shown without its song's writers (MusicBrainz busy (503)), asked again`,
    ]);
  });

  it("are asked again whole once MusicBrainz answers, and that answer is kept, unmarked", async () => {
    workAnswers = false;
    await info.fetchTrackInfo(q, false, null);
    workAnswers = true;
    const got = await info.fetchTrackInfo(q, false, null);
    expect(got?.writing.map((c) => c.name)).toEqual(["Julia Church"]);
    expect(got?.incomplete).toBeUndefined();
    expect(info.cachedTrackInfo(q)?.writing).toHaveLength(1);
  });

  it("say in the log when the search itself went unanswered, nothing shown or kept", async () => {
    searchAnswers = false;
    expect(await info.fetchTrackInfo(q, false, null)).toBeUndefined();
    expect(info.cachedTrackInfo(q)).toBeUndefined();
    expect(told[0]).toBe(
      `"Seven Lions & Kill the Noise - I Need": couldn't ask, MusicBrainz busy (503)`,
    );
  });
});

describe("an album's notes that come in part", () => {
  it("are marked incomplete and never kept, and told to the log only for someone looking", async () => {
    groupAnswers = false;
    const forCovers = await album.fetchAlbumInfo("Blur", "Think Tank", false, false);
    expect(forCovers?.incomplete).toBe(true);
    expect(told).toEqual([]);
    const looked = await album.fetchAlbumInfo("Blur", "Think Tank", false, true);
    expect(looked?.incomplete).toBe(true);
    expect(album.cachedAlbumInfo("Blur", "Think Tank")).toBeUndefined();
    expect(told).toEqual([`"Blur - Think Tank": shown without part of its notes, asked again`]);
  });
});

describe("notes MusicBrainz never answered, apart from nothing on record", () => {
  it("are a track's unanswered (undefined, nothing kept, its lead name never asked past it), and a search that found nothing is null, kept", async () => {
    searchAnswers = false;
    expect(await info.fetchTrackInfo(q, false, null)).toBeUndefined();
    expect(asked.filter((u) => u.includes("/ws/2/recording?"))).toHaveLength(1);
    expect(info.cachedTrackInfo(q)).toBeUndefined();
    searchAnswers = true;
    searchFinds = false;
    expect(await info.fetchTrackInfo(q, false, null)).toBeNull();
    expect(info.cachedTrackInfo(q)).toBeNull();
  });

  it("are an album's unanswered, by its names or its release group, and nothing kept", async () => {
    groupSearchAnswers = false;
    expect(await album.fetchAlbumInfo("Blur", "Think Tank", false, true)).toBeUndefined();
    expect(album.cachedAlbumInfo("Blur", "Think Tank")).toBeUndefined();
    groupAnswers = false;
    expect(await album.fetchAlbumInfoOfGroup(RG)).toBeUndefined();
  });
});
