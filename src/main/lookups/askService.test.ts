import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ONE REQUEST UNDER ITS SERVICE'S PAUSE: how often it is sent, how long it waits, and when it is
// given up, against a service that says when to come back. The clock is the test's.
let askPaused: (typeof import("./askService"))["askPaused"];
let PAUSE_MAX_MS: number;
let inTurn: (typeof import("./askService"))["inTurn"];
let sent: number[];
let answers: Response[];
const send = (): Promise<Response> => {
  sent.push(Date.now());
  return Promise.resolve(answers.shift() ?? new Response("ok"));
};
const refusal = (after: string | null, status = 429): Response =>
  new Response("busy", { status, headers: after === null ? {} : { "retry-after": after } });
/** What came of it, and how long after the start each send was. */
async function run(
  opts?: Parameters<typeof askPaused>[2],
  group: NonNullable<Parameters<typeof askPaused>[0]> = "caa",
) {
  const start = Date.now();
  let got: Response | null | undefined;
  void askPaused(group, send, opts).then((r) => (got = r));
  for (let i = 0; i < 400 && got === undefined; i++) await vi.advanceTimersByTimeAsync(100);
  return {
    status: got === undefined ? "waiting" : (got?.status ?? null),
    at: sent.map((t) => t - start),
  };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  ({ askPaused, inTurn, PAUSE_MAX_MS } = await import("./askService"));
  sent = [];
  answers = [];
});
afterEach(() => vi.useRealTimers());

describe("a request to a service that pauses", () => {
  it("is sent once when it is answered, whatever else it is answered", async () => {
    answers = [new Response("no", { status: 404 })];
    expect(await run()).toEqual({ status: 404, at: [0] });
  });

  it("is sent again after the pause it was told, twice in all", async () => {
    answers = [refusal("3")];
    expect(await run()).toEqual({ status: 200, at: [0, 3000] });
    sent = [];
    answers = [refusal("1"), refusal("1"), refusal("1")];
    expect(await run()).toMatchObject({ status: 429, at: [0, 1000] });
  });

  it("is sent as many times as it asks to be", async () => {
    answers = [refusal("1"), refusal("1"), refusal("1")];
    expect(await run({ tries: 4 })).toEqual({ status: 200, at: [0, 1000, 2000, 3000] });
    vi.advanceTimersByTime(60_000);
    sent = [];
    answers = [refusal("1")];
    expect(await run({ tries: 1 })).toEqual({ status: 429, at: [0] });
  });

  it("waits the service's usual pause when none is named", async () => {
    answers = [refusal(null)];
    expect(await run()).toEqual({ status: 200, at: [0, 2000] });
    sent = [];
    answers = [refusal(null)];
    expect(await run({}, "wikimedia")).toEqual({ status: 200, at: [0, 5000] });
  });

  it("waits out a 503 that names a pause, and leaves one in trouble alone a while", async () => {
    answers = [refusal("2", 503)];
    expect(await run()).toEqual({ status: 200, at: [0, 2000] });
    sent = [];
    // a service in trouble: that is the answer, and the next request keeps away
    answers = [refusal(null, 503)];
    expect(await run()).toEqual({ status: 503, at: [0] });
    sent = [];
    const next = await run();
    expect(next.status).toBe(200);
    expect(next.at[0]).toBeGreaterThan(1500);
  });

  it("reads the time to come back from a service's own count when it names none", async () => {
    const counted = (headers: Record<string, string>, status = 429): Response =>
      new Response("busy", { status, headers });
    answers = [counted({ "x-ratelimit-reset-in": "3" })];
    expect(await run({}, "listenbrainz")).toEqual({ status: 200, at: [0, 3000] });
    vi.advanceTimersByTime(60_000);
    sent = [];
    // a time by the clock, and a 403 that is a limit reached: too far off to wait for
    const at = String(Math.ceil(Date.now() / 1000) + 1800);
    answers = [counted({ "x-ratelimit-remaining": "0", "x-ratelimit-reset": at }, 403)];
    expect(await run({}, "github")).toEqual({ status: 403, at: [0] });
    sent = [];
    expect(await run({}, "github")).toEqual({ status: null, at: [] });
    vi.advanceTimersByTime(1_801_000);
    // any other 403 is about the request, and holds nothing back
    answers = [counted({}, 403)];
    expect(await run({}, "github")).toEqual({ status: 403, at: [0] });
    sent = [];
    expect(await run({}, "github")).toEqual({ status: 200, at: [0] });
  });

  it("waits for a count that has run out to start over, before it is refused", async () => {
    answers = [
      new Response("ok", {
        headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset-in": "4" },
      }),
    ];
    expect(await run({}, "listenbrainz")).toEqual({ status: 200, at: [0] });
    sent = [];
    const next = await run({}, "listenbrainz");
    expect(next.at[0]).toBeGreaterThan(3500);
  });

  it("comes back a little later than it was told, where the service asks for that", async () => {
    answers = [refusal("4")];
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    expect((await run({}, "lrclib")).at).toEqual([0, 4600]);
    vi.restoreAllMocks();
  });

  it("answers the refusal, not a wait, when the pause is longer than it may wait", async () => {
    answers = [refusal("11")];
    expect(await run()).toEqual({ status: 429, at: [0] });
    vi.advanceTimersByTime(60_000);
    sent = [];
    answers = [refusal("3")];
    expect(await run({ waitMs: () => 2000 })).toEqual({ status: 429, at: [0] });
  });

  it("sends nothing while another's pause is too far off, and waits out a near one", async () => {
    answers = [refusal("30")];
    await run();
    sent = [];
    expect(await run()).toEqual({ status: null, at: [] });
    expect(await run({}, "wikimedia")).toMatchObject({ status: 200 });
    vi.advanceTimersByTime(25_000);
    sent = [];
    const late = await run();
    expect(late.status).toBe(200);
    expect(late.at).toHaveLength(1);
    expect(late.at[0]).toBeGreaterThan(3000);
  });

  it("never waits past the longest pause a service is given, however long it names", async () => {
    answers = [refusal("86400")];
    await run();
    vi.advanceTimersByTime(PAUSE_MAX_MS);
    sent = [];
    expect(await run()).toEqual({ status: 200, at: [0] });
  });

  it("keeps the later of two pauses", async () => {
    answers = [refusal("9"), refusal("1")];
    void askPaused("caa", send, { tries: 1 });
    void askPaused("caa", send, { tries: 1 });
    await vi.advanceTimersByTimeAsync(0);
    sent = [];
    expect((await run()).at[0]).toBeGreaterThanOrEqual(8900);
  });

  it("with no pause of its own is sent at once, a refusal its answer", async () => {
    answers = [refusal("5")];
    expect((await askPaused(null, send))?.status).toBe(429);
    expect((await askPaused(null, send))?.status).toBe(200);
    expect(sent).toHaveLength(2);
  });
});

describe("a service's pace", () => {
  /** Several asked at once: how long after the start each was sent, and the most out together. */
  const several = async (
    group: "listenbrainz" | "wikimedia" | "discogs",
    kinds: Array<"picture" | "action" | "other">,
  ): Promise<{ at: number[]; most: number; order: number[] }> => {
    const start = Date.now();
    const at: number[] = [];
    const order: number[] = [];
    let out = 0;
    let most = 0;
    const all = kinds.map((kind, n) =>
      inTurn(group, kind, () =>
        askPaused(group, async () => {
          at.push(Date.now() - start);
          order.push(n);
          most = Math.max(most, ++out);
          await new Promise((r) => setTimeout(r, 500));
          out--;
          return new Response("ok");
        }),
      ),
    );
    await vi.runAllTimersAsync();
    await Promise.all(all);
    return { at, most, order };
  };

  it("is one request a second to ListenBrainz, however many are asked at once", async () => {
    expect((await several("listenbrainz", ["other", "other", "other"])).at).toEqual([
      0, 1000, 2000,
    ]);
  });

  it("is three at once to Wikimedia, two of them pictures and one to its action API", async () => {
    const pictures = await several("wikimedia", Array<"picture">(6).fill("picture"));
    expect(pictures.most).toBe(2);
    const actions = await several("wikimedia", ["action", "action"]);
    expect(actions.most).toBe(1);
    const mixed = await several("wikimedia", ["picture", "picture", "picture", "other", "other"]);
    expect(mixed.most).toBe(3);
    // words go ahead of the picture that waited
    expect(mixed.order).toEqual([0, 1, 3, 4, 2]);
  });

  it("gives a picture's turn to the newest asked, and lets go of a turn that failed", async () => {
    expect((await several("wikimedia", Array<"picture">(5).fill("picture"))).order).toEqual([
      0, 1, 4, 3, 2,
    ]);
    const fails = (): Promise<never> => Promise.reject(new Error("down"));
    for (let i = 0; i < 4; i++) await inTurn("wikimedia", "picture", fails).catch(() => null);
    expect((await several("wikimedia", ["picture"])).at).toEqual([0]);
  });

  it("is one at a time to Discogs, a second and more apart", async () => {
    const got = await several("discogs", ["other", "other"]);
    expect(got).toMatchObject({ most: 1, at: [0, 1100] });
  });
});

describe("a request to a service", () => {
  it("goes out under the app's name, its own time counted from when it is sent", async () => {
    const seen: Array<{ url: string; name: string | null; made: number }> = [];
    let made = 0;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      seen.push({ url, name: new Headers(init?.headers).get("user-agent"), made });
      return Promise.resolve(new Response("[]"));
    });
    const { askService } = await import("./askService");
    const ask = (service: "listenbrainz" | "github" | "lrclib"): Promise<unknown> =>
      askService(
        service,
        `https://${service}.test/`,
        () => {
          made = Date.now();
          return {};
        },
        (res) => res.json(),
      );
    const start = Date.now();
    const all = [ask("listenbrainz"), ask("listenbrainz"), ask("github"), ask("lrclib")];
    await vi.runAllTimersAsync();
    await Promise.all(all);
    expect(seen).toHaveLength(4);
    for (const s of seen) expect(s.name).toMatch(/^TastyTunes\/\S+ \(https:/);
    expect(seen.at(-1)).toMatchObject({ url: "https://listenbrainz.test/", made: start + 1000 });
    vi.unstubAllGlobals();
  });
});

describe("which rules a request goes by", () => {
  it("are one set for all of Wikimedia, its query service's own, and each other's own", async () => {
    const { groupOf, groupOfPicture } = await import("./askService");
    for (const service of ["wikipedia", "wikidata", "commons"] as const)
      expect(groupOf(service, "https://x.test/w/api.php?a=b")).toBe("wikimedia");
    expect(groupOf("wikidata", "https://query-next.wikidata.org/sparql?query=x")).toBe("wdqs");
    for (const service of ["caa", "listenbrainz", "lrclib", "fanart", "discogs"] as const)
      expect(groupOf(service, "https://x.test/")).toBe(service);
    // a pace of its own, and this computer's network
    expect(groupOf("musicbrainz", "https://musicbrainz.org/ws/2/artist")).toBeNull();
    expect(groupOf("upnp", "http://192.168.1.20:9000/")).toBeNull();
    const of = (url: string): string | null => groupOfPicture(new URL(url));
    expect(of("https://coverartarchive.org/release/a/front")).toBe("caa");
    expect(of("https://archive.org/download/mbid-a/a.jpg")).toBe("caa");
    expect(of("https://ia800.us.archive.org/1/a.jpg")).toBe("caa");
    expect(of("https://commons.wikimedia.org/w/api.php")).toBe("wikimedia");
    expect(of("https://upload.wikimedia.org/a.jpg")).toBe("wikimedia");
    expect(of("https://notwikimedia.org/a.jpg")).toBeNull();
    expect(of("https://wikimedia.org.a.test/a.jpg")).toBeNull();
    expect(of("https://i.scdn.co/a")).toBeNull();
    expect(of("http://192.168.1.20:9000/art/1.jpg")).toBeNull();
  });

  it("are given for every service on the internet but MusicBrainz, whose queue is its own", async () => {
    const { groupOf } = await import("./askService");
    const { SERVICES } = await import("@shared/services");
    const without = Object.entries(SERVICES)
      .filter(([, s]) => s.where === "internet")
      .map(([id]) => id)
      .filter((id) => groupOf(id as keyof typeof SERVICES, "https://x.test/") === null);
    expect(without).toEqual(["musicbrainz"]);
  });
});
