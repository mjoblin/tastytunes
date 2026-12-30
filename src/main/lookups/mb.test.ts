import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hitsWithoutVideos, type Fetched } from "./mb";

// The gate keeps its queue and pause in module state, so each test takes a fresh copy, on a
// fake clock (the pace is seconds) and a fake fetch that logs when each request went out.
let mbFetch: typeof import("./mb").mbFetch;
let log: { url: string; at: number }[] = [];
let plan: (url: string) => number = () => 200;
/** What a refusal's headers say: nothing, or whose limit it is and how soon to ask again. */
let said: Record<string, string> = {};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
  log = [];
  plan = () => 200;
  said = {};
  vi.stubGlobal("fetch", (url: string | URL) => {
    log.push({ url: String(url), at: Date.now() });
    const status = plan(String(url));
    return Promise.resolve(
      new Response(status === 200 ? "{}" : "no", {
        status,
        headers: { "content-type": "application/json", ...(status === 503 ? said : {}) },
      }),
    );
  });
  vi.resetModules();
  ({ mbFetch } = await import("./mb"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("mbFetch", () => {
  it("serves an urgent request ahead of every waiting speculative one", async () => {
    const order: string[] = [];
    const speculative = ["a", "b", "c"].map((u) =>
      mbFetch(`http://mb/${u}`).then(() => order.push(u)),
    );
    const urgent = mbFetch("http://mb/u", true).then(() => order.push("u"));
    await vi.runAllTimersAsync();
    await Promise.all([...speculative, urgent]);
    expect(order.join("")).toBe("aubc");
  });

  it("pauses on a 503, retries the refused request once after the pause, and is back at the plain pace after the success", async () => {
    let first = true;
    plan = (u) => (u.endsWith("/x") && first ? ((first = false), 503) : 200);
    const x = mbFetch("http://mb/x");
    await vi.runAllTimersAsync();
    const got = await x;
    const xs = log.filter((l) => l.url.endsWith("/x"));
    const y = mbFetch("http://mb/y");
    await vi.runAllTimersAsync();
    await y;
    const ys = log.filter((l) => l.url.endsWith("/y"));
    expect(got.kind).toBe("ok");
    expect(xs).toHaveLength(2);
    const gap = xs[1].at - xs[0].at;
    expect(gap).toBeGreaterThanOrEqual(1900);
    expect(gap).toBeLessThan(3500);
    expect(ys).toHaveLength(1);
    expect(ys[0].at - xs[xs.length - 1].at).toBeLessThan(1700);
  });

  it("answers the oldest of more than eight waiting speculative requests dropped at once, unsent", async () => {
    void mbFetch("http://mb/hold");
    const waiting = Array.from({ length: 10 }, (_, i) => mbFetch(`http://mb/w${i}`));
    const soon = (p: Promise<Fetched>): Promise<Fetched | { kind: "timeout" }> =>
      Promise.race([
        p,
        new Promise<{ kind: "timeout" }>((r) => setTimeout(() => r({ kind: "timeout" }), 300)),
      ]);
    const firstSoon = soon(waiting[0]);
    const secondSoon = soon(waiting[1]);
    const thirdSoon = soon(waiting[2]);
    await vi.advanceTimersByTimeAsync(300);
    expect(await firstSoon).toEqual({ kind: "error", dropped: true });
    expect(await secondSoon).toEqual({ kind: "error", dropped: true });
    expect(await thirdSoon).toEqual({ kind: "timeout" });
    expect(log.some((l) => /\/w[01]$/.test(l.url))).toBe(false);
  });
});

describe("mbFetch shares what it asks", () => {
  const sent = (end: string): number => log.filter((l) => l.url.endsWith(end)).length;

  it("asks an address once while it waits, each caller answered with its own copy", async () => {
    void mbFetch("http://mb/hold");
    const a = mbFetch("http://mb/same");
    const b = mbFetch("http://mb/same");
    await vi.runAllTimersAsync();
    const [ga, gb] = await Promise.all([a, b]);
    expect(sent("/same")).toBe(1);
    expect(ga).toEqual(gb);
    expect(ga.kind === "ok" && gb.kind === "ok" && ga.body !== gb.body).toBe(true);
  });

  it("shares a real answer with an identical ask for a minute, then asks again", async () => {
    const ask = async (): Promise<Fetched> => {
      const got = mbFetch("http://mb/again");
      await vi.runAllTimersAsync();
      return got;
    };
    await ask();
    await vi.advanceTimersByTimeAsync(59_000);
    expect((await ask()).kind).toBe("ok");
    expect(sent("/again")).toBe(1);
    await vi.advanceTimersByTimeAsync(2_000);
    await ask();
    expect(sent("/again")).toBe(2);
  });

  it("asks again inside the minute for a refresh someone pressed, and shares that answer", async () => {
    const ask = async (fresh?: boolean): Promise<void> => {
      const got = mbFetch("http://mb/fresh", true, fresh);
      await vi.runAllTimersAsync();
      await got;
    };
    await ask();
    await ask(true);
    expect(sent("/fresh")).toBe(2);
    await ask();
    expect(sent("/fresh")).toBe(2);
  });

  it("keeps none of the background lane's answers to share (the pass's whole releases)", async () => {
    const ask = async (lane: boolean | "background"): Promise<void> => {
      const got = mbFetch("http://mb/pass", lane);
      await vi.runAllTimersAsync();
      await got;
    };
    await ask("background");
    await ask(true);
    // the pass's answer was not kept: the look asked again, and its own answer is shared
    expect(sent("/pass")).toBe(2);
    await ask(true);
    expect(sent("/pass")).toBe(2);
  });

  it("never drops the album pass's background request to make room for covers", async () => {
    void mbFetch("http://mb/hold", true);
    const pass = mbFetch("http://mb/pass-release", "background");
    const covers = Array.from({ length: 12 }, (_, i) => mbFetch(`http://mb/cover${i}`));
    await vi.runAllTimersAsync();
    expect((await pass).kind).toBe("ok");
    // the oldest covers were dropped, the newest eight kept
    const got = await Promise.all(covers);
    expect(got.filter((g) => g.kind === "error").length).toBe(4);
  });

  it("keeps no refusal: an address refused twice is asked again by the next ask", async () => {
    plan = (u) => (u.endsWith("/busy") ? 503 : 200);
    const first = mbFetch("http://mb/busy");
    await vi.runAllTimersAsync();
    expect((await first).kind).toBe("error");
    plan = () => 200;
    const second = mbFetch("http://mb/busy");
    await vi.runAllTimersAsync();
    expect((await second).kind).toBe("ok");
    expect(sent("/busy")).toBe(3);
  });

  it("moves a waiting speculative ask up when an urgent one joins it, never dropped", async () => {
    void mbFetch("http://mb/hold");
    const a = mbFetch("http://mb/a");
    const b = mbFetch("http://mb/b");
    const joined = mbFetch("http://mb/b", true);
    const more = Array.from({ length: 9 }, (_, i) => mbFetch(`http://mb/m${i}`));
    await vi.runAllTimersAsync();
    expect((await b).kind).toBe("ok");
    expect((await joined).kind).toBe("ok");
    // a, the oldest waiting speculative ask, is dropped as the lane overflows; b went urgent
    expect(await a).toEqual({ kind: "error", dropped: true });
    expect(log.slice(0, 2).map((l) => l.url)).toEqual(["http://mb/hold", "http://mb/b"]);
    await Promise.all(more);
  });
});

describe("mbFetch's background lane", () => {
  const at = (end: string): number => log.find((l) => l.url.endsWith(end))?.at ?? NaN;

  it("goes behind the covers on screen, two seconds after the request before it", async () => {
    void mbFetch("http://mb/hold");
    const bg = mbFetch("http://mb/bg", "background");
    const cover = mbFetch("http://mb/cover");
    await vi.runAllTimersAsync();
    await Promise.all([bg, cover]);
    expect(log.map((l) => l.url.replace("http://mb/", ""))).toEqual(["hold", "cover", "bg"]);
    expect(at("/cover") - at("/hold")).toBeLessThan(1500);
    expect(at("/bg") - at("/cover")).toBeGreaterThanOrEqual(2000);
  });

  it("waits ten seconds after the last lookup someone asked for, one asked meanwhile going at once", async () => {
    await mbFetch("http://mb/u1", true);
    const bg = mbFetch("http://mb/bg", "background");
    await vi.advanceTimersByTimeAsync(3000);
    expect(log.some((l) => l.url.endsWith("/bg"))).toBe(false);
    const u2 = mbFetch("http://mb/u2", true);
    await vi.advanceTimersByTimeAsync(50);
    expect((await u2).kind).toBe("ok");
    expect(at("/u2") - at("/u1")).toBeLessThan(3500);
    await vi.runAllTimersAsync();
    expect((await bg).kind).toBe("ok");
    expect(at("/bg") - at("/u2")).toBeGreaterThanOrEqual(10_000);
    expect(at("/bg") - at("/u2")).toBeLessThan(11_000);
  });
});

describe("mbFetch while MusicBrainz is busy with everyone", () => {
  const BUSY = { "x-ratelimit-who": "global", "retry-after": "1" };
  const times = (end: string): number[] => log.filter((l) => l.url.endsWith(end)).map((l) => l.at);
  const gaps = (end: string): number[] =>
    times(end)
      .slice(1)
      .map((at, i) => at - times(end)[i]);
  /** Refuses an address's first `n` requests. */
  const refuse = (n: number): void => {
    plan = (u) => (log.filter((l) => l.url === u).length <= n ? 503 : 200);
  };
  const ask = async (lane: boolean | "background"): Promise<Fetched> => {
    const got = mbFetch("http://mb/x", lane);
    await vi.runAllTimersAsync();
    return got;
  };

  it("asks again after its own one second, at the plain pace, for a lookup someone waits on", async () => {
    said = BUSY;
    refuse(3);
    expect((await ask(true)).kind).toBe("ok");
    expect(gaps("/x")).toEqual([1100, 1100, 1100]);
  });

  it("stops at the fourth refusal", async () => {
    said = BUSY;
    refuse(99);
    expect(await ask(true)).toMatchObject({ kind: "error", status: 503 });
    expect(times("/x")).toHaveLength(4);
  });

  it("waits as long as it says", async () => {
    said = { ...BUSY, "retry-after": "5" };
    refuse(1);
    expect((await ask(true)).kind).toBe("ok");
    expect(gaps("/x")).toEqual([5000]);
  });

  it("keeps the long pause and the one retry for what no one waits on", async () => {
    said = BUSY;
    refuse(99);
    expect((await ask(false)).kind).toBe("error");
    expect(gaps("/x")).toEqual([2000]);
  });

  it("keeps them for every lookup when the refusal is of our own pace", async () => {
    said = { "x-ratelimit-who": "ip", "retry-after": "1" };
    refuse(99);
    expect((await ask(true)).kind).toBe("error");
    expect(gaps("/x")).toEqual([2000]);
  });

  it("never holds up a lookup someone waits on through a background one's pause", async () => {
    said = BUSY;
    plan = (u) => (u.endsWith("/pass") && times("/pass").length <= 1 ? 503 : 200);
    // the wait before the first background request, then its refusal
    const pass = mbFetch("http://mb/pass", "background");
    await vi.advanceTimersByTimeAsync(100);
    expect(times("/pass")).toHaveLength(1);
    const looked = mbFetch("http://mb/looked", true);
    await vi.runAllTimersAsync();
    expect((await looked).kind).toBe("ok");
    expect((await pass).kind).toBe("ok");
    expect(times("/looked")[0] - times("/pass")[0]).toBe(1100);
    expect(times("/pass")[1] - times("/looked")[0]).toBeGreaterThanOrEqual(10_000);
  });
});

describe("hitsWithoutVideos: a video never sets the scale for the hits kept", () => {
  // "Song 2" by Blur on "Blur: The Best Of": a video of it tops the search, the recording itself,
  // on hundreds of releases, lands at 55
  const video = { id: "2c5917b2", title: "Song 2", score: 100, video: true };
  const audio = { id: "b39b7227", title: "Song 2", score: 55 };
  const same = (h: { title: string }) => h.title.toLowerCase() === "song 2";

  it("keeps the recording a video topped, judged against the best of what remains", () => {
    expect(hitsWithoutVideos([video, audio], same).map((h) => h.id)).toEqual(["b39b7227"]);
  });

  it("never promotes a weak hit that isn't the same song", () => {
    const other = { id: "x", title: "Song 2 (Remix Edit)", score: 50 };
    expect(hitsWithoutVideos([video, audio, other], same).map((h) => h.id)).toEqual(["b39b7227"]);
  });

  it("leaves the bar as it was when no video topped the search", () => {
    const weak = { id: "w", title: "Song 2", score: 55 };
    const strong = { id: "s", title: "Song 2", score: 100 };
    expect(hitsWithoutVideos([strong, weak], same).map((h) => h.id)).toEqual(["s"]);
    expect(hitsWithoutVideos([video], same)).toEqual([]);
  });
});

describe("wikipediaFromRels: the article a set of links leads to", () => {
  const link = (type: string, resource: string) => ({ type, url: { resource } });
  const german = link("wikipedia", "https://de.wikipedia.org/wiki/Die_Band");
  const english = link("wikipedia", "https://en.wikipedia.org/wiki/The_Band%20(group)");
  const entry = link("wikidata", "https://www.wikidata.org/wiki/Q42");
  let asked: string[] = [];
  const read = async (...rels: ReturnType<typeof link>[]) => {
    asked = [];
    vi.stubGlobal("fetch", (url: string | URL) => {
      const u = String(url);
      asked.push(u);
      const body = u.includes("wikidata.org")
        ? { entities: { Q42: { sitelinks: { enwiki: { title: "The Band (group)" } } } } }
        : { extract: `about ${decodeURIComponent(u.split("/summary/")[1] ?? "")}` };
      return Promise.resolve(
        new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } }),
      );
    });
    const { wikipediaFromRels } = await import("./mb");
    const got = wikipediaFromRels(rels);
    await vi.runAllTimersAsync();
    return got;
  };

  it("is the English one, whatever other languages are linked beside it", async () => {
    expect((await read(german, english)).summary).toBe("about The_Band (group)");
    expect(asked).toHaveLength(1);
  });

  it("is found through Wikidata where only another language's is linked", async () => {
    expect((await read(german, entry)).summary).toBe("about The Band (group)");
  });

  it("is none, and settled, where another language's is all there is", async () => {
    expect(await read(german)).toMatchObject({ summary: null, definitive: true });
    expect(asked).toEqual([]);
  });
});
