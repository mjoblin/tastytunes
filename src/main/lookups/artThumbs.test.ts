import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// THE APP'S SMALL COPIES OF A PICTURE: one fetch makes both sizes, the streamer's own art server is
// asked for one picture at a time, and what is kept is found again after a restart.
vi.mock("electron", async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const root = mkdtempSync(join(tmpdir(), "tt-vitest-"));
  // a "picture" here is its width in words; anything else is one the resizer can't read
  const image = (width: number) => ({
    isEmpty: () => !width,
    getSize: () => ({ width }),
    resize: (to: { width: number }) => image(to.width),
    toJPEG: () => Buffer.from(`jpeg ${width}`),
  });
  return {
    app: { getPath: () => root },
    nativeImage: { createFromBuffer: (b: Buffer) => image(Number(b.toString()) || 0) },
  };
});
const fetched: string[] = [];
let at: { now: number; most: number };
let hold: Promise<unknown> | null = null;
let origin: (url: string) => { bytes: Buffer; type: string } | null;
vi.mock("./artFetch", () => ({
  fetchPicture: async (url: string) => {
    fetched.push(url);
    at.most = Math.max(at.most, ++at.now);
    await (hold ?? new Promise((r) => setTimeout(r, 5)));
    at.now--;
    return origin(url);
  },
}));
let thumbs: typeof import("./artThumbs");
const restart = async (): Promise<void> => {
  vi.resetModules();
  thumbs = await import("./artThumbs");
};
const dir = join(app.getPath("userData"), "cache", "art");
const files = (tier: string): string[] =>
  existsSync(join(dir, tier)) ? readdirSync(join(dir, tier)) : [];
const any = (): boolean => true;
const url = (n: number | string): string => `http://10.0.0.8/art/${n}.jpg`;
const thumb = (key: string, tier: "thumb" | "card", from = url(1), device = false) =>
  thumbs.artThumb(key, tier, from, any, device).then((m) => m && `${m.type} ${m.bytes.toString()}`);

beforeEach(async () => {
  rmSync(dir, { recursive: true, force: true });
  await restart();
  fetched.length = 0;
  at = { now: 0, most: 0 };
  hold = null;
  origin = () => ({ bytes: Buffer.from("1400"), type: "image/png" });
});
afterEach(() => vi.restoreAllMocks());

describe("a picture drawn small", () => {
  it("is made in every size from one fetch, whoever asks and whenever", async () => {
    expect(await Promise.all([thumb("a", "thumb"), thumb("a", "card")])).toEqual([
      "image/jpeg jpeg 320",
      "image/jpeg jpeg 480",
    ]);
    expect(await thumb("a", "card")).toBe("image/jpeg jpeg 480");
    expect(fetched).toHaveLength(1);
    expect([files("thumb").length, files("card").length]).toEqual([1, 1]);
    expect(thumbs.artThumbsStats()).toEqual({ entries: 2, bytes: 16 });
  });

  it("is never made larger than it came", async () => {
    origin = () => ({ bytes: Buffer.from("400"), type: "image/png" });
    expect(await thumb("a", "thumb")).toBe("image/jpeg jpeg 320");
    expect(await thumb("a", "card")).toBe("image/jpeg jpeg 400");
  });

  it("is found again after a restart, and made again when its file has gone", async () => {
    await thumb("a", "thumb");
    thumbs.flushArtThumbs();
    await restart();
    expect(await thumb("a", "thumb")).toBe("image/jpeg jpeg 320");
    expect(fetched).toHaveLength(1);
    rmSync(join(dir, "thumb"), { recursive: true });
    expect(await thumb("a", "thumb")).toBe("image/jpeg jpeg 320");
    expect(fetched).toHaveLength(2);
  });

  it("is one per album on the streamer, whatever its address; per address elsewhere", async () => {
    await thumb("a", "thumb", url(1), true);
    await thumb("a", "thumb", url(2), true);
    expect(fetched).toHaveLength(1);
    await thumb("a", "thumb", url(1));
    await thumb("a", "thumb", url(2));
    expect(fetched).toHaveLength(3);
  });

  it("is kept as it came when it can't be resized, unless it is very large", async () => {
    origin = () => ({ bytes: Buffer.from("<svg/>"), type: "image/svg+xml; charset=utf-8" });
    expect(await thumb("a", "thumb")).toContain("<svg/>");
    expect(files("thumb")[0]).toMatch(/\.svg$/);
    origin = () => ({ bytes: Buffer.alloc(2 * 1024 * 1024 + 1, "x"), type: "image/svg+xml" });
    expect(await thumb("b", "thumb")).toContain("xxx");
    expect(files("thumb")).toHaveLength(1);
    await thumb("b", "thumb");
    expect(fetched).toHaveLength(3);
  });

  it("is none when its server has none, and is asked for again next time", async () => {
    origin = () => null;
    expect(await thumb("a", "thumb")).toBeNull();
    expect(thumbs.artThumbsStats().entries).toBe(0);
    origin = () => ({ bytes: Buffer.from("1400"), type: "image/png" });
    expect(await thumb("a", "thumb")).toBe("image/jpeg jpeg 320");
  });

  it("goes when the copies are cleared", async () => {
    await thumb("a", "thumb");
    thumbs.flushArtThumbs();
    expect(thumbs.clearArtThumbs()).toEqual({ entries: 0, bytes: 0 });
    expect([files("thumb"), files("card"), existsSync(join(dir, "index.json"))]).toEqual([
      [],
      [],
      false,
    ]);
    await thumb("a", "thumb");
    expect(fetched).toHaveLength(2);
  });
});

describe("many pictures at once", () => {
  const all = (n: number, device: boolean) =>
    Promise.all(Array.from({ length: n }, (_, i) => thumb(`k${i}`, "thumb", url(i), device)));

  it("are fetched a few at a time, and one at a time from the streamer", async () => {
    await all(9, false);
    expect([at.most, fetched.length]).toEqual([3, 9]);
    at.most = 0;
    fetched.length = 0;
    await all(4, true);
    expect([at.most, fetched.length]).toEqual([1, 4]);
  });

  it("the newest asked for goes first of those waiting", async () => {
    let release = (): void => {};
    hold = new Promise<void>((r) => (release = r));
    const first = all(3, false);
    const rest = ["old", "newer", "newest"].map((k) => thumb(k, "thumb", url(k)));
    await vi.waitFor(() => expect(fetched).toHaveLength(3));
    hold = null;
    release();
    await Promise.all([first, ...rest]);
    expect(fetched.slice(3)).toEqual([url("newest"), url("newer"), url("old")]);
  });
});
