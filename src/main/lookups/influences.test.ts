import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followersIn, leadPhotosIn, peopleIn, picturesByMbidIn } from "./influences";

// Who names an artist as an influence, from Wikidata's query service's answer (its bindings, an
// item and its label each), each once, a row whose label is only its id left unnamed.
describe("who names an artist as an influence", () => {
  it("are the answer's items, each once, unnamed where the label is only the id", () => {
    const body = {
      results: {
        bindings: [
          {
            item: { value: "http://www.wikidata.org/entity/Q1" },
            itemLabel: { value: "Band One" },
          },
          { item: { value: "http://www.wikidata.org/entity/Q2" }, itemLabel: { value: "Q2" } },
          {
            item: { value: "http://www.wikidata.org/entity/Q1" },
            itemLabel: { value: "Band One" },
          },
          { item: { value: "not an entity" } },
        ],
      },
    };
    expect(followersIn(body)).toEqual([
      { id: "Q1", name: "Band One" },
      { id: "Q2", name: null },
    ]);
    expect(followersIn(null)).toEqual([]);
  });
});

// The related artists' ids and picture files, from the query service's answer for several entries
// at once (a row per id and picture pair, an entry with neither absent); the files are given
// Commons' own thumbnail addresses after (commons.test).
describe("who the related artists are", () => {
  it("gives each entry its first MusicBrainz id and picture file", () => {
    const body = {
      results: {
        bindings: [
          {
            item: { value: "http://www.wikidata.org/entity/Q11" },
            mbid: { value: "8BFAC288-CCC5-448D-9573-C33EA2AA5C30" },
            img: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Stage%20photo.jpg" },
          },
          {
            item: { value: "http://www.wikidata.org/entity/Q11" },
            mbid: { value: "00000000-0000-0000-0000-000000000000" },
          },
          { item: { value: "http://www.wikidata.org/entity/Q12" }, mbid: { value: "not-an-id" } },
        ],
      },
    };
    const got = peopleIn(body);
    expect(got.get("Q11")).toEqual({
      mbid: "8bfac288-ccc5-448d-9573-c33ea2aa5c30",
      file: "Stage photo.jpg",
      article: null,
    });
    expect(got.get("Q12")).toEqual({ mbid: null, file: null, article: null });
    expect(got.has("Q13")).toBe(false);
    expect(peopleIn({}).size).toBe(0);
  });
});

// The similar artists' picture files, by their MusicBrainz ids, from one query of the service.
describe("pictures for artists known by their MusicBrainz ids", () => {
  it("gives each id its first picture file and the article about it, null for none", () => {
    const body = {
      results: {
        bindings: [
          {
            mbid: { value: "5b11f4ce-a62d-471e-81fc-a69a8278c7da" },
            img: { value: "http://commons.wikimedia.org/wiki/Special:FilePath/Band%201991.jpg" },
          },
          {
            mbid: { value: "8bfac288-ccc5-448d-9573-c33ea2aa5c30" },
            art: { value: "https://en.wikipedia.org/wiki/Paper_Lanterns_%28band%29" },
          },
        ],
      },
    };
    const got = picturesByMbidIn(body);
    expect(got.get("5b11f4ce-a62d-471e-81fc-a69a8278c7da")).toEqual({
      file: "Band 1991.jpg",
      article: null,
    });
    expect(got.get("8bfac288-ccc5-448d-9573-c33ea2aa5c30")).toEqual({
      file: null,
      article: "Paper Lanterns (band)",
    });
  });
});

// A related artist whose Wikidata entry has no picture wears their article's lead photo.
describe("a picture from the article where the entry has none", () => {
  const id = (n: number): string => `5b11f4ce-0000-4000-8000-00000000000${n}`;
  const [ENTRY, ARTICLE, LOGO, MOVED, NONE] = [1, 2, 3, 4, 5].map(id);
  let asked: string[] = [];
  let away: "wikipedia" | "commons" | null = null;
  let people: typeof import("./influences");
  const file = (): string => join(app.getPath("userData"), "cache", "wikidataPeopleByMbid2.json");

  const row = (mbid: string, more: Record<string, string>): object => ({
    mbid: { value: mbid },
    item: { value: `http://www.wikidata.org/entity/Q${mbid.at(-1) ?? ""}` },
    ...Object.fromEntries(Object.entries(more).map(([k, value]) => [k, { value }])),
  });
  const wiki = (title: string): { art: string } => ({
    art: `https://en.wikipedia.org/wiki/${title}`,
  });
  const ROWS = [
    row(ENTRY, {
      img: "http://commons.wikimedia.org/wiki/Special:FilePath/Harbor%20Lights.jpg",
      ...wiki("Harbor_Lights"),
    }),
    row(ARTICLE, wiki("Paper_Lanterns_(band)")),
    row(LOGO, wiki("Grey_Ferry")),
    row(MOVED, wiki("Early_Name")),
    row(NONE, {}),
  ];
  function answer(url: URL): unknown {
    if (url.pathname.endsWith("/sparql")) {
      const query = url.searchParams.get("query") ?? "";
      const named = ROWS.filter((r) => {
        const { mbid, item } = r as { mbid: { value: string }; item: { value: string } };
        const entry = item.value.split("/").at(-1) ?? "";
        return query.includes(`"${mbid.value}"`) || query.includes(`wd:${entry} `);
      });
      return { results: { bindings: named } };
    }
    if (url.searchParams.get("prop") === "pageimages")
      return away === "wikipedia"
        ? null
        : {
            query: {
              pages: {
                1: { title: "Paper Lanterns (band)", pageimage: "Lanterns_on_stage.jpg" },
                2: { title: "Grey Ferry", pageimage: "Grey_Ferry_logo.png" },
                3: { title: "Early Name" },
              },
            },
          };
    if (away === "commons") return null;
    const titles = (url.searchParams.get("titles") ?? "").split("|");
    const pages = titles.map((t) => ({
      title: t.replace(/_/g, " "),
      imageinfo: [{ thumburl: `https://thumb/${t.slice(5).replace(/[ _]/g, "-")}` }],
    }));
    const normalized = titles.map((from) => ({ from, to: from.replace(/_/g, " ") }));
    return { query: { normalized, pages: { ...pages } } };
  }
  /** The requests made, each by what it asked for. */
  const asks = (): string[] =>
    asked.map((u) => new URL(u).searchParams.get("titles") ?? "the query");
  const got = async (ids: readonly string[]): Promise<Array<string | null | undefined>> => {
    asked = [];
    const waiting = people.picturesByMbid(ids);
    await vi.advanceTimersByTimeAsync(10_000);
    const found = await waiting;
    return ids.map((i) => found.get(i));
  };
  const all = [ENTRY, ARTICLE, LOGO, MOVED, NONE];
  const PICTURES = [
    "https://thumb/Harbor-Lights.jpg",
    "https://thumb/Lanterns-on-stage.jpg",
    null,
    null,
    null,
  ];

  beforeEach(async () => {
    rmSync(file(), { force: true });
    away = null;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
    vi.stubGlobal("fetch", (input: string | URL) => {
      asked.push(String(input));
      const body = answer(new URL(String(input)));
      return body === null
        ? Promise.reject(new Error("away"))
        : Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
    });
    vi.resetModules();
    people = await import("./influences");
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("is their lead photo, never a logo, nor another article's they only lead to", async () => {
    expect(await got(all)).toEqual(PICTURES);
    // one request each of the query, Wikipedia (those without a picture alone) and Commons
    expect(asks()).toEqual([
      "the query",
      "Paper Lanterns (band)|Grey Ferry|Early Name",
      "File:Harbor Lights.jpg|File:Lanterns_on_stage.jpg",
    ]);
    // each kept, those with none too
    expect(await got(all)).toEqual(PICTURES);
    expect(asked).toEqual([]);
  });

  it("is so for an influence, known by their entry's id", async () => {
    const waiting = people.peopleOf(["Q1", "Q2", "Q3"]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect([...(await waiting)]).toEqual([
      ["Q1", { mbid: ENTRY, image: PICTURES[0] }],
      ["Q2", { mbid: ARTICLE, image: PICTURES[1] }],
      ["Q3", { mbid: LOGO, image: null }],
    ]);
  });

  it("is asked for again where a service was away, and the rest kept", async () => {
    away = "wikipedia";
    expect(await got(all)).toEqual([PICTURES[0], null, null, null, null]);
    away = "commons";
    expect(await got(all)).toEqual([PICTURES[0], null, null, null, null]);
    away = null;
    expect(await got(all)).toEqual(PICTURES);
    // the logo and the moved name were settled the time before
    expect(asks()[1]).toBe("Paper Lanterns (band)");
    expect(await got(all)).toEqual(PICTURES);
    expect(asked).toEqual([]);
  });

  it("is looked for once more for those kept without one before articles were asked", async () => {
    mkdirSync(join(app.getPath("userData"), "cache"), { recursive: true });
    const at = Date.now();
    const kept = [
      [ENTRY, { v: { image: "https://thumb/kept.jpg", at }, at }],
      [ARTICLE, { v: { image: null, at }, at }],
    ];
    writeFileSync(file(), JSON.stringify({ version: 1, entries: kept }));
    expect(await got([ENTRY, ARTICLE])).toEqual(["https://thumb/kept.jpg", PICTURES[1]]);
    expect(new URL(asked[0]).searchParams.get("query")).not.toContain(ENTRY);
    expect(await got([ENTRY, ARTICLE])).toEqual(["https://thumb/kept.jpg", PICTURES[1]]);
    expect(asked).toEqual([]);
  });

  it("reads an answer that isn't one as none", () => {
    for (const body of [null, {}, { query: { pages: { 1: { pageimage: "a.jpg" }, 2: 5 } } }])
      expect(leadPhotosIn(body).size).toBe(0);
  });
});
