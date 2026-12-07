import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Fetched } from "./mb";

// Wikimedia's 429 carries Retry-After: until then no Wikimedia request is sent. The pause is
// module state, so each test takes a fresh copy, on a fake clock and a fake fetch.
let getJson: (service: "wikidata" | "wikipedia" | "musicbrainz", url: string) => Promise<Fetched>;
let retryAfterMs: (h: string | null, now?: number) => number | null;
let sent: { url: string; at: number }[] = [];
let refuse: (url: string) => string | null = () => null;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  sent = [];
  refuse = () => null;
  vi.stubGlobal("fetch", (url: string | URL) => {
    sent.push({ url: String(url), at: Date.now() });
    const after = refuse(String(url));
    return Promise.resolve(
      after != null
        ? new Response("slow down", { status: 429, headers: { "retry-after": after } })
        : new Response("{}", { status: 200, headers: { "content-type": "application/json" } }),
    );
  });
  vi.resetModules();
  ({ getJson } = await import("./mb"));
  ({ retryAfterMs } = await import("./servicePause"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Wikimedia's Retry-After", () => {
  it("reads seconds or an HTTP date, and nothing else", () => {
    expect(retryAfterMs("3")).toBe(3000);
    const now = Date.parse("2026-11-29T07:00:00Z");
    expect(retryAfterMs("Sun, 29 Nov 2026 07:00:20 GMT", now)).toBe(20_000);
    expect(retryAfterMs("soon")).toBeNull();
    expect(retryAfterMs(null)).toBeNull();
  });

  it("waits a short pause out and asks again once", async () => {
    let first = true;
    refuse = (u) => (u.includes("/Q1") && first ? ((first = false), "2") : null);
    const got = getJson("wikidata", "http://wd/wiki/Special:EntityData/Q1.json");
    await vi.runAllTimersAsync();
    expect((await got).kind).toBe("ok");
    expect(sent.length).toBe(2);
    expect(sent[1].at - sent[0].at).toBeGreaterThanOrEqual(2000);
  });

  it("sends nothing to Wikimedia during a long pause, and leaves MusicBrainz alone", async () => {
    refuse = (u) => (u.includes("/Q1") ? "120" : null);
    const refused = getJson("wikidata", "http://wd/wiki/Special:EntityData/Q1.json");
    await vi.runAllTimersAsync();
    expect(await refused).toEqual({ kind: "error", status: 429 });
    expect(sent.length).toBe(1);
    // within the pause: another Wikimedia host answers as a failure, unsent
    const article = getJson("wikipedia", "http://wiki/api/rest_v1/page/summary/X");
    await vi.runAllTimersAsync();
    expect((await article).kind).toBe("error");
    expect(sent.length).toBe(1);
    const mb = getJson("musicbrainz", "http://mb/ws/2/artist?query=x");
    await vi.runAllTimersAsync();
    expect((await mb).kind).toBe("ok");
    expect(sent.length).toBe(2);
    // after it, Wikimedia is asked again
    vi.advanceTimersByTime(121_000);
    const later = getJson("wikipedia", "http://wiki/api/rest_v1/page/summary/X");
    await vi.runAllTimersAsync();
    expect((await later).kind).toBe("ok");
    expect(sent.length).toBe(3);
  });
});

// The pause a picture's address keeps (0.18.0): Wikimedia's picture hosts share Wikimedia's one
// limit with its articles and entries, the archive keeps its own, and any other host none.
describe("the pause a picture's address keeps", () => {
  it("is Wikimedia's for its picture hosts, the archive's for the archive, else none", async () => {
    const { pauseOfUrl } = await import("./servicePause");
    expect(pauseOfUrl(new URL("https://upload.wikimedia.org/wikipedia/commons/a/ab/x.jpg"))).toBe(
      "wikimedia",
    );
    expect(pauseOfUrl(new URL("https://commons.wikimedia.org/wiki/Special:FilePath/x.jpg"))).toBe(
      "wikimedia",
    );
    expect(pauseOfUrl(new URL("https://coverartarchive.org/release-group/x/front-250"))).toBe(
      "caa",
    );
    expect(pauseOfUrl(new URL("https://notwikimedia.org/x.jpg"))).toBeNull();
    expect(pauseOfUrl(new URL("http://192.168.1.20:9000/art/1.jpg"))).toBeNull();
  });
});
