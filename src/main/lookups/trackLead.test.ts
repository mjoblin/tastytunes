import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrackInfoQuery } from "@shared/model";
import type { Fetched } from "./mb";

// A track's credits looked up by the names AirPlay sends: Apple's album for a single ("Tear Me
// Open - Single", which MusicBrainz names "Tear Me Open") and a credit of several artists ("NURKO &
// Dia Frampton", which MusicBrainz credits "NURKO feat. Dia Frampton"). Each search with the
// suffix, or by the whole joined credit, finds nothing; the album as MusicBrainz names it, and the
// lead artist's search, find the recording (lookups/trackInfo).

const TEAR = "7a0f0c2e-0000-4000-8000-000000000001";
const FAITH = "7a0f0c2e-0000-4000-8000-000000000002";
const REMIX = "7a0f0c2e-0000-4000-8000-000000000003";
const OTHERS = "7a0f0c2e-0000-4000-8000-000000000004";

const credit = (...names: string[]) =>
  names.map((name, i) => ({
    name,
    artist: { name },
    joinphrase: i < names.length - 1 ? " feat. " : "",
  }));
const tearMeOpen = {
  id: TEAR,
  title: "Tear Me Open",
  score: 100,
  length: 200_000,
  "artist-credit": credit("Grabbitz"),
  releases: [{ title: "Tear Me Open", date: "2019-03-01" }],
};
/** The lead artist's search as MusicBrainz answers it: the song, and its remixes scoring below. */
const NURKO_FAITH = [
  {
    id: FAITH,
    title: "Faith",
    score: 100,
    length: 211_000,
    "artist-credit": credit("NURKO", "Dia Frampton"),
    releases: [{ title: "Faith", date: "2020-03-04" }],
  },
  {
    id: REMIX,
    title: "Faith (Kaidro remix)",
    score: 87,
    length: 199_000,
    "artist-credit": credit("NURKO", "Dia Frampton"),
    releases: [{ title: "Faith (The Remixes)", date: "2020-07-24" }],
  },
];

let asked: string[] = [];
let leadHits: unknown[] = NURKO_FAITH;
let leadOk = true;

/** The artist and album a recording search asked for, as written in its query. */
const clauseOf = (url: string, field: string): string | null => {
  const q = new URL(url).searchParams.get("query") ?? "";
  return new RegExp(`${field}:"([^"]*)"`).exec(q)?.[1] ?? null;
};
const searches = (): Array<string | null> =>
  asked.filter((u) => u.includes("/ws/2/recording?")).map((u) => clauseOf(u, "artist"));

const answer = (url: string): Promise<Fetched> => {
  asked.push(url);
  const ok = (body: unknown): Promise<Fetched> => Promise.resolve({ kind: "ok", body });
  if (url.includes("/ws/2/recording?")) {
    const artist = clauseOf(url, "artist");
    const release = clauseOf(url, "release");
    if (artist === "Grabbitz")
      return ok({ recordings: release === "Tear Me Open" ? [tearMeOpen] : [] });
    if (artist === "NURKO")
      return leadOk ? ok({ recordings: leadHits }) : Promise.resolve({ kind: "error" });
    return ok({ recordings: [] });
  }
  if (url.includes("/ws/2/recording/")) return ok({ relations: [] });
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
// no library: every track here is AirPlay's, looked up by its names
vi.mock("../media/mediaIndex", () => ({ pools: () => [] }));

type Info = typeof import("./trackInfo");
let info: Info;

const cacheDir = (): string => join(app.getPath("userData"), "cache");
function seed(key: string): void {
  mkdirSync(cacheDir(), { recursive: true });
  writeFileSync(
    join(cacheDir(), "track.json"),
    JSON.stringify({ version: 4, entries: [[key, { v: null, at: Date.now(), m: Date.now() }]] }),
  );
}

beforeEach(async () => {
  for (const f of ["track.json", "album-matches.json"])
    rmSync(join(cacheDir(), f), { force: true });
  asked = [];
  leadHits = NURKO_FAITH;
  leadOk = true;
  vi.resetModules();
  info = await import("./trackInfo");
});

const tear: TrackInfoQuery = {
  artist: "Grabbitz",
  title: "Tear Me Open",
  album: "Tear Me Open - Single",
  duration: 200,
};
const faith: TrackInfoQuery = {
  artist: "NURKO & Dia Frampton",
  title: "Faith",
  album: "Faith - Single",
  duration: 211,
};
const recording = (id: string): string => `https://musicbrainz.org/recording/${id}`;

describe("a track from an Apple single or EP", () => {
  it("is searched by its album as MusicBrainz names it, without Apple's suffix", async () => {
    const got = await info.fetchTrackInfo(tear, false, null);
    expect(got?.musicbrainzUrl).toBe(recording(TEAR));
    const search = asked.find((u) => u.includes("/ws/2/recording?")) ?? "";
    expect(clauseOf(search, "release")).toBe("Tear Me Open");
    expect(got?.albumYear).toBe(2019);
  });

  it("asks again a miss kept under the suffix", async () => {
    seed("grabbitz|tear me open - single|tear me open");
    vi.resetModules();
    info = await import("./trackInfo");
    const got = await info.fetchTrackInfo(tear, false, null);
    expect(got?.musicbrainzUrl).toBe(recording(TEAR));
    expect(searches()).toEqual(["Grabbitz"]);
  });
});

describe("a track credited to several artists", () => {
  it("is found by its lead artist when the whole credit finds nothing, titled as the song and never a remix", async () => {
    const got = await info.fetchTrackInfo(faith, false, null);
    expect(searches()).toEqual(["NURKO & Dia Frampton", "NURKO"]);
    expect(got?.musicbrainzUrl).toBe(recording(FAITH));
    // the album still in the lead's search, as MusicBrainz names it
    const lead = asked.filter((u) => u.includes("/ws/2/recording?"))[1] ?? "";
    expect(clauseOf(lead, "release")).toBe("Faith");
    // kept: a second look asks nothing
    await info.fetchTrackInfo(faith, false, null);
    expect(searches()).toHaveLength(2);
    expect(info.cachedTrackInfo(faith)?.musicbrainzUrl).toBe(recording(FAITH));
  });

  it("never takes another artist's recording of the same title", async () => {
    leadHits = [
      {
        id: OTHERS,
        title: "Faith",
        score: 95,
        length: 211_000,
        "artist-credit": credit("Another Artist"),
        releases: [{ title: "Faith", date: "1987-10-30" }],
      },
    ];
    expect(await info.fetchTrackInfo(faith, false, null)).toBeNull();
    // a settled none: asked once
    await info.fetchTrackInfo(faith, false, null);
    expect(searches()).toEqual(["NURKO & Dia Frampton", "NURKO"]);
    expect(info.cachedTrackInfo(faith)).toBeNull();
  });

  it("asks again a miss kept before its lead artist was asked", async () => {
    seed("nurko & dia frampton|faith|faith");
    vi.resetModules();
    info = await import("./trackInfo");
    expect(info.cachedTrackInfo(faith)).toBeUndefined();
    const got = await info.fetchTrackInfo(faith, false, null);
    expect(got?.musicbrainzUrl).toBe(recording(FAITH));
    // the whole credit's miss is held, so only the lead is searched
    expect(searches()).toEqual(["NURKO"]);
  });

  it("keeps no answer when the lead artist's search goes unanswered, and asks it again", async () => {
    leadOk = false;
    // unanswered, never nothing on record
    expect(await info.fetchTrackInfo(faith, false, null)).toBeUndefined();
    expect(info.cachedTrackInfo(faith)).toBeUndefined();
    leadOk = true;
    const got = await info.fetchTrackInfo(faith, false, null);
    expect(got?.musicbrainzUrl).toBe(recording(FAITH));
    expect(searches()).toEqual(["NURKO & Dia Frampton", "NURKO", "NURKO"]);
  });
});

describe("a track credited to one artist", () => {
  it("is searched once, by its whole credit, when it finds nothing", async () => {
    const q = { artist: "Blur", title: "Song 2", album: "Blur", duration: 122 };
    expect(await info.fetchTrackInfo(q, false, null)).toBeNull();
    expect(searches()).toEqual(["Blur"]);
  });
});
