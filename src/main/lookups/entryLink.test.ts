import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AlbumInfo, ArtistInfo } from "@shared/model";

// An artist or album MusicBrainz links to no Wikidata entry, though the entry names their
// MusicBrainz id: found by it for someone looking, once, with the words and facts it leads to.
const ARTIST = "5b0c1a2e-0000-4000-8000-0000000000a1";
const GROUP = "5b0c1a2e-0000-4000-8000-0000000000a2";

let asked: string[] = [];
let entries = ["Q77"];
/** What doesn't answer: Wikidata's query service, Wikipedia. */
let down: "query" | "article" | null = null;

/** A service's answer; null for one that never comes. */
function answer(url: string): unknown {
  if (url.includes("/ws/2/artist?"))
    return { artists: [{ id: ARTIST, name: "Paper Lanterns", score: 100 }] };
  if (url.includes(`/ws/2/artist/${ARTIST}?`))
    return { id: ARTIST, name: "Paper Lanterns", type: "Group", relations: [] };
  if (url.includes(`/ws/2/release-group/${GROUP}?`))
    return { id: GROUP, title: "Harbor", relations: [] };
  if (url.includes("/ws/2/release?")) return { releases: [] };
  if (url.includes("/sparql")) {
    const bindings = entries.map((id) => ({
      item: { value: `http://www.wikidata.org/entity/${id}` },
    }));
    return down === "query" ? null : { results: { bindings } };
  }
  if (url.includes("EntityData/Q77.json"))
    return { entities: { Q77: { id: "Q77", sitelinks: { enwiki: { title: "Lanterns" } } } } };
  if (url.includes("/page/summary/Lanterns"))
    return down === "article" ? null : { extract: "Words about them." };
  return undefined;
}

const cacheDir = (): string => join(app.getPath("userData"), "cache");
const seed = (file: string, key: string, v: unknown): void =>
  writeFileSync(
    join(cacheDir(), file),
    JSON.stringify({ version: 1, entries: [[key, { v, at: Date.now() }]] }),
  );
/** The queries for an entry by an id (a band's entry is then asked for its members). */
const queries = (): string[] =>
  asked
    .filter((u) => u.includes("/sparql"))
    .map((u) => new URL(u).searchParams.get("query") ?? "")
    .filter((q) => /wdt:P43[46] "/.test(q));

beforeEach(() => {
  mkdirSync(cacheDir(), { recursive: true });
  for (const f of ["artist.json", "album.json", "artistMatchChecked.json"])
    rmSync(join(cacheDir(), f), { force: true });
  asked = [];
  entries = ["Q77"];
  down = null;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  vi.stubGlobal("fetch", (input: string | URL) => {
    asked.push(String(input));
    const body = answer(String(input));
    if (body === null) return Promise.reject(new Error("away"));
    return Promise.resolve(
      new Response(JSON.stringify(body ?? {}), {
        status: body === undefined ? 404 : 200,
        headers: { "content-type": "application/json" },
      }),
    );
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
const artist = async (lane?: "urgent" | "background"): Promise<ArtistInfo | null | undefined> => {
  const { fetchArtistInfo } = await import("./artistInfo");
  return settle(fetchArtistInfo("Paper Lanterns", false, lane));
};
const album = async (): Promise<AlbumInfo | null | undefined> => {
  const { fetchAlbumInfoOfGroup } = await import("./albumInfo");
  return settle(fetchAlbumInfoOfGroup(GROUP));
};

describe("an entry MusicBrainz doesn't link", () => {
  it("is found by an artist's or an album's MusicBrainz id, once", async () => {
    const found = { wikidata: "Q77", summary: "Words about them.", entryAsked: true };
    expect(await artist()).toMatchObject(found);
    expect(await album()).toMatchObject(found);
    expect(queries()).toEqual([
      expect.stringContaining(`wdt:P434 "${ARTIST}"`),
      expect.stringContaining(`wdt:P436 "${GROUP}"`),
    ]);
    asked = [];
    await artist();
    await album();
    expect(asked).toEqual([]);
  });

  it("is none where Wikidata knows no one by the id, or two, and not asked for again", async () => {
    entries = [];
    expect(await artist()).toMatchObject({ wikidata: null, summary: null, entryAsked: true });
    entries = ["Q77", "Q78"];
    expect(await album()).toMatchObject({ wikidata: null, summary: null, entryAsked: true });
    asked = [];
    await artist();
    await album();
    expect(asked).toEqual([]);
  });

  it("left unasked by the background pass, it is asked for on the first look", async () => {
    expect(await artist("background")).toMatchObject({ wikidata: null, summary: null });
    expect(queries()).toEqual([]);
    expect(await artist()).toMatchObject({ wikidata: "Q77", summary: "Words about them." });
  });

  it("fills the words of an answer saved without them, never its photo", async () => {
    const held = { summary: null, wikipediaUrl: null, wikidata: null, wikidataFacts: null };
    seed("artist.json", "paper lanterns", {
      ...held,
      name: "Paper Lanterns",
      musicbrainzUrl: `https://musicbrainz.org/artist/${ARTIST}`,
      image: null,
      musicbrainzFacts: null,
    });
    expect(await artist()).toMatchObject({ summary: "Words about them.", image: null });
    seed("album.json", `rg:${GROUP}`, {
      ...held,
      title: "Harbor",
      year: null,
      type: null,
      label: "Lantern",
      genres: [],
      credits: [],
      musicbrainzUrl: `https://musicbrainz.org/release-group/${GROUP}`,
    });
    // with no releases listed, the label held stands
    expect(await album()).toMatchObject({ summary: "Words about them.", label: "Lantern" });
  });

  it.each(["query", "article"] as const)(
    "is asked for again on a later look where the %s didn't answer",
    async (what) => {
      down = what;
      await album();
      const kept = await artist();
      expect(kept?.summary ?? null).toBeNull();
      down = null;
      // past the last minute's answers, and any pause a refusal began
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(await artist()).toMatchObject({ wikidata: "Q77", summary: "Words about them." });
      expect(await album()).toMatchObject({ wikidata: "Q77", summary: "Words about them." });
    },
  );
});
