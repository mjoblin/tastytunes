import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, type ArtistInfo, type MediaIndexPools, type MediaNode } from "@shared/model";
import type { MbReleaseAnswer } from "./releaseMatch";

// WHO THE LIBRARY'S ARTIST OF A NAME IS, BY THEIR ALBUMS (lookups/libraryArtist), and the artist
// lookup going by it (lookups/artistInfo): two bands named Girls, the one MusicBrainz puts first and
// the one whose album is owned.
let pools: MediaIndexPools[] = [];
// a server being read again is out of pools() until it is done, and in poolsKept() by its last reading
let reading = false;
vi.mock("../media/mediaIndex", () => ({
  pools: () => (reading ? [] : pools),
  poolsKept: () => pools,
}));

const rid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const FIRST = { id: rid(1), name: "Girls" };
const OWNED = { id: rid(2), name: "Girls" };
const YE = { id: rid(3), name: "Ye" };
/** OWNED's id from before MusicBrainz joined it into FIRST's entry. */
const JOINED = { id: rid(4), name: "Girls" };

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
  artUrl: null,
  artist: "x",
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:nas",
  ...over,
});
const album = (title: string, artist: string, serverUdn = "uuid:nas"): MediaNode => {
  const a = node({ id: `${serverUdn}-${title}`, title, artist, serverUdn });
  return { ...a, copy: albumCopyOf(a, [{ durationSecs: 200 + title.length }]) };
};
const pool = (albums: MediaNode[], udn = "uuid:nas"): MediaIndexPools =>
  ({ udn, albums, artists: [], tracks: [] }) as unknown as MediaIndexPools;

type Credit = Array<{ name?: string; artist: { id: string; name: string } }>;
const answer = (n: number, credit: Credit): MbReleaseAnswer => ({
  id: rid(100 + n),
  title: `Release ${n}`,
  "artist-credit": credit,
  "release-group": { id: rid(200 + n) },
  media: [],
});

let matches: typeof import("../data/albumMatches");
let answers: typeof import("./releaseAnswers");
let who: typeof import("./libraryArtist");
let info: typeof import("./artistInfo");
let asked: string[] = [];
let down = false;

const matched = (a: MediaNode, r: MbReleaseAnswer): void => {
  answers.keepRelease(r);
  matches.setMatch(a.copy!, { release: r.id, how: "tags", at: Date.now() });
};

const saved = (id: string, name: string): ArtistInfo => ({
  name,
  summary: `Words kept for ${name}.`,
  wikipediaUrl: null,
  musicbrainzUrl: `https://musicbrainz.org/artist/${id}`,
  image: `https://upload.wikimedia.org/${id}.jpg`,
  wikidata: null,
  wikidataFacts: null,
  musicbrainzFacts: { kind: "group", lineup: [] } as unknown as ArtistInfo["musicbrainzFacts"],
});

/** Saved answers, each with its match checked. */
function plant(entries: [string, ArtistInfo | null][]): void {
  const dir = join(app.getPath("userData"), "cache");
  mkdirSync(dir, { recursive: true });
  const at = Date.now();
  const write = (name: string, rows: [string, unknown][]): void =>
    writeFileSync(
      join(dir, `${name}.json`),
      JSON.stringify({ version: 1, entries: rows.map(([k, v]) => [k, { v, at }]) }),
    );
  write("artist", entries);
  write(
    "artistMatchChecked",
    entries.map(([k]) => [k, 1]),
  );
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  const data = app.getPath("userData");
  rmSync(join(data, "album-matches.json"), { force: true });
  for (const f of ["releases", "releases-index.json", "artist.json", "artistMatchChecked.json"])
    rmSync(join(data, "cache", f), { recursive: true, force: true });
  pools = [];
  asked = [];
  down = false;
  reading = false;
  vi.stubGlobal("fetch", (url: string | URL) => {
    const at = String(url);
    asked.push(at);
    const one = /\/ws\/2\/artist\/([0-9a-f-]{36})\?/.exec(at)?.[1];
    const body = one
      ? {
          id: one === JOINED.id ? FIRST.id : one,
          name: one === YE.id ? "Ye" : "Girls",
          relations: [],
        }
      : { artists: [FIRST, OWNED].map((a) => ({ ...a, score: 100, type: "Group" })) };
    return Promise.resolve(
      new Response(JSON.stringify(down ? {} : body), {
        status: down ? 503 : 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });
  await load();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function load(): Promise<void> {
  vi.resetModules();
  matches = await import("../data/albumMatches");
  answers = await import("./releaseAnswers");
  who = await import("./libraryArtist");
  info = await import("./artistInfo");
}

async function look(artist: string): Promise<ArtistInfo | null | undefined> {
  const got = info.fetchArtistInfo(artist, false, "background");
  await vi.runAllTimersAsync();
  return got;
}
const idOf = (a: ArtistInfo | null | undefined): string | undefined =>
  a?.musicbrainzUrl?.split("/").pop();

describe("who the albums say a name is", () => {
  it("is the artist of the releases the name's albums are matched to", () => {
    const a = album("Album", "Girls");
    matched(a, answer(1, [{ name: "Girls", artist: OWNED }]));
    expect(who.artistByAlbums("girls", [pool([a])])).toEqual(OWNED);
    expect(who.artistByAlbums("Boys", [pool([a])])).toBeNull();
  });

  it("is no one with no album matched, or none crediting anyone by the name", () => {
    const loose = album("Album", "Girls");
    const cast = album("The Show", "Original Cast");
    matched(cast, answer(2, [{ name: "A Writer", artist: { id: rid(9), name: "A Writer" } }]));
    expect(who.artistByAlbums("Girls", [pool([loose, cast])])).toBeNull();
    expect(who.artistByAlbums("Original Cast", [pool([loose, cast])])).toBeNull();
  });

  it("is found under the name a release credits them by, and among several it credits", () => {
    const old = album("Early", "Kanye West");
    matched(old, answer(3, [{ name: "Kanye West", artist: YE }]));
    const both = album("Together", "Girls");
    matched(
      both,
      answer(4, [{ name: "Boys", artist: { id: rid(8), name: "Boys" } }, { artist: OWNED }]),
    );
    expect(who.artistByAlbums("Kanye West", [pool([old, both])])).toEqual(YE);
    expect(who.artistByAlbums("Girls", [pool([old, both])])).toEqual(OWNED);
  });

  it("says nothing of an album read before the store's index held artists, until its summary is remade", async () => {
    const a = album("Album", "Girls");
    matched(a, answer(1, [{ artist: OWNED }]));
    await vi.runAllTimersAsync();
    const at = join(app.getPath("userData"), "cache", "releases-index.json");
    const kept = readFileSync(at, "utf8");
    expect(kept).toContain('"artists"');
    writeFileSync(at, kept.replace(/,"artists":\[[^\]]*\]/g, ""));
    await load();
    expect(who.artistByAlbums("Girls", [pool([a])])).toBeNull();
    await answers.summariesRead();
    expect(who.artistByAlbums("Girls", [pool([a])])).toEqual(OWNED);
  });

  it("is the one most of the name's albums are by, one album on two servers counted once; as many each is no one", () => {
    const one = album("One", "Girls");
    const again = album("One", "Girls", "uuid:usb");
    const two = album("Two!", "Girls");
    const three = album("Three!!", "Girls");
    matched(one, answer(5, [{ artist: FIRST }]));
    matched(again, answer(5, [{ artist: FIRST }]));
    matched(two, answer(6, [{ artist: OWNED }]));
    const usb = pool([again], "uuid:usb");
    expect(who.artistByAlbums("Girls", [pool([one, two]), usb])).toBeNull();
    matched(three, answer(7, [{ artist: OWNED }]));
    expect(who.artistByAlbums("Girls", [pool([one, two, three]), usb])).toEqual(OWNED);
  });
});

describe("an artist looked up by name", () => {
  const own = (artist: { id: string; name: string }, as = "Girls"): void => {
    const a = album("Album", as);
    matched(a, answer(1, [{ name: as, artist }]));
    pools = [pool([a])];
  };

  it("is the owned albums' artist, with no search; the search's first with none owned", async () => {
    expect(idOf(await look("Girls"))).toBe(FIRST.id);
    expect(asked.some((u) => /artist\?query=/.test(u))).toBe(true);
    asked = [];
    own(OWNED);
    expect(info.artistMatchUnchecked("Girls")).toBe(true);
    expect(idOf(await look("Girls"))).toBe(OWNED.id);
    expect(asked).toHaveLength(1);
    // settled: asked about again, it asks nothing
    expect(info.artistMatchUnchecked("Girls")).toBe(false);
    asked = [];
    await look("Girls");
    expect(asked).toHaveLength(0);
  });

  it("is still the owned albums' artist while their server is being read again", async () => {
    own(OWNED);
    reading = true;
    expect(idOf(await look("Girls"))).toBe(OWNED.id);
  });

  it("keeps the name asked for where the artist has taken another since", async () => {
    own(YE, "Kanye West");
    expect((await look("Kanye West"))?.name).toBe("Kanye West");
  });

  it("keeps a saved answer the albums agree with, words and photo, asking nothing", async () => {
    plant([["girls", saved(OWNED.id, "Girls")]]);
    await load();
    own(OWNED);
    expect(info.artistMatchUnchecked("Girls")).toBe(false);
    expect((await look("Girls"))?.summary).toBe("Words kept for Girls.");
    expect(asked).toHaveLength(0);
  });

  it("keeps a saved answer whose artist MusicBrainz has since joined with the albums'", async () => {
    plant([["girls", saved(FIRST.id, "Girls")]]);
    await load();
    own(JOINED);
    const got = await look("Girls");
    expect(got?.summary).toBe("Words kept for Girls.");
    expect(got?.image).toBe(`https://upload.wikimedia.org/${FIRST.id}.jpg`);
    asked = [];
    await look("Girls");
    expect(asked).toHaveLength(0);
  });

  it("asks again later when MusicBrainz didn't answer, the saved answer not lost", async () => {
    plant([["girls", saved(FIRST.id, "Girls")]]);
    await load();
    own(OWNED);
    down = true;
    expect((await look("Girls"))?.summary ?? null).toBeNull();
    expect(info.artistMatchUnchecked("Girls")).toBe(true);
    down = false;
    expect(idOf(await look("Girls"))).toBe(OWNED.id);
  });
});
