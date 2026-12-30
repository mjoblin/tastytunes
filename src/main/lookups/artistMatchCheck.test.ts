import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistInfo } from "@shared/model";

// EACH SAVED ANSWER'S MATCH CHECKED ONCE (lookups/artistInfo MATCH_RULE): a saved answer is never
// discarded wholesale; its match is asked once, and the same artist keeps their answer as it is,
// words and photo, while another artist, or someone where nobody was saved, is looked up afresh.
type Lane = "urgent" | "background";
let fetchArtistInfo: (
  artist: string,
  force?: boolean,
  lane?: Lane,
) => Promise<ArtistInfo | null | undefined>;
let artistMatchUnchecked: (artist: string) => boolean;
let asked: string[] = [];
let searchFails = false;

/** MusicBrainz's name search, by the asked name: the hits in its order. */
const SEARCH: Record<string, object[]> = {
  Bach: [
    {
      id: "24f1766e-9635-4d58-a4d4-9413f9f98a4c",
      name: "Johann Sebastian Bach",
      score: 100,
      type: "Person",
      aliases: [{ name: "Bach" }],
    },
    { id: "11111111-1111-4111-8111-111111111111", name: "Bach", score: 58, type: "Group" },
  ],
  God: [{ id: "22222222-2222-4222-8222-222222222222", name: "God", score: 100, type: "Group" }],
  "The Jackson 5": [
    {
      id: "44444444-4444-4444-8444-444444444444",
      name: "The Jackson 5",
      score: 100,
      type: "Group",
    },
  ],
  "Nobody Here": [],
};

function answer(url: string): { status: number; body: unknown } {
  const byName = /\/ws\/2\/artist\?query=artist:([^&]+)/.exec(url);
  if (byName) {
    if (searchFails) return { status: 503, body: {} };
    const name = JSON.parse(decodeURIComponent(byName[1])) as string;
    return { status: 200, body: { artists: SEARCH[name] ?? [] } };
  }
  if (/\/ws\/2\/artist\?query=alias:/.test(url)) return { status: 200, body: { artists: [] } };
  const lookup = /\/ws\/2\/artist\/([0-9a-f-]{36})\?/.exec(url);
  if (lookup) return { status: 200, body: { name: lookup[1], type: "Group", relations: [] } };
  return { status: 404, body: {} };
}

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

/** The artist cache as a run before this rule left it, and the checks' record, planted. */
function plant(entries: [string, ArtistInfo | null][], checked: string[] = []): void {
  const dir = join(app.getPath("userData"), "cache");
  mkdirSync(dir, { recursive: true });
  const at = Date.now();
  writeFileSync(
    join(dir, "artist.json"),
    JSON.stringify({ version: 1, entries: entries.map(([k, v]) => [k, { v, at }]) }),
  );
  writeFileSync(
    join(dir, "artistMatchChecked.json"),
    JSON.stringify({ version: 1, entries: checked.map((k) => [k, { v: 1, at }]) }),
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  for (const f of ["artist.json", "artistMatchChecked.json", "wikidataNames.json"])
    rmSync(join(app.getPath("userData"), "cache", f), { force: true });
  asked = [];
  searchFails = false;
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

async function load(): Promise<void> {
  vi.resetModules();
  ({ fetchArtistInfo, artistMatchUnchecked } = await import("./artistInfo"));
}

async function look(
  artist: string,
  lane: Lane = "background",
): Promise<ArtistInfo | null | undefined> {
  const got = fetchArtistInfo(artist, false, lane);
  await vi.runAllTimersAsync();
  return got;
}

describe("a saved answer's match, checked once", () => {
  it("keeps the same artist's answer as it is, words and photo, after one search", async () => {
    plant([["bach", saved("24f1766e-9635-4d58-a4d4-9413f9f98a4c", "Johann Sebastian Bach")]]);
    await load();
    expect(artistMatchUnchecked("Bach")).toBe(true);
    const got = await look("Bach");
    expect(got?.summary).toBe("Words kept for Johann Sebastian Bach.");
    expect(got?.image).toBe(
      "https://upload.wikimedia.org/24f1766e-9635-4d58-a4d4-9413f9f98a4c.jpg",
    );
    expect(asked).toHaveLength(1);
    expect(artistMatchUnchecked("Bach")).toBe(false);
    // checked: asked about again, it asks nothing
    asked = [];
    await look("Bach");
    expect(asked).toHaveLength(0);
  });

  it("replaces a match that now means another artist", async () => {
    plant([["god", saved("33333333-3333-4333-8333-333333333333", "Lamb of God")]]);
    await load();
    const got = await look("God");
    expect(got?.musicbrainzUrl).toBe(
      "https://musicbrainz.org/artist/22222222-2222-4222-8222-222222222222",
    );
    expect(got?.summary).not.toBe("Words kept for Lamb of God.");
    // the search was the check's, taken by the lookup: asked once
    expect(asked.filter((u) => u.includes("query=artist:"))).toHaveLength(1);
    expect(artistMatchUnchecked("God")).toBe(false);
  });

  it("asks a saved nobody again once, and keeps a nobody still nobody", async () => {
    plant([
      ["the jackson 5", null],
      ["nobody here", null],
    ]);
    await load();
    expect((await look("The Jackson 5"))?.musicbrainzUrl).toBe(
      "https://musicbrainz.org/artist/44444444-4444-4444-8444-444444444444",
    );
    expect(await look("Nobody Here")).toBeNull();
    expect(artistMatchUnchecked("Nobody Here")).toBe(false);
    asked = [];
    expect(await look("Nobody Here")).toBeNull();
    expect(asked).toHaveLength(0);
  });

  it("leaves the answer as it is when the search fails, checked on a later ask", async () => {
    plant([["god", saved("33333333-3333-4333-8333-333333333333", "Lamb of God")]]);
    await load();
    searchFails = true;
    expect((await look("God"))?.summary).toBe("Words kept for Lamb of God.");
    expect(artistMatchUnchecked("God")).toBe(true);
  });

  it("asks nothing for an answer already checked", async () => {
    plant([["god", saved("33333333-3333-4333-8333-333333333333", "Lamb of God")]], ["god"]);
    await load();
    expect((await look("God"))?.summary).toBe("Words kept for Lamb of God.");
    expect(asked).toHaveLength(0);
  });
});
