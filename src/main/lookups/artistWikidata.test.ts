import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistInfo } from "@shared/model";

// The artist lookup and Wikidata's entry (0.17.0-rc.5): the background pass asks nothing more
// than before, someone looking reads the entry and names what it points at (once), and an answer
// saved before the entry was read is asked again only when someone looks. A fake fetch shaped
// like the services' answers; Blur's saved entry and names stand in for Wikidata's.
type Lane = "urgent" | "background";
let fetchArtistInfo: (
  artist: string,
  force?: boolean,
  lane?: Lane,
) => Promise<ArtistInfo | null | undefined>;
let asked: string[] = [];
/** Which links MusicBrainz gives each artist. */
let links: "both" | "wikidata" = "wikidata";

const FIX = join(__dirname, "__fixtures__", "wikidata");
const fixture = (name: string): unknown => JSON.parse(readFileSync(join(FIX, name), "utf8"));

function answer(url: string): { status: number; body: unknown } {
  const search = /\/ws\/2\/artist\?query=artist:([^&]+)/.exec(url);
  if (search) {
    const name = JSON.parse(decodeURIComponent(search[1])) as string;
    return { status: 200, body: { artists: [{ id: `mbid-${name}`, name, score: 100 }] } };
  }
  if (/\/ws\/2\/artist\/(mbid-|[0-9a-f-]{36}\?)/.test(url))
    return {
      status: 200,
      body: {
        relations: [
          { type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q485820" } },
          ...(links === "both"
            ? [
                {
                  type: "wikipedia",
                  url: { resource: "https://en.wikipedia.org/wiki/Blur_(band)" },
                },
              ]
            : []),
        ],
      },
    };
  if (url.includes("/Special:EntityData/Q485820.json"))
    return { status: 200, body: fixture("Q485820.json") };
  if (url.includes("action=wbgetentities")) return { status: 200, body: fixture("labels.json") };
  if (url.includes("/page/summary/"))
    return { status: 200, body: { extract: "An English rock band.", content_urls: {} } };
  return { status: 404, body: {} };
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  // each test from nothing known (the caches live on disk across a file's tests)
  for (const f of ["artist.json", "artistMatchChecked.json", "wikidataNames.json"])
    rmSync(join(app.getPath("userData"), "cache", f), { force: true });
  asked = [];
  links = "wikidata";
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
  vi.resetModules();
  ({ fetchArtistInfo } = await import("./artistInfo"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function look(artist: string, lane: Lane = "urgent"): Promise<ArtistInfo | null | undefined> {
  const got = fetchArtistInfo(artist, false, lane);
  await vi.runAllTimersAsync();
  return got;
}
const kinds = (): string[] =>
  asked.map((u) =>
    u.includes("/ws/2/artist?")
      ? "search"
      : u.includes("/ws/2/artist/")
        ? "links"
        : u.includes("EntityData")
          ? "entry"
          : u.includes("wbgetentities")
            ? "names"
            : u.includes("/summary/")
              ? "summary"
              : u,
  );

describe("the background artist pass", () => {
  it("asks what it asked before: the entry only when it finds the article through it", async () => {
    links = "wikidata";
    const a = await look("Pass One", "background");
    expect(kinds()).toEqual(["search", "links", "entry", "summary"]);
    // the entry it downloaded anyway gives its facts, unnamed (names are for someone looking)
    expect(a?.wikidata).toBe("Q485820");
    expect(a?.wikidataFacts?.formed?.year).toBe(1988);
    expect(a?.wikidataFacts?.formedIn).toEqual({ id: "Q84", name: null });
    asked = [];
    links = "both";
    const b = await look("Pass Two", "background");
    expect(kinds()).toEqual(["search", "links", "summary"]);
    expect(b?.wikidata).toBe("Q485820");
    expect(b?.wikidataFacts).toBeUndefined();
  });
});

describe("two asks at once", () => {
  it("share one lookup: the Artist tab, the singles and the listing asking one artist run one chain", async () => {
    links = "both";
    const one = fetchArtistInfo("Both At Once");
    const two = fetchArtistInfo("Both At Once");
    await vi.runAllTimersAsync();
    expect((await one)?.name).toBe((await two)?.name);
    expect(kinds()).toEqual(["search", "links", "entry", "summary", "names"]);
  });
});

describe("someone looking", () => {
  it("reads the entry with a direct article link too, and names its references once", async () => {
    links = "both";
    const a = await look("Look One");
    expect(kinds()).toEqual(["search", "links", "entry", "summary", "names"]);
    expect(a?.wikidataFacts?.formedIn?.name).toBe("London");
    expect(a?.wikidataFacts?.members.map((m) => m.name)).toContain("Damon Albarn");
    asked = [];
    await look("Look One");
    expect(asked).toEqual([]);
  });

  it("fills an answer the pass left without its entry: the entry and the names, no MusicBrainz", async () => {
    links = "both";
    await look("Look Two", "background");
    asked = [];
    const a = await look("Look Two");
    expect(kinds()).toEqual(["entry", "names"]);
    expect(a?.wikidataFacts?.members.length).toBe(4);
    // the names are kept: another artist pointing at the same people asks nothing for them
    asked = [];
    const b = await look("Look Three");
    expect(kinds()).toEqual(["search", "links", "entry", "summary"]);
    expect(b?.wikidataFacts?.formedIn?.name).toBe("London");
  });
});

describe("an answer saved before the entry was read", () => {
  it("is kept by the pass, and topped up by its id when someone looks, its photo and summary kept", async () => {
    const dir = join(app.getPath("userData"), "cache");
    mkdirSync(dir, { recursive: true });
    const old: ArtistInfo = {
      name: "Saved Band",
      summary: "A band, as saved.",
      wikipediaUrl: "https://en.wikipedia.org/wiki/Saved_Band",
      musicbrainzUrl: "https://musicbrainz.org/artist/ba853904-ae25-4ebb-89d6-c44cfbd71bd2",
      image: "https://upload.wikimedia.org/saved-photo.jpg",
    };
    writeFileSync(
      join(dir, "artist.json"),
      JSON.stringify({ version: 1, entries: [["saved band", { v: old, at: Date.now() }]] }),
    );
    // its match already checked (lookups/artistInfo MATCH_RULE), so the pass asks nothing of it
    writeFileSync(
      join(dir, "artistMatchChecked.json"),
      JSON.stringify({ version: 1, entries: [["saved band", { v: 1, at: Date.now() }]] }),
    );
    vi.resetModules();
    ({ fetchArtistInfo } = await import("./artistInfo"));
    const kept = await look("Saved Band", "background");
    expect(asked).toEqual([]);
    expect(kept?.summary).toBe("A band, as saved.");
    const topped = await look("Saved Band");
    // one MusicBrainz request by the id held, then the entry and the names: no search, no
    // summary, so the same artist by construction and the photo held (decision 0013)
    expect(kinds()).toEqual(["links", "entry", "names"]);
    expect(asked[0]).toContain("/ws/2/artist/ba853904-ae25-4ebb-89d6-c44cfbd71bd2?");
    expect(topped).toMatchObject({
      name: "Saved Band",
      summary: "A band, as saved.",
      wikipediaUrl: "https://en.wikipedia.org/wiki/Saved_Band",
      image: "https://upload.wikimedia.org/saved-photo.jpg",
    });
    expect(topped?.wikidataFacts?.kind).toBe("group");
    expect(topped?.wikidataFacts?.formedIn?.name).toBe("London");
    // and kept so: the next look asks nothing
    asked = [];
    expect((await look("Saved Band"))?.image).toBe("https://upload.wikimedia.org/saved-photo.jpg");
    expect(asked).toEqual([]);
  });
});

describe("MusicBrainz's own artist answer", () => {
  it("gives the kind, the years, the place, the current members and a current link", async () => {
    const { mbArtistFacts } = await import("./artistInfo");
    const body = JSON.parse(
      readFileSync(join(__dirname, "__fixtures__", "musicbrainz-artist-blur.json"), "utf8"),
    ) as Parameters<typeof mbArtistFacts>[0];
    const { lineup, ...facts } = mbArtistFacts(body);
    // the lineup over the years has its own tests (lineup.test.ts)
    expect(lineup?.length).toBeGreaterThan(0);
    expect(facts).toEqual({
      kind: "group",
      begin: "1990",
      end: null,
      ended: false,
      beginArea: "London",
      members: ["Damon Albarn", "Graham Coxon", "Alex James", "Dave Rowntree"],
      // the archived copy of an old site is never the link
      website: "http://www.blur.co.uk/",
      bandcamp: null,
    });
  });
});
