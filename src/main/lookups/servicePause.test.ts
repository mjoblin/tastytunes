import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ONE REQUEST UNDER ITS SERVICE'S PAUSE: how often it is sent, how long it waits, and when it is
// given up, against a service that says when to come back. The clock is the test's.
let askPaused: (typeof import("./servicePause"))["askPaused"];
let sent: number[];
let answers: Response[];
const send = (): Promise<Response> => {
  sent.push(Date.now());
  return Promise.resolve(answers.shift() ?? new Response("ok"));
};
const refusal = (after: string | null, status = 429): Response =>
  new Response("busy", { status, headers: after === null ? {} : { "retry-after": after } });
/** What came of it, and how long after the start each send was. */
async function run(opts?: Parameters<typeof askPaused>[2], group: "caa" | "wikimedia" = "caa") {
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
  ({ askPaused } = await import("./servicePause"));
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

  it("takes a 503 that names a pause for a refusal, and any other for its answer", async () => {
    answers = [refusal("2", 503)];
    expect(await run()).toEqual({ status: 200, at: [0, 2000] });
    sent = [];
    answers = [refusal(null, 503)];
    expect(await run()).toEqual({ status: 503, at: [0] });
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
    vi.advanceTimersByTime(60_000);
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

describe("which pause a request keeps", () => {
  it("is one for all of Wikimedia, the picture archive's own, and none for the rest", async () => {
    const { pauseOfService, pauseOfUrl } = await import("./servicePause");
    for (const service of ["wikipedia", "wikidata", "commons"] as const)
      expect([service, pauseOfService(service)]).toEqual([service, "wikimedia"]);
    expect(pauseOfService("caa")).toBe("caa");
    expect(pauseOfService("lrclib")).toBeNull();
    const of = (url: string): string | null => pauseOfUrl(new URL(url));
    expect(of("https://coverartarchive.org/release/a/front")).toBe("caa");
    expect(of("https://commons.wikimedia.org/w/api.php")).toBe("wikimedia");
    expect(of("https://upload.wikimedia.org/a.jpg")).toBe("wikimedia");
    expect(of("https://notwikimedia.org/a.jpg")).toBeNull();
    expect(of("https://wikimedia.org.a.test/a.jpg")).toBeNull();
    expect(of("https://i.scdn.co/a")).toBeNull();
  });
});
