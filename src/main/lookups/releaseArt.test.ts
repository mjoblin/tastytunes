import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { describe, expect, it, vi } from "vitest";
import type { Fetched } from "./mb";
import type { MbReleaseAnswer } from "./releaseMatch";
import { chooseRelease, imagesOf, RELEASE_IMAGES_MAX } from "./releaseArt";

// the network stood in for: MusicBrainz and the archive, each request counted
let asked: string[] = [];
let mbAnswer: (url: string) => Fetched = () => ({ kind: "error" });
vi.mock("./mb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mb")>()),
  mbFetch: (url: string) => {
    asked.push(url);
    return Promise.resolve(mbAnswer(url));
  },
  getJson: (_service: string, url: string) => {
    asked.push(url);
    const id = /\/release\/([^/?]+)/.exec(url)?.[1];
    return Promise.resolve({
      kind: "ok",
      body: {
        images: [{ types: ["Back"], image: `https://coverartarchive.org/release/${id}/2.jpg` }],
      },
    });
  },
}));

const rel = (
  id: string,
  count: number,
  tracks: number,
  over: Record<string, unknown> = {},
): Parameters<typeof chooseRelease>[0][number] => ({
  id,
  status: "Official",
  date: "1997-06-16",
  media: [{ format: "CD", "track-count": tracks }],
  "cover-art-archive": { artwork: count > 0, count, back: count > 1 },
  ...over,
});

describe("the release whose scans stand for the album", () => {
  it("is the edition with the library's track count, then the most scans", () => {
    const releases = [rel("deluxe", 21, 27), rel("plain", 17, 12), rel("rich", 27, 12)];
    expect(chooseRelease(releases, 12)?.id).toBe("rich");
    expect(chooseRelease(releases, 27)?.id).toBe("deluxe");
    // the track count unknown: the most scans
    expect(chooseRelease(releases, null)?.id).toBe("rich");
  });

  it("prefers official, then a back cover, then the earliest, and none without scans", () => {
    expect(
      chooseRelease([rel("bootleg", 30, 12, { status: "Bootleg" }), rel("official", 5, 12)], 12)
        ?.id,
    ).toBe("official");
    expect(
      chooseRelease(
        [rel("late", 4, 12, { date: "2016-01-01" }), rel("early", 4, 12, { date: "1997-01-01" })],
        12,
      )?.id,
    ).toBe("early");
    expect(chooseRelease([rel("bare", 0, 12)], 12)).toBeNull();
  });
});

describe("a release's listing as the export uses it", () => {
  it("keeps the record's own scans in reading order at 1200 px, the raw ones left out", () => {
    const got = imagesOf({
      images: [
        { types: ["Booklet"], image: "b.jpg", thumbnails: { "1200": "b-1200.jpg" } },
        { types: ["Raw/Unedited"], image: "raw.jpg" },
        { types: ["Front"], image: "f.jpg", thumbnails: { large: "f-large.jpg" } },
        { types: ["Back"], comment: " rear ", image: "back.jpg" },
      ],
    });
    expect(got.map((g) => g.url)).toEqual(["f-large.jpg", "back.jpg", "b-1200.jpg"]);
    expect(got[1].comment).toBe("rear");
    const many = imagesOf({
      images: Array.from({ length: 40 }, (_, i) => ({ types: ["Booklet"], image: `${i}.jpg` })),
    });
    expect(many).toHaveLength(RELEASE_IMAGES_MAX);
  });

  it("asks the archive over https, which it lists as http (a redirect fewer, none in the clear)", () => {
    const got = imagesOf({
      images: [
        {
          types: ["Front"],
          image: "http://coverartarchive.org/release/r-1/1.jpg",
          thumbnails: { "1200": "http://coverartarchive.org/release/r-1/1-1200.jpg" },
        },
        { types: ["Back"], image: "http://coverartarchive.org/release/r-1/2.jpg" },
        { types: ["Booklet"], image: "https://elsewhere.example/3.jpg" },
      ],
    });
    expect(got.map((g) => g.url)).toEqual([
      "https://coverartarchive.org/release/r-1/1-1200.jpg",
      "https://coverartarchive.org/release/r-1/2.jpg",
      "https://elsewhere.example/3.jpg",
    ]);
  });
});

describe("a copy matched to its release", () => {
  const blur = JSON.parse(
    readFileSync(
      join(__dirname, "__fixtures__", "musicbrainz-release-blur-the-best-of.json"),
      "utf8",
    ),
  ) as MbReleaseAnswer;
  const RG = blur["release-group"]?.id ?? "";
  const fresh = async () => {
    const data = app.getPath("userData");
    rmSync(join(data, "cache", "releases"), { recursive: true, force: true });
    for (const f of ["releases.json", "releaseart.json"])
      rmSync(join(data, "cache", f), { force: true });
    asked = [];
    vi.resetModules();
    return {
      art: await import("./releaseArt"),
      answers: await import("./releaseAnswers"),
    };
  };

  it("gets its own pressing's scans: one request to the archive, none to MusicBrainz", async () => {
    const { art, answers } = await fresh();
    answers.keepRelease(blur);
    const got = await art.fetchReleaseArt(RG, 18, blur.id);
    expect(asked).toEqual([expect.stringContaining(`coverartarchive.org/release/${blur.id}`)]);
    expect(got).toMatchObject({
      release: `https://musicbrainz.org/release/${blur.id}`,
      country: "XE",
      date: "2000",
      formats: ["CD"],
      tracks: 18,
    });
  });

  it("takes another pressing's when the archive holds none of its own, not asking for it", async () => {
    const { art, answers } = await fresh();
    answers.keepRelease({ ...blur, "cover-art-archive": { artwork: false, count: 0 } });
    mbAnswer = (url) =>
      url.includes(`release-group=${RG}`)
        ? { kind: "ok", body: { releases: [rel("other-pressing", 9, 18)] } }
        : { kind: "error" };
    const got = await art.fetchReleaseArt(RG, 18, blur.id);
    expect(got).toMatchObject({ release: "https://musicbrainz.org/release/other-pressing" });
    expect(asked.some((u) => u.includes(`coverartarchive.org/release/${blur.id}`))).toBe(false);
  });
});
