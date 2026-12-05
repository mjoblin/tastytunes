import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A picture that isn't there (an internet address's 404) is answered so again a while without
// asking; a failure, and the local network, are always asked again.
vi.mock("./fetchGuard", () => ({
  allowed: () => Promise.resolve(true),
  localOnly: (host: string) => host.startsWith("192.168."),
}));
vi.mock("../netlog", () => ({
  loggedFetch: (_scope: string, url: string, init: RequestInit) => fetch(url, init),
}));

let fetchPicture: typeof import("./artFetch").fetchPicture;
let asked: string[] = [];
let status = 404;
const limits = { maxBytes: 1_000_000, timeoutMs: 5_000, logged: false };
const trusted = (): boolean => false;

beforeEach(async () => {
  asked = [];
  status = 404;
  vi.stubGlobal("fetch", (url: string | URL) => {
    asked.push(String(url));
    return Promise.resolve(new Response(status === 200 ? "x" : null, { status }));
  });
  vi.resetModules();
  ({ fetchPicture } = await import("./artFetch"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a picture that isn't there", () => {
  it("is asked once a while: the archive's not-there answers its retries", async () => {
    const cover = "https://coverartarchive.org/release-group/x/front-250";
    expect(await fetchPicture(cover, trusted, limits)).toBeNull();
    expect(await fetchPicture(cover, trusted, limits)).toBeNull();
    expect(await fetchPicture(cover, trusted, limits)).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it("is asked again after a failure, and on the local network", async () => {
    status = 503;
    const cover = "https://coverartarchive.org/release-group/y/front-250";
    await fetchPicture(cover, trusted, limits);
    await fetchPicture(cover, trusted, limits);
    expect(asked).toHaveLength(2);
    asked = [];
    status = 404;
    const drive = "http://192.168.1.20:8050/art/12.jpg";
    await fetchPicture(drive, trusted, limits);
    await fetchPicture(drive, trusted, limits);
    expect(asked).toHaveLength(2);
  });

  it("is asked again from a trusted media server reached by a dotted local name", async () => {
    const nas = "http://nas.home.arpa:8200/art/7.jpg";
    const trustsNas = (host: string): boolean => host === "nas.home.arpa";
    await fetchPicture(nas, trustsNas, limits);
    await fetchPicture(nas, trustsNas, limits);
    expect(asked).toHaveLength(2);
  });
});
