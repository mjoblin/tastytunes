import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { editionGroup, type MbEdition } from "./albumInfo";

// An album played by one of its editions' names, which MusicBrainz files as a release of the album
// ("Harbor Lights (Deluxe)", or a name all its own): a search over release groups finds nothing, and
// the release's own group is the album's (lookups/albumInfo byEdition).

const HARBOR = "6e2b0c1a-0000-4000-8000-000000000001";
const SINGLE = "6e2b0c1a-0000-4000-8000-000000000002";
const OTHERS = "6e2b0c1a-0000-4000-8000-000000000003";

const credit = (name: string) => [{ name, artist: { name } }];
const release = (title: string, group: string, more: Partial<MbEdition> = {}): MbEdition => ({
  title,
  score: 100,
  "artist-credit": credit("The Band"),
  "release-group": { id: group, title: "Harbor Lights", "primary-type": "Album" },
  ...more,
});

describe("the release group of an edition's name", () => {
  it("is the release titled so, before one titled as the album without its edition's words", () => {
    const plain = release("Harbor Lights", SINGLE, {
      "release-group": { id: SINGLE, title: "Harbor Lights", "primary-type": "Single" },
    });
    expect(
      editionGroup(
        [plain, release("Harbor Lights (Deluxe)", HARBOR)],
        "The Band",
        "Harbor Lights (Deluxe)",
      )?.id,
    ).toBe(HARBOR);
    // no edition spelled so: the album's own release, an album before a single
    expect(
      editionGroup(
        [plain, release("Harbor Lights", HARBOR)],
        "The Band",
        "Harbor Lights (Deluxe Edition)",
      )?.id,
    ).toBe(HARBOR);
  });

  it("reads a name all its own, whatever marks it is spelled with", () => {
    expect(
      editionGroup(
        [release("Harbor Lights…One Last Time", HARBOR)],
        "The Band",
        "Harbor Lights...One Last Time",
      ),
    ).toMatchObject({ id: HARBOR, title: "Harbor Lights" });
  });

  it("is never another artist's, another title's, or a poor match's", () => {
    const album = "Harbor Lights (Deluxe)";
    expect(
      editionGroup(
        [
          release(album, OTHERS, { "artist-credit": credit("Someone Else") }),
          release("Harbor Lights Live", OTHERS),
          release(album, OTHERS, { score: 20 }),
        ],
        "The Band",
        album,
      ),
    ).toBeNull();
  });
});

let asked: string[] = [];
let releases: MbEdition[] = [];
let releaseStatus = 200;

const cacheDir = (): string => join(app.getPath("userData"), "cache");
const kindOf = (url: string): string => new URL(url).pathname.replace(/^\/ws\/2\//, "");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  mkdirSync(cacheDir(), { recursive: true });
  rmSync(join(cacheDir(), "album.json"), { force: true });
  asked = [];
  releases = [release("Harbor Lights (Deluxe)", HARBOR)];
  releaseStatus = 200;
  vi.stubGlobal("fetch", (input: string | URL) => {
    const url = String(input);
    if (!url.includes("/sparql")) asked.push(kindOf(url));
    const json = (status: number, body: unknown): Promise<Response> =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { "content-type": "application/json" },
        }),
      );
    if (kindOf(url) === "release-group") return json(200, { "release-groups": [] });
    // the group's releases, for its label (not the search by the edition's name)
    if (url.includes("release?release-group=")) {
      asked.pop();
      return json(200, { releases: [{ "label-info": [{ label: { name: "Lantern" } }] }] });
    }
    if (kindOf(url) === "release") return json(releaseStatus, { releases });
    if (kindOf(url) === `release-group/${HARBOR}`)
      return json(200, {
        title: "Harbor Lights",
        "first-release-date": "2021-05-07",
        "primary-type": "Album",
        relations: [],
      });
    return json(404, {});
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

const ARTIST = "The Band";
const EDITION = "Harbor Lights (Deluxe)";
const LOOKING = [false, true] as const;

describe("an album looked at by an edition's name", () => {
  it("is found by its release, with the album's own year and kind, and kept", async () => {
    const { fetchAlbumInfo, knownAlbumGroup } = await import("./albumInfo");
    const a = await settle(fetchAlbumInfo(ARTIST, EDITION, ...LOOKING));
    expect(a).toMatchObject({
      title: "Harbor Lights",
      year: "2021",
      type: "Album",
      label: "Lantern",
    });
    expect(a?.musicbrainzUrl).toBe(`https://musicbrainz.org/release-group/${HARBOR}`);
    expect(asked).toEqual(["release-group", "release", `release-group/${HARBOR}`]);
    asked = [];
    expect(await settle(fetchAlbumInfo(ARTIST, EDITION, ...LOOKING))).toMatchObject({
      year: "2021",
    });
    expect(asked).toEqual([]);
    expect(knownAlbumGroup(ARTIST, EDITION)).toBe(HARBOR);
  });

  it("is found where the search's miss was kept before editions were asked for", async () => {
    writeFileSync(
      join(cacheDir(), "album.json"),
      JSON.stringify({
        version: 1,
        entries: [["the band|harbor lights (deluxe)", { v: null, at: Date.now(), m: Date.now() }]],
      }),
    );
    const { fetchAlbumInfo } = await import("./albumInfo");
    const a = await settle(fetchAlbumInfo(ARTIST, EDITION, ...LOOKING));
    expect(a?.title).toBe("Harbor Lights");
    expect(asked).toEqual(["release", `release-group/${HARBOR}`]);
  });

  it("asks nothing more for a cover alone, and settles a name MusicBrainz has nowhere", async () => {
    const { fetchAlbumInfo } = await import("./albumInfo");
    expect(await settle(fetchAlbumInfo(ARTIST, EDITION))).toBeNull();
    expect(asked).toEqual(["release-group"]);
    releases = [];
    asked = [];
    expect(await settle(fetchAlbumInfo(ARTIST, EDITION, ...LOOKING))).toBeNull();
    expect(await settle(fetchAlbumInfo(ARTIST, EDITION, ...LOOKING))).toBeNull();
    expect(asked).toEqual(["release"]);
  });

  it("left unanswered, it says so and is asked again", async () => {
    const { fetchAlbumInfo } = await import("./albumInfo");
    releaseStatus = 503;
    expect(await settle(fetchAlbumInfo(ARTIST, EDITION, ...LOOKING))).toBeUndefined();
    releaseStatus = 200;
    await vi.advanceTimersByTimeAsync(120_000);
    expect((await settle(fetchAlbumInfo(ARTIST, EDITION, ...LOOKING)))?.title).toBe(
      "Harbor Lights",
    );
  });
});
