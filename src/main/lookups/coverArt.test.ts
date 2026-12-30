import { rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A missing cover asks MusicBrainz which album it is and the Cover Art Archive for the picture, and
// nobody else: Missing album art names those two, and the album's notes are Liner notes' to ask for.

const RG = "5d1a2c0e-0000-4000-8000-0000000000c1";
const PNG = Buffer.from("not really a picture");
let asked: string[] = [];
/** How the archive answers for the cover. */
let archive = 200;

function answer(url: string): Response {
  const json = (body: unknown): Response =>
    new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  if (url.includes("/ws/2/release-group?"))
    return json({
      "release-groups": [
        {
          id: RG,
          title: "Record",
          score: 100,
          "primary-type": "Album",
          "first-release-date": "2001",
          "artist-credit": [{ name: "A Band", artist: { name: "A Band" } }],
        },
      ],
    });
  if (url.includes(`/ws/2/release-group/${RG}`))
    return json({
      genres: [{ name: "rock", count: 3 }],
      relations: [{ type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q12345" } }],
      releases: [],
    });
  if (url.includes("wikidata.org"))
    return json({ entities: { Q12345: { sitelinks: { enwiki: { title: "Record" } } } } });
  if (url.includes("wikipedia.org")) return json({ extract: "Record is an album." });
  if (url.includes("/front-500"))
    return new Response(archive === 200 ? PNG : "", {
      status: archive,
      headers: { "content-type": "image/png" },
    });
  return new Response("{}", { status: 404 });
}
const hosts = (): string[] => [...new Set(asked.map((u) => new URL(u).hostname))];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  rmSync(join(app.getPath("userData"), "cache"), { recursive: true, force: true });
  asked = [];
  archive = 200;
  vi.stubGlobal("fetch", (url: string | URL) => {
    asked.push(String(url));
    return Promise.resolve(answer(String(url)));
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

describe("a missing cover", () => {
  it("asks MusicBrainz for its album once, the archive for its picture, and nobody else", async () => {
    const { fetchCoverArt } = await import("./coverArt");
    expect(await settle(fetchCoverArt("A Band", "Record"))).toMatch(/^data:image\/png/);
    expect(hosts()).toEqual(["musicbrainz.org", "coverartarchive.org"]);
    expect(asked).toHaveLength(2);
  });

  it("the archive lacks is settled, and one it never answered for costs no second search", async () => {
    const { coverArtSettled, fetchCoverArt } = await import("./coverArt");
    archive = 500;
    expect(await settle(fetchCoverArt("A Band", "Record"))).toBeNull();
    expect(coverArtSettled("A Band", "Record")).toBe(false);
    archive = 404;
    expect(await settle(fetchCoverArt("A Band", "Record"))).toBeNull();
    expect(coverArtSettled("A Band", "Record")).toBe(true);
    expect(asked.filter((u) => u.includes("musicbrainz.org"))).toHaveLength(1);
  });

  it("leaves the album's notes unread, for whoever looks to read them without another search", async () => {
    const { fetchCoverArt } = await import("./coverArt");
    const { cachedAlbumInfo, fetchAlbumInfo, knownAlbumGroup } = await import("./albumInfo");
    await settle(fetchCoverArt("A Band", "Record"));
    expect(cachedAlbumInfo("A Band", "Record")).toBeUndefined();
    // the matcher starts from the group the cover found
    expect(knownAlbumGroup("A Band", "Record")).toBe(RG);
    asked = [];
    const notes = await settle(fetchAlbumInfo("A Band", "Record", false, true));
    expect(notes).toMatchObject({ genres: ["rock"], summary: "Record is an album." });
    expect(notes?.incomplete).toBeUndefined();
    expect(asked.some((u) => u.includes("/ws/2/release-group?"))).toBe(false);
    expect(cachedAlbumInfo("A Band", "Record")?.summary).toBe("Record is an album.");
  });
});
