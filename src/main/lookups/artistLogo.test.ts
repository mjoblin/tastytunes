import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ArtistInfo, ArtistLogo } from "@shared/model";

const dir = mkdtempSync(join(tmpdir(), "tt-logo-"));
const kept = new Map<string, ArtistLogo | null>();
const fanart = vi.hoisted(() => ({
  answer: null as string[] | null,
  asks: 0,
  pictures: false,
  fetched: [] as string[],
}));

vi.mock("electron", () => ({
  app: { getPath: () => dir },
  nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
}));
const caches = vi.hoisted(
  () => [] as Array<{ stats(): { entries: number; bytes: number }; clear(): void }>,
);
vi.mock("./diskCache", () => ({
  registerCache: (c: (typeof caches)[number]) => void caches.push(c),
  DiskCache: class {
    has = (k: string): boolean => kept.has(k);
    get = (k: string): ArtistLogo | null | undefined => kept.get(k);
    set = (k: string, v: ArtistLogo | null): void => void kept.set(k, v);
    delete = (k: string): void => void kept.delete(k);
    snapshot = (): Array<[string, ArtistLogo]> =>
      [...kept].filter((e): e is [string, ArtistLogo] => e[1] != null);
  },
}));
vi.mock("./fanart", () => ({
  fanartKeySaved: () => Promise.resolve(false),
  // null: fanart.tv didn't answer
  fetchFanartLogos: () => {
    fanart.asks++;
    return Promise.resolve(fanart.answer);
  },
  mbidOf: (u: string | null | undefined) => (u ? "mbid-1" : null),
}));
vi.mock("./commons", () => ({ COMMONS: "https://commons.example" }));
vi.mock("./mb", () => ({ getJson: () => Promise.resolve({ kind: "error" }) }));
vi.mock("./artThumbs", () => ({
  fetchOriginInTurn: (url: string) => {
    fanart.fetched.push(url);
    return Promise.resolve(fanart.pictures ? { raw: Buffer.from(url) } : null);
  },
}));

const MARK = { src: "data:image/png;base64,AA", width: 40, height: 20, source: "fanart.tv" };
const withMbid = { musicbrainzUrl: "https://musicbrainz.org/artist/mbid-1" } as ArtistInfo;

beforeEach(() => {
  kept.clear();
  fanart.answer = null;
  fanart.asks = 0;
  fanart.pictures = false;
  fanart.fetched = [];
});

describe("fanart.tv's logos, tried for one that draws", () => {
  it("goes on to the next when the best can't be drawn, three at most, from one answer", async () => {
    const { fetchArtistLogo } = await import("./artistLogo");
    fanart.answer = ["https://f/1.png", "https://f/2.png", "https://f/3.png", "https://f/4.png"];
    fanart.pictures = true;
    expect(await fetchArtistLogo("Band", withMbid, () => true)).toBeNull();
    expect(fanart.fetched).toEqual(fanart.answer.slice(0, 3));
    expect(fanart.asks).toBe(1);
    // every one of them answered, so none is settled and kept
    expect(kept.get("band|-")).toBeNull();
  });

  it("asks once when fanart.tv doesn't answer, and settles nothing", async () => {
    const { fetchArtistLogo } = await import("./artistLogo");
    expect(await fetchArtistLogo("Band", withMbid, () => true)).toBeNull();
    expect(fanart.asks).toBe(1);
    expect(kept.has("band|-")).toBe(false);
  });
});

describe("an artist's logo kept before its larger copy", () => {
  it("keeps its mark when the one ask again finds a source that didn't answer", async () => {
    const { fetchArtistLogo } = await import("./artistLogo");
    kept.set("band|-", { ...MARK } as ArtistLogo);
    const got = await fetchArtistLogo("Band", withMbid, () => true);
    expect(got).toMatchObject(MARK);
    // left as it was, to be asked again on the next look
    expect(kept.get("band|-")).not.toHaveProperty("large");
  });

  it("keeps its mark, without a larger copy, when every source answered with nothing", async () => {
    const { fetchArtistLogo } = await import("./artistLogo");
    fanart.answer = [];
    kept.set("band|-", { ...MARK } as ArtistLogo);
    const got = await fetchArtistLogo("Band", withMbid, () => true);
    expect(got).toEqual({ ...MARK, large: null });
    expect(kept.get("band|-")).toEqual({ ...MARK, large: null });
  });

  it("asks again for one whose larger copy was kept in the cache itself, and holds it", async () => {
    const { fetchArtistLogo } = await import("./artistLogo");
    const old = { ...MARK, large: { src: "data:image/png;base64,BB", width: 4, height: 2 } };
    kept.set("band|-", old as ArtistLogo);
    expect(await fetchArtistLogo("Band", withMbid, () => true)).toEqual(old);
  });

  it("answers one with its larger copy as a file without asking", async () => {
    const { fetchArtistLogo } = await import("./artistLogo");
    fanart.answer = [];
    const now = {
      ...MARK,
      large: { src: `tt-art://logo/${"c".repeat(24)}.png`, width: 4, height: 2 },
    };
    kept.set("band|-", now as ArtistLogo);
    expect(await fetchArtistLogo("Band", withMbid, () => true)).toEqual(now);
    expect(kept.get("band|-")).toEqual(now);
  });
});

describe("a logo's larger copy on disk", () => {
  it("is read by its address from its folder, and nothing else is", async () => {
    const { readLogoLarge } = await import("./artistLogo");
    const file = `${"d".repeat(24)}.png`;
    const { mkdirSync } = await import("node:fs");
    mkdirSync(join(dir, "artist-logos"), { recursive: true });
    writeFileSync(join(dir, "artist-logos", file), "png");
    const got = await readLogoLarge(`tt-art://logo/${file}`);
    expect(got?.type).toBe("image/png");
    expect(got?.bytes.toString()).toBe("png");
    expect(await readLogoLarge("tt-art://logo/../secrets.json")).toBeNull();
    expect(await readLogoLarge(`tt-art://picked/${file}`)).toBeNull();
    expect(await readLogoLarge(`tt-art://logo/${"e".repeat(24)}.png`)).toBeNull();
  });

  it("is counted with the cached lookups and cleared with them, another file in the folder left", async () => {
    await import("./artistLogo");
    const { existsSync } = await import("node:fs");
    const at = (f: string): string => join(dir, "artist-logos", f);
    writeFileSync(at(`${"f".repeat(24)}.png`), "png");
    writeFileSync(at("notes.txt"), "not a logo");
    const [folder] = caches;
    expect(folder.stats().bytes).toBeGreaterThanOrEqual(3);
    folder.clear();
    expect(folder.stats()).toEqual({ entries: 0, bytes: 0 });
    expect(existsSync(at(`${"f".repeat(24)}.png`))).toBe(false);
    expect(existsSync(at("notes.txt"))).toBe(true);
  });
});
