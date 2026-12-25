import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "tt-whole-"));
vi.mock("electron", () => ({
  app: { getPath: () => dir, getVersion: () => "0.0.0" },
  webContents: { getAllWebContents: () => [] },
}));
vi.mock("node:dns/promises", () => ({
  lookup: () => Promise.resolve([{ address: "93.184.216.34" }]),
}));

const { wholeArt } = await import("./wholeArt");
const { keepMs } = await import("./artFetch");

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const nobody = (): boolean => false;
const streamer = (h: string): boolean => h === "192.168.1.9";
const picture = (headers: Record<string, string> = {}): Response =>
  new Response(new Uint8Array(JPEG), { headers: { "content-type": "image/jpeg", ...headers } });

let asked: string[] = [];
let answer: (url: string) => Response | Promise<Response>;
beforeEach(() => {
  asked = [];
  answer = () => picture();
  vi.stubGlobal("fetch", async (url: string | URL) => {
    asked.push(String(url));
    return answer(String(url));
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("a picture as it is, for a window", () => {
  it("comes as its server sent it, asked for once however many want it at once", async () => {
    const url = "http://192.168.1.9/art/1.jpg";
    const got = await Promise.all([1, 2, 3].map(() => wholeArt(url, streamer)));
    expect(got.map((g) => g?.bytes.equals(JPEG))).toEqual([true, true, true]);
    expect(got[0]?.type).toBe("image/jpeg");
    expect(asked).toEqual([url]);
  });

  it("is refused on the local network from a host the app doesn't know, and as a command", async () => {
    expect(await wholeArt("http://192.168.1.77/art/1.jpg", streamer)).toBeNull();
    expect(await wholeArt("http://127.0.0.1:631/x.png", nobody)).toBeNull();
    expect(await wholeArt("http://192.168.1.9/smoip/zone/state?power=false", streamer)).toBeNull();
    expect(asked).toEqual([]);
  });

  it("is refused when it isn't a picture", async () => {
    answer = () => new Response("<html></html>", { headers: { "content-type": "text/html" } });
    expect(await wholeArt("https://example.com/page", nobody)).toBeNull();
  });

  it("is kept from the internet for as long as its server says, and never from the local network", async () => {
    answer = () => picture({ "cache-control": "public, max-age=86400" });
    for (const url of ["https://example.com/kept.jpg", "http://192.168.1.9/art/2.jpg"]) {
      await wholeArt(url, streamer);
      expect((await wholeArt(url, streamer))?.bytes.equals(JPEG)).toBe(true);
    }
    expect(asked).toEqual([
      "https://example.com/kept.jpg",
      "http://192.168.1.9/art/2.jpg",
      "http://192.168.1.9/art/2.jpg",
    ]);
  });

  it("isn't kept when it may not be, nor under an address that led elsewhere for now", async () => {
    await wholeArt("https://example.com/silent.jpg", nobody);
    await wholeArt("https://example.com/silent.jpg", nobody);
    expect(asked).toHaveLength(2);
    asked = [];
    answer = (url) =>
      url.endsWith("/now")
        ? new Response(null, { status: 302, headers: { location: "https://example.com/a.jpg" } })
        : picture({ "cache-control": "max-age=86400" });
    await wholeArt("https://example.com/now", nobody);
    await wholeArt("https://example.com/now", nobody);
    expect(asked).toHaveLength(4);
  });

  it("asks one host for six at a time, the newest waiting first", async () => {
    const go: Array<() => void> = [];
    answer = () => new Promise<Response>((r) => go.push(() => r(picture())));
    const all = Array.from({ length: 9 }, (_, i) =>
      wholeArt(`http://192.168.1.9/${i}.jpg`, streamer),
    );
    await vi.waitFor(() => expect(go).toHaveLength(6));
    go[0]();
    await vi.waitFor(() => expect(asked).toHaveLength(7));
    expect(asked[6]).toBe("http://192.168.1.9/8.jpg");
    for (let i = 1; i < 9; i++) {
      await vi.waitFor(() => expect(go.length).toBeGreaterThan(i));
      go[i]();
    }
    expect((await Promise.all(all)).every(Boolean)).toBe(true);
  });
});

describe("how long an answer may be reused", () => {
  const now = Date.parse("2026-01-11T00:00:00Z");
  const of = (h: Record<string, string>): number => keepMs(new Headers(h), now) / 1000;
  it("reads the headers as a browser does", () => {
    expect(of({ "cache-control": "public, max-age=3600" })).toBe(3600);
    expect(of({ "cache-control": "no-cache, max-age=3600" })).toBe(0);
    expect(of({ "cache-control": "no-store" })).toBe(0);
    expect(of({ expires: "Sun, 11 Jan 2026 01:00:00 GMT" })).toBe(3600);
    expect(of({ expires: "0" })).toBe(0);
    expect(of({ "last-modified": "Thu, 01 Jan 2026 00:00:00 GMT" })).toBe(86400);
    expect(of({})).toBe(0);
  });
  it("never keeps one past a month, whatever its server says", () => {
    expect(of({ "cache-control": "max-age=31536000" })).toBe(30 * 86400);
  });
});
