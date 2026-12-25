import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  albumAsks: 0,
  mbAsks: 0,
  archiveAsks: 0,
  fileReads: 0,
}));
vi.mock("./albumInfo", async (original) => ({
  ...(await original<typeof import("./albumInfo")>()),
  fetchAlbumInfo: () => {
    h.albumAsks++;
    return Promise.resolve(null);
  },
  albumInfoKnown: (artist: string) => artist === "None Band",
}));
vi.mock("./mb", async (original) => ({
  ...(await original<typeof import("./mb")>()),
  mbFetch: () => {
    h.mbAsks++;
    return Promise.resolve({ kind: "error", status: 503 });
  },
}));
vi.mock("./servicePause", async (original) => ({
  ...(await original<typeof import("./servicePause")>()),
  archiveFetch: () => {
    h.archiveAsks++;
    return Promise.resolve(null);
  },
}));
vi.mock("../media/mediaIndex", async (original) => ({
  ...(await original<typeof import("../media/mediaIndex")>()),
  pools: () => [
    {
      udn: "udn-2",
      albums: ["Alac", "Flac"].map((title) => ({ id: title, title, artist: "File Band" })),
      tracks: ["Alac", "Flac"].map((album) => ({
        id: `track-${album}`,
        title: "One",
        artist: "File Band",
        album,
        parentId: album,
        format: { codec: album.toUpperCase() },
      })),
    },
  ],
}));
vi.mock("../media/upnpBrowser", () => ({
  audioResUrl: () => {
    h.fileReads++;
    return Promise.resolve(null);
  },
}));
vi.mock("../data/persist", async (original) => ({
  ...(await original<typeof import("../data/persist")>()),
  getSettings: () => ({ artFromFiles: true, albumArtLookup: true, radioCovers: true }),
}));

const { COVER_ART_MAX, coverArtSettled, fetchCoverArt } = await import("./coverArt");
const { RADIO_COVERS_MAX, fetchRadioCover, radioCoverKey } = await import("./radioCover");
const { EMBEDDED_ART_MAX, embeddedArtFor } = await import("./embeddedArt");

const COVER = "data:image/jpeg;base64,Q09WRVI=";
const SONG = "data:image/jpeg;base64,U09ORw==";
const PICTURE = { dataUrl: "data:image/jpeg;base64,UElDVFVSRQ==", width: 1400, height: 1400 };
const cacheDir = (): string => join(app.getPath("userData"), "cache");
const legacy = (name: string, entries: [string, unknown][]): void =>
  writeFileSync(
    join(cacheDir(), `${name}.json`),
    JSON.stringify({ version: 1, entries: entries.map(([k, v], i) => [k, { v, at: i + 1 }]) }),
  );

beforeAll(() => {
  mkdirSync(cacheDir(), { recursive: true });
  // the old single files, as a build before kept them: a cover, and a settled none as null
  legacy("coverart", [
    ["kept band|kept record", COVER],
    ["none band|none record", null],
  ]);
  legacy("radiocover", [
    [radioCoverKey("Song Band", "Kept Song"), SONG],
    [radioCoverKey("Song Band", "Lost Song"), { none: Date.now() }],
  ]);
  legacy("embeddedart", [
    ["obj|udn-1|track-1", PICTURE],
    ["obj|udn-1|track-2", null],
    ["alb|udn-2|file band|alac", { none: 1 }],
    ["alb|udn-2|file band|flac", { none: 1 }],
  ]);
});

beforeEach(() => {
  h.albumAsks = 0;
  h.mbAsks = 0;
  h.archiveAsks = 0;
  h.fileReads = 0;
});

describe("the archive's album covers, a file each", () => {
  it("answer from the old file's covers, moved over with its nones, asking nothing outside for a cover; an undated none is asked again", async () => {
    expect(await fetchCoverArt("Kept Band", "Kept Record")).toBe(COVER);
    expect(h.albumAsks + h.archiveAsks).toBe(0);
    // a none from before nones had a date is no verdict (lookups/missLife): asked again, and its
    // answer kept dated
    expect(coverArtSettled("None Band", "None Record")).toBe(false);
    expect(await fetchCoverArt("None Band", "None Record")).toBeNull();
    expect(h.albumAsks).toBe(1);
    expect(coverArtSettled("None Band", "None Record")).toBe(true);
    expect(readdirSync(join(cacheDir(), "coverart"))).toHaveLength(2);
    expect(existsSync(join(cacheDir(), "coverart.json"))).toBe(true);
  });

  it("keep no failed ask as a verdict, and keep far more than the old 120", async () => {
    expect(await fetchCoverArt("Busy Band", "Busy Record")).toBeNull();
    expect(coverArtSettled("Busy Band", "Busy Record")).toBe(false);
    expect(h.albumAsks).toBe(1);
    expect(COVER_ART_MAX).toBeGreaterThan(120);
  });
});

describe("the radio's song covers, a file each", () => {
  it("answer from the old file's covers and dated nones, moved over, asking nothing outside", async () => {
    expect(await fetchRadioCover("Song Band", "Kept Song")).toBe(SONG);
    expect(await fetchRadioCover("Song Band", "Lost Song")).toBeNull();
    expect(h.mbAsks + h.archiveAsks).toBe(0);
    expect(readdirSync(join(cacheDir(), "radiocover"))).toHaveLength(2);
    expect(RADIO_COVERS_MAX).toBeGreaterThan(200);
  });
});

describe("the pictures from the audio files, a file each", () => {
  it("answer from the old file's pictures and nones, moved over, reading no file again", async () => {
    expect(await embeddedArtFor("127.0.0.1", { serverUdn: "udn-1", objectId: "track-1" })).toEqual(
      PICTURE,
    );
    expect(
      await embeddedArtFor("127.0.0.1", { serverUdn: "udn-1", objectId: "track-2" }),
    ).toBeNull();
    expect(h.fileReads).toBe(0);
    expect(readdirSync(join(cacheDir(), "embeddedart"))).toHaveLength(4);
    expect(EMBEDDED_ART_MAX).toBeGreaterThan(80);
  });

  it("read an M4A album kept as having none once more, now that its files are read, and no other's", async () => {
    const ask = (album: string): Promise<unknown> =>
      embeddedArtFor("127.0.0.1", { serverUdn: "udn-2", objectId: `track-${album}` });
    expect(await ask("Flac")).toBeNull();
    expect(h.fileReads).toBe(0);
    expect(await ask("Alac")).toBeNull();
    expect(h.fileReads).toBe(1);
    expect(await ask("Alac")).toBeNull();
    expect(h.fileReads).toBe(1);
  });
});
