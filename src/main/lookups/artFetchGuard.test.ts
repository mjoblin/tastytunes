import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The one picture fetch keeps the address guard's rules (fetchGuard, tested beside it) at its first
// address and at every redirect: a page or a service that names a picture can't have the app ask
// something on the local network for it.
vi.mock("../netlog", () => ({
  USER_AGENT: "TastyTunes/test",
  loggedFetch: (_scope: string, url: string, init: RequestInit) => fetch(url, init),
}));

const limits = { maxBytes: 1_000_000, timeoutMs: 5_000, logged: false };
const OUTSIDE = "https://93.184.216.34/cover.jpg";
const ROUTER = "http://192.168.1.1/admin.jpg";
let asked: string[] = [];
let answers: Record<string, () => Response> = {};
let fetchPicture: typeof import("./artFetch").fetchPicture;

const picture = (): Response =>
  new Response("x", { status: 200, headers: { "content-type": "image/jpeg" } });
const sendsTo = (location: string) => (): Response =>
  new Response(null, { status: 302, headers: { location } });
const nobody = (): boolean => false;

beforeEach(async () => {
  asked = [];
  answers = {};
  vi.stubGlobal("fetch", (url: string | URL) => {
    asked.push(String(url));
    return Promise.resolve((answers[String(url)] ?? picture)());
  });
  vi.resetModules();
  ({ fetchPicture } = await import("./artFetch"));
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a picture on the local network", () => {
  it("is never asked for unless its host is the streamer's or a media server's", async () => {
    for (const url of [
      ROUTER,
      "http://localhost:8080/a.jpg",
      "http://[::1]/a.jpg",
      "http://nas/a.jpg",
    ])
      expect(await fetchPicture(url, nobody, limits)).toBeNull();
    expect(asked).toEqual([]);
    expect(await fetchPicture(ROUTER, (h) => h === "192.168.1.1", limits)).not.toBeNull();
    expect(asked).toEqual([ROUTER]);
  });

  it("is never asked for by way of a redirect, at the first or a later one", async () => {
    answers[OUTSIDE] = sendsTo(ROUTER);
    expect(await fetchPicture(OUTSIDE, nobody, limits)).toBeNull();
    expect(asked).toEqual([OUTSIDE]);
    asked = [];
    const next = "https://93.184.216.35/cover.jpg";
    answers[OUTSIDE] = sendsTo(next);
    answers[next] = sendsTo("http://127.0.0.1:8573/");
    expect(await fetchPicture(OUTSIDE, nobody, limits)).toBeNull();
    expect(asked).toEqual([OUTSIDE, next]);
  });

  it("nor is a streamer's command, trusted as its host is", async () => {
    const streamer = (h: string): boolean => h === "192.168.1.5";
    const volume = "http://192.168.1.5/smoip/zone/state?volume_percent=90";
    answers["http://192.168.1.5/art.jpg"] = sendsTo(volume);
    expect(await fetchPicture(volume, streamer, limits)).toBeNull();
    expect(await fetchPicture("http://192.168.1.5/art.jpg", streamer, limits)).toBeNull();
    expect(asked).toEqual(["http://192.168.1.5/art.jpg"]);
  });
});

describe("a picture on the internet", () => {
  it("is fetched, through a redirect to another host on it", async () => {
    answers[OUTSIDE] = sendsTo("https://93.184.216.35/cover.jpg");
    expect(await fetchPicture(OUTSIDE, nobody, limits)).toMatchObject({ type: "image/jpeg" });
    expect(asked).toHaveLength(2);
  });
});
