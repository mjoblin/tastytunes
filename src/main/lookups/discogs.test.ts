import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetched = vi.hoisted(() => ({
  calls: [] as { url: string; init?: RequestInit }[],
  answer: (): Response => new Response("{}", { status: 200 }),
}));
vi.mock("../netlog", () => ({
  USER_AGENT: "TastyTunes/test (https://github.com/mjoblin/tastytunes)",
  loggedFetch: (_service: string, url: string, init?: RequestInit) => {
    fetched.calls.push({ url, init });
    return Promise.resolve(fetched.answer());
  },
}));
vi.mock("../app/devOverride", () => ({ devOverride: () => undefined }));
vi.mock("../data/secrets", () => ({ getSecret: () => Promise.resolve(null) }));

import {
  askDiscogs,
  checkDiscogsToken,
  countryWord,
  discogsIdIn,
  discogsPressingOf,
  forgetDiscogs,
  onlyResult,
  pressingOf,
  searchPathOf,
  trackCounts,
  type DiscogsAsk,
  type DiscogsGot,
} from "./discogs";
import type { MbReleaseAnswer } from "./releaseMatch";

// Discogs's own answers (2026-11-30), pictures, prices and community figures taken out: a search
// on the barcode Blur's The Best Of shares across 25 pressings, and the Malaysian pressing's release
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(join(__dirname, "__fixtures__", name), "utf8"));
const search = fixture("discogs-search-blur-the-best-of.json") as { results: unknown[] };
const release = fixture("discogs-release-blur-the-best-of.json") as Record<string, unknown>;
// MusicBrainz's answer for the special edition (Europe, 2000, 7243 5 29871 2 2)
const special = fixture("musicbrainz-release-blur-the-best-of.json") as MbReleaseAnswer;

const mbRelease = (over: Partial<MbReleaseAnswer> & Record<string, unknown>): MbReleaseAnswer => ({
  id: "mb-1",
  date: "2000-10-30",
  country: "XE",
  barcode: "724352986828",
  "label-info": [{ "catalog-number": "7243 5 29868 2 8", label: { name: "Food" } }],
  media: [
    {
      position: 1,
      format: "CD",
      tracks: Array.from({ length: 18 }, (_, i) => ({ position: i + 1, title: `Song ${i + 1}` })),
    },
  ],
  ...over,
});

describe("finding a pressing at Discogs", () => {
  it("takes MusicBrainz's own link from the release first, in any of its spellings", () => {
    const linked = (resource: string): MbReleaseAnswer =>
      mbRelease({ relations: [{ type: "discogs", url: { resource } }] });
    expect(discogsIdIn(linked("https://www.discogs.com/release/475375"))).toBe("475375");
    expect(discogsIdIn(linked("https://www.discogs.com/release/475375-Blur-The-Best-Of"))).toBe(
      "475375",
    );
    expect(discogsIdIn(linked("https://www.discogs.com/de/release/475375"))).toBe("475375");
    // a master (every pressing) is not a release
    expect(discogsIdIn(linked("https://www.discogs.com/master/139449"))).toBeNull();
    expect(discogsIdIn(mbRelease({}))).toBeNull();
  });

  it("names MusicBrainz's countries as Discogs does", () => {
    expect(countryWord("GB")).toBe("UK");
    expect(countryWord("XE")).toBe("Europe");
    expect(countryWord("XW")).toBe("Worldwide");
    expect(countryWord("DE")).toBe("Germany");
    expect(countryWord("AR")).toBe("Argentina");
    expect(countryWord("XU")).toBeNull();
    expect(countryWord(null)).toBeNull();
  });

  it("searches by the barcode, else the catalog number, and by nothing else", () => {
    expect(searchPathOf(mbRelease({}))).toBe(
      "/database/search?type=release&barcode=724352986828&per_page=100",
    );
    expect(searchPathOf(mbRelease({ barcode: null }))).toBe(
      "/database/search?type=release&catno=7243%205%2029868%202%208&per_page=100",
    );
    expect(searchPathOf(mbRelease({ barcode: "", "label-info": [] }))).toBeNull();
  });

  it("keeps the one result of the same country, year, format and catalog number", () => {
    // the standard edition in Europe: one left of the barcode's 25
    expect(onlyResult(search.results, mbRelease({}))).toBe("475375");
    // the special edition, by one of its catalog numbers, in "UK & Europe"
    expect(onlyResult(search.results, special)).toBe("936973");
  });

  it("is no answer when more than one is left, or none, never a guess", () => {
    // Argentina's 2000 pressing and its repress, both dated 2000
    expect(onlyResult(search.results, mbRelease({ country: "AR" }))).toBeNull();
    // no UK pressing of the standard edition at Discogs
    expect(onlyResult(search.results, mbRelease({ country: "GB" }))).toBeNull();
    // a vinyl pressing among the CDs
    const vinyl = mbRelease({ media: [{ position: 1, format: '12" Vinyl', tracks: [] }] });
    expect(onlyResult(search.results, vinyl)).toBeNull();
    expect(onlyResult(null, mbRelease({}))).toBeNull();
  });

  it("counts a release's tracks with a piece's movements once and as each", () => {
    expect(trackCounts(release)).toEqual([18, 18]);
    const piece = {
      tracklist: [
        { type_: "heading", title: "Side A" },
        { type_: "track", title: "Overture" },
        {
          type_: "index",
          title: "Suite",
          sub_tracks: [
            { type_: "track", title: "I" },
            { type_: "track", title: "II" },
            { type_: "track", title: "III" },
          ],
        },
      ],
    };
    expect(trackCounts(piece)).toEqual([2, 4]);
  });
});

describe("a pressing as the Liner Notes screen shows it", () => {
  it("is the release's text alone: who made it, what is stamped on it, its notes and its page", () => {
    const p = pressingOf(release);
    expect(p).not.toBeNull();
    expect(p?.url).toBe(release.uri);
    expect(p?.country).toBe("Malaysia");
    expect(p?.released).toBe("2000-10-30");
    expect(p?.formats).toEqual(["CD, Compilation"]);
    // the companies that made it, not those that own, publish, market or sell it
    expect(p?.companies).toEqual([
      { role: "Recorded At", name: "Wembley Arena" },
      { role: "Manufactured By", name: "EMI (Malaysia)" },
    ]);
    expect(p?.identifiers).toEqual([
      { type: "Barcode", value: "724352986828", description: "Scanned" },
      { type: "Label Code", value: "724352986828", description: null },
    ]);
    // the players, writers and producers are the track notes' (MusicBrainz's); none mastered it here
    expect(p?.credits).toEqual([]);
    expect(p?.notes).toContain("published by EMI Music Publishing Ltd.");
    expect(JSON.stringify(p)).not.toMatch(/i\.discogs\.com|lowest_price|num_for_sale|community/);
  });

  it("keeps the mastering and cutting credits, and every run-out side, without namesakes' numbers", () => {
    const p = pressingOf({
      id: 1,
      uri: "https://www.discogs.com/release/1-X",
      released: "1977-00-00",
      formats: [{ name: "Vinyl", qty: "2", descriptions: ["LP", "Album"], text: "Gatefold" }],
      companies: [
        { entity_type_name: "Pressed By", name: "EMI Records Ltd. (2)" },
        { entity_type_name: "Lacquer Cut At", name: "The Exchange" },
        { entity_type_name: "Copyright (c)", name: "EMI" },
      ],
      extraartists: [
        { role: "Lacquer Cut By", name: "Graeme Durham", anv: "", tracks: "" },
        { role: "Mastered By", name: "Bob Ludwig (2)", anv: "", tracks: "A1 to B3" },
        { role: "Bass", name: "Someone" },
      ],
      identifiers: [
        { type: "Matrix / Runout", value: "A-1 PORKY", description: "Side A" },
        { type: "Matrix / Runout", value: "B-1 PECKO", description: "Side B" },
        { type: "Price Code", value: "PC 1" },
      ],
      data_quality: "Correct",
    });
    expect(p?.released).toBe("1977");
    expect(p?.formats).toEqual(["2 × Vinyl, LP, Album, Gatefold"]);
    expect(p?.companies).toEqual([
      { role: "Pressed By", name: "EMI Records Ltd." },
      { role: "Lacquer Cut At", name: "The Exchange" },
    ]);
    expect(p?.credits).toEqual([
      { role: "Lacquer Cut By", name: "Graeme Durham", tracks: null },
      { role: "Mastered By", name: "Bob Ludwig", tracks: "A1 to B3" },
    ]);
    expect(p?.identifiers.map((i) => i.description)).toEqual(["Side A", "Side B"]);
  });

  it("is nothing for a release Discogs calls entirely incorrect", () => {
    expect(pressingOf({ ...release, data_quality: "Entirely Incorrect" })).toBeNull();
    expect(pressingOf(null)).toBeNull();
  });
});

describe("asking Discogs for a matched release's pressing", () => {
  const ok = (body: unknown): DiscogsGot => ({ kind: "ok", body });
  const fake = (
    answers: Record<string, DiscogsGot>,
  ): { ask: DiscogsAsk; asked: string[]; tokens: string[] } => {
    const asked: string[] = [];
    const tokens: string[] = [];
    return {
      asked,
      tokens,
      ask: (path, token) => {
        asked.push(path);
        tokens.push(token);
        return Promise.resolve(answers[path] ?? { kind: "missing" });
      },
    };
  };
  const SEARCH = "/database/search?type=release&barcode=724352986828&per_page=100";

  beforeEach(() => forgetDiscogs());
  afterEach(() => vi.useRealTimers());

  it("follows MusicBrainz's link straight to the release, searching nothing", async () => {
    const { ask, asked, tokens } = fake({ "/releases/11580071": ok(release) });
    const linked = mbRelease({
      relations: [
        { type: "discogs", url: { resource: "https://www.discogs.com/release/11580071" } },
      ],
    });
    const p = await discogsPressingOf(linked, "tok", ask);
    expect(asked).toEqual(["/releases/11580071"]);
    expect(tokens).toEqual(["tok"]);
    expect(p?.country).toBe("Malaysia");
  });

  it("takes a search's one result only when its track count agrees", async () => {
    const agrees = fake({ [SEARCH]: ok(search), "/releases/475375": ok(release) });
    expect((await discogsPressingOf(mbRelease({}), "tok", agrees.ask))?.url).toBe(release.uri);
    expect(agrees.asked).toEqual([SEARCH, "/releases/475375"]);
    forgetDiscogs();
    const short = mbRelease({
      media: [{ position: 1, format: "CD", tracks: [{ position: 1, title: "Song 2" }] }],
    });
    const differs = fake({ [SEARCH]: ok(search), "/releases/475375": ok(release) });
    expect(await discogsPressingOf(short, "tok", differs.ask)).toBeNull();
  });

  it("keeps an answer six hours at most, and keeps nothing when Discogs couldn't be asked", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const down = fake({ [SEARCH]: { kind: "error", status: 503 } });
    expect(await discogsPressingOf(mbRelease({}), "tok", down.ask)).toBeUndefined();
    const up = fake({ [SEARCH]: ok(search), "/releases/475375": ok(release) });
    const read = await discogsPressingOf(mbRelease({}), "tok", up.ask);
    // it says when it was read, so a screen left up drops it at six hours
    expect(read?.readAt).toBe(Date.now());
    expect(up.asked).toHaveLength(2);
    vi.advanceTimersByTime(6 * 60 * 60 * 1000 - 1000);
    await discogsPressingOf(mbRelease({}), "tok", up.ask);
    expect(up.asked).toHaveLength(2);
    vi.advanceTimersByTime(2000);
    await discogsPressingOf(mbRelease({}), "tok", up.ask);
    expect(up.asked).toHaveLength(4);
  });

  it("checks a token with who it belongs to: taken, refused, or not asked", async () => {
    const at =
      (got: DiscogsGot): DiscogsAsk =>
      () =>
        Promise.resolve(got);
    expect(await checkDiscogsToken("t", at(ok({ username: "x" })))).toBe("works");
    expect(await checkDiscogsToken("t", at({ kind: "error", status: 401 }))).toBe("refused");
    expect(await checkDiscogsToken("t", at({ kind: "error" }))).toBe("unreachable");
  });
});

describe("a request to Discogs", () => {
  beforeEach(() => {
    fetched.calls.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it("carries the token in a header, never the address, with the app's User-Agent", async () => {
    fetched.answer = () => new Response("{}", { status: 200 });
    const got = askDiscogs("/oauth/identity", "secret-token-1234");
    await vi.runAllTimersAsync();
    expect((await got).kind).toBe("ok");
    const [call] = fetched.calls;
    expect(call.url).toBe("https://api.discogs.com/oauth/identity");
    expect(call.url).not.toContain("secret-token");
    const headers = call.init?.headers as Record<string, string>;
    expect(headers.authorization).toBe("Discogs token=secret-token-1234");
    expect(headers["user-agent"]).toMatch(/^TastyTunes\//);
    expect(headers.accept).toBe("application/vnd.discogs.v2.plaintext+json");
  });

  it("waits a second between requests, and a minute after a 429 answers at once, asking nothing", async () => {
    fetched.answer = () => new Response("{}", { status: 429 });
    const first = askDiscogs("/a", "t");
    await vi.runAllTimersAsync();
    expect(await first).toEqual({ kind: "error", status: 429 });
    const during = askDiscogs("/b", "t");
    await vi.runAllTimersAsync();
    expect(await during).toEqual({ kind: "error", status: 429 });
    expect(fetched.calls.map((c) => c.url)).toEqual(["https://api.discogs.com/a"]);
    vi.advanceTimersByTime(61_000);
    fetched.answer = () =>
      new Response("{}", { status: 200, headers: { "x-discogs-ratelimit-remaining": "59" } });
    const after = askDiscogs("/c", "t");
    await vi.runAllTimersAsync();
    expect((await after).kind).toBe("ok");
    const next = askDiscogs("/d", "t");
    await vi.advanceTimersByTimeAsync(500);
    expect(fetched.calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(700);
    await next;
    expect(fetched.calls).toHaveLength(3);
  });

  it("pauses a minute when what remains of its minute runs low", async () => {
    vi.advanceTimersByTime(120_000);
    fetched.answer = () =>
      new Response("{}", { status: 200, headers: { "x-discogs-ratelimit-remaining": "3" } });
    const low = askDiscogs("/e", "t");
    await vi.runAllTimersAsync();
    expect((await low).kind).toBe("ok");
    const paused = askDiscogs("/f", "t");
    await vi.runAllTimersAsync();
    expect(await paused).toEqual({ kind: "error", status: 429 });
    expect(fetched.calls).toHaveLength(1);
  });
});
