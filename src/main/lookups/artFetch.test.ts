import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// A picture that isn't there (an internet address's 404) is answered so again a while without
// asking; a failure, and the local network, are always asked again.
vi.mock("./fetchGuard", async (importActual) => ({
  ...(await importActual<typeof import("./fetchGuard")>()),
  allowed: () => Promise.resolve(true),
  localOnly: (host: string) => host.startsWith("192.168."),
}));
vi.mock("../netlog", () => ({
  USER_AGENT: "TastyTunes/test",
  loggedFetch: (_scope: string, url: string, init: RequestInit) => fetch(url, init),
}));

let fetchPicture: typeof import("./artFetch").fetchPicture;
let asked: string[] = [];
let status = 404;
let named: Array<string | null> = [];
const limits = { maxBytes: 1_000_000, timeoutMs: 5_000, logged: false };
const trusted = (): boolean => false;

beforeEach(async () => {
  asked = [];
  status = 404;
  named = [];
  vi.stubGlobal("fetch", (url: string | URL, init?: RequestInit) => {
    asked.push(String(url));
    named.push(new Headers(init?.headers).get("user-agent"));
    return Promise.resolve(new Response(status === 200 ? "x" : null, { status }));
  });
  vi.resetModules();
  ({ fetchPicture } = await import("./artFetch"));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a picture's request", () => {
  it("names the app, to the internet and on the local network", async () => {
    await fetchPicture("https://upload.wikimedia.org/a.jpg", trusted, limits);
    await fetchPicture("http://192.168.1.20:8050/art/12.jpg", trusted, limits);
    expect(named).toEqual(["TastyTunes/test", "TastyTunes/test"]);
  });
});

describe("a picture's type", () => {
  const typed = async (type: string | null, bytes: number[]): Promise<string | undefined> => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(new Uint8Array(bytes), { headers: type ? { "content-type": type } : {} }),
      ),
    );
    return (await fetchPicture("http://192.168.1.45/album-art-1?id=1:1", trusted, limits))?.type;
  };
  const JPEG = [0xff, 0xd8, 0xff, 0xe0];

  it("is the one sent when it names a kind, else what the bytes say", async () => {
    expect(await typed("image/webp", JPEG)).toBe("image/webp");
    expect(await typed("image/*", JPEG)).toBe("image/jpeg");
    expect(await typed("application/octet-stream", JPEG)).toBe("image/jpeg");
    expect(await typed(null, JPEG)).toBe("image/jpeg");
  });

  it("stays as sent for a picture whose bytes aren't known, and is none for anything else", async () => {
    expect(await typed("image/*", [1, 2, 3, 4])).toBe("image/*");
    expect(await typed("text/html", [1, 2, 3, 4])).toBeUndefined();
  });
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

// The streamer acts on a GET of its command path, and its host is trusted for its pictures.
describe("a StreamMagic command given as a picture's address", () => {
  const evo = (host: string): boolean => host === "192.168.1.5";
  const command = "http://192.168.1.5/smoip/zone/state?volume_percent=100";

  it("is never asked for, and says so", async () => {
    status = 200;
    expect(await fetchPicture(command, evo, limits)).toBeNull();
    expect(asked).toEqual([]);
    const { whyMissing } = await import("./artFetch");
    expect(whyMissing(command)).toBe("not allowed");
  });

  it("is never followed to from a redirect", async () => {
    vi.stubGlobal("fetch", (url: string | URL) => {
      asked.push(String(url));
      return Promise.resolve(new Response(null, { status: 302, headers: { location: command } }));
    });
    const cover = "https://covers.example/a.jpg";
    expect(await fetchPicture(cover, evo, limits)).toBeNull();
    expect(asked).toEqual([cover]);
  });
});

// The Cover Art Archive refuses part of a burst of covers with a 429 and "Retry-After: 2"; the
// refused cover is asked again after it, and the row's other covers wait it out (lookups/
// askService). The pause is module state: each test takes fresh copies, on a fake clock.
describe("the archive's refusal", () => {
  let sent: { url: string; at: number }[] = [];
  let refuse: (url: string, n: number) => string | null = () => null;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
    sent = [];
    refuse = () => null;
    vi.stubGlobal("fetch", (url: string | URL) => {
      const u = String(url);
      sent.push({ url: u, at: Date.now() });
      const after = refuse(u, sent.filter((s) => s.url === u).length);
      return Promise.resolve(
        after != null
          ? new Response("slow down", { status: 429, headers: { "retry-after": after } })
          : new Response("x", { status: 200, headers: { "content-type": "image/jpeg" } }),
      );
    });
    vi.resetModules();
    ({ fetchPicture } = await import("./artFetch"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const cover = (id: string): string => `https://coverartarchive.org/release-group/${id}/front-250`;

  it("asks a refused cover again after its pause, and the next cover waits the pause out", async () => {
    refuse = (u, n) => (u === cover("a") && n === 1 ? "2" : null);
    const a = fetchPicture(cover("a"), trusted, { ...limits, timeoutMs: 20_000 });
    await vi.advanceTimersByTimeAsync(0);
    const b = fetchPicture(cover("b"), trusted, { ...limits, timeoutMs: 20_000 });
    await vi.runAllTimersAsync();
    expect(await a).not.toBeNull();
    expect(await b).not.toBeNull();
    const [first, again] = sent.filter((s) => s.url === cover("a"));
    expect(again.at - first.at).toBeGreaterThanOrEqual(2000);
    // b was asked only once the pause was over, never into the refusal
    const bAt = sent.find((s) => s.url === cover("b"))!.at;
    expect(bAt - first.at).toBeGreaterThanOrEqual(2000);
  });

  it("gives up, sending nothing more, when the pause outlasts the picture's own time", async () => {
    refuse = (u) => (u === cover("c") ? "30" : null);
    const c = fetchPicture(cover("c"), trusted, { ...limits, timeoutMs: 8_000 });
    await vi.runAllTimersAsync();
    expect(await c).toBeNull();
    expect(sent).toHaveLength(1);
    // within the pause another cover answers as a failure, unsent; a refusal is never "not there"
    const d = fetchPicture(cover("d"), trusted, { ...limits, timeoutMs: 8_000 });
    await vi.runAllTimersAsync();
    expect(await d).toBeNull();
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(31_000);
    refuse = () => null;
    expect(await fetchPicture(cover("c"), trusted, limits)).not.toBeNull();
  });

  it("takes a 503 that names its pause as the same refusal", async () => {
    vi.stubGlobal("fetch", (url: string | URL) => {
      const u = String(url);
      sent.push({ url: u, at: Date.now() });
      return Promise.resolve(
        sent.length === 1
          ? new Response("busy", { status: 503, headers: { "retry-after": "2" } })
          : new Response("x", { status: 200, headers: { "content-type": "image/jpeg" } }),
      );
    });
    const e = fetchPicture(cover("e"), trusted, { ...limits, timeoutMs: 20_000 });
    await vi.runAllTimersAsync();
    expect(await e).not.toBeNull();
    expect(sent).toHaveLength(2);
    expect(sent[1].at - sent[0].at).toBeGreaterThanOrEqual(2000);
  });

  it("keeps no pause for the local network", async () => {
    const drive = "http://192.168.1.20:8050/art/12.jpg";
    refuse = (u, n) => (u === drive && n === 1 ? "2" : null);
    expect(await fetchPicture(drive, trusted, limits)).toBeNull();
    expect(sent).toHaveLength(1);
  });
});

// Why a picture didn't come, for the display server's log line: "not there" apart from a failure
// and its kind; a picture that came forgets an earlier failure.
describe("why a picture didn't come", () => {
  let status = 200;
  beforeEach(async () => {
    status = 200;
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(status === 200 ? "x" : null, {
          status,
          headers: { "content-type": "image/jpeg" },
        }),
      ),
    );
    vi.resetModules();
    ({ fetchPicture } = await import("./artFetch"));
  });
  it("says not there, a server's answer, or nothing once the picture comes", async () => {
    const { whyMissing } = await import("./artFetch");
    const a = "https://coverartarchive.org/release-group/gone/front-250";
    status = 404;
    await fetchPicture(a, trusted, limits);
    expect(whyMissing(a)).toBe("not there");
    const b = "http://192.168.1.20:8050/art/9.jpg";
    status = 500;
    await fetchPicture(b, trusted, limits);
    expect(whyMissing(b)).toBe("answered 500 by 192.168.1.20");
    status = 200;
    expect(await fetchPicture(b, trusted, limits)).not.toBeNull();
    expect(whyMissing(b)).toBeNull();
  });
});

// An AirPlay cover's address answers unreliably: 500 for the cover being left while a track
// changes, 400 once retired, and for stretches 500 to most asks for the current cover. Main asks
// once when the address arrives, again a beat on after an error, and every surface waits on that
// one answer (holdPicture).
describe("a held cover", () => {
  let answers: number[] = [];
  let sent = 0;
  const cover = "http://192.168.1.45:80/album-art-8f41?id=5:323";
  const streamer = (host: string): boolean => host === "192.168.1.45";
  let holdPicture: typeof import("./artFetch").holdPicture;
  beforeEach(async () => {
    answers = [];
    sent = 0;
    vi.useFakeTimers();
    vi.stubGlobal("fetch", () => {
      const status = answers[sent] ?? answers[answers.length - 1] ?? 200;
      sent++;
      return Promise.resolve(
        new Response(status === 200 ? "cover" : null, {
          status,
          headers: { "content-type": "image/jpeg" },
        }),
      );
    });
    vi.resetModules();
    ({ fetchPicture, holdPicture } = await import("./artFetch"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is asked once for every surface that draws it", async () => {
    answers = [200];
    holdPicture(cover, streamer);
    const got = await Promise.all([
      fetchPicture(cover, streamer, limits),
      fetchPicture(cover, streamer, limits),
      fetchPicture(cover, streamer, limits),
    ]);
    expect(got.map((g) => g?.bytes.toString())).toEqual(["cover", "cover", "cover"]);
    expect(sent).toBe(1);
  });

  it("is asked again a beat on after an error, and a surface waiting gets the late answer", async () => {
    answers = [500, 500, 200];
    holdPicture(cover, streamer);
    const waiting = fetchPicture(cover, streamer, limits);
    await vi.advanceTimersByTimeAsync(700 + 1_500);
    expect((await waiting)?.bytes.toString()).toBe("cover");
    expect(sent).toBe(3);
  });

  it("keeps a screen waiting three seconds of a refusal, not all its asks, and the app's copy to the end", async () => {
    // refused for a dozen seconds, then good
    answers = [500, 500, 500, 500, 500, 200];
    holdPicture(cover, streamer);
    let shown: unknown = "waiting";
    let copy: unknown = "waiting";
    void fetchPicture(cover, streamer, limits).then((g) => (shown = g));
    void fetchPicture(cover, streamer, { ...limits, timeoutMs: 30_000, patient: true }).then(
      (g) => (copy = g?.bytes.toString()),
    );
    await vi.advanceTimersByTimeAsync(2_900);
    expect(shown).toBe("waiting");
    await vi.advanceTimersByTimeAsync(200);
    expect(shown).toBeNull();
    // asked meanwhile, a screen is told at once
    expect(await fetchPicture(cover, streamer, limits)).toBeNull();
    expect(copy).toBe("waiting");
    await vi.advanceTimersByTimeAsync(12_000);
    expect(copy).toBe("cover");
    expect((await fetchPicture(cover, streamer, limits))?.bytes.toString()).toBe("cover");
  });

  it("waits for a slow first answer as for any picture", async () => {
    vi.stubGlobal(
      "fetch",
      () =>
        new Promise((r) =>
          setTimeout(
            () => r(new Response("cover", { headers: { "content-type": "image/jpeg" } })),
            4_500,
          ),
        ),
    );
    holdPicture(cover, streamer);
    const waiting = fetchPicture(cover, streamer, { ...limits, timeoutMs: 8_000 });
    await vi.advanceTimersByTimeAsync(4_600);
    expect((await waiting)?.bytes.toString()).toBe("cover");
  });

  it("answers the cover being left from its hold while the track changes", async () => {
    answers = [200, 500];
    holdPicture(cover, streamer);
    await fetchPicture(cover, streamer, limits);
    // the first frame of the next track names it again: held, never asked of the streamer
    holdPicture(cover, streamer);
    expect((await fetchPicture(cover, streamer, limits))?.bytes.toString()).toBe("cover");
    expect(sent).toBe(1);
  });

  it("gives up on a retired address at once", async () => {
    answers = [400];
    holdPicture(cover, streamer);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(sent).toBe(1);
  });

  it("hands the window a cover of several MB, as a service sends one", async () => {
    vi.stubGlobal("fetch", () =>
      Promise.resolve(
        new Response(new Uint8Array(4_000_000), { headers: { "content-type": "image/jpeg" } }),
      ),
    );
    holdPicture(cover, streamer);
    const { fetchArtDataUrl } = await import("./artFetch");
    expect((await fetchArtDataUrl(cover, streamer))?.dataUrl.length).toBeGreaterThan(5_000_000);
  });

  it("keeps the last four", async () => {
    answers = [200];
    const ids = [1, 2, 3, 4, 5].map((n) => cover.replace("5:323", `5:${n}`));
    for (const id of ids) holdPicture(id, streamer);
    await Promise.all(ids.map((id) => fetchPicture(id, streamer, limits)));
    expect(sent).toBe(5 + 1);
  });
});

describe("how long a picture may take", () => {
  const at = "https://coverartarchive.org/release/0bfe58a6-4944-4597-863d-783919a5669b/32424705355";
  let pictures: typeof import("./artFetch");
  beforeEach(async () => {
    pictures = await import("./artFetch");
  });

  it("is half a minute for a scan from the archive, at any reading size", () => {
    for (const scan of [`${at}-1200.jpg`, `${at}-500.jpg`, `${at}-large.jpg`, `${at}.png`])
      expect(pictures.pictureTimeMs(scan, 5_000)).toBe(30_000);
  });

  it("is the usual for its thumbnail, a cover by its group, and any other host", () => {
    for (const other of [
      `${at}-250.jpg`,
      "https://coverartarchive.org/release-group/0bfe58a6-4944-4597-863d-783919a5669b/front-1200",
      at.replace("coverartarchive.org", "pictures.example"),
      "http://192.168.1.20:8050/art/12.jpg",
      "/art/0123",
    ])
      expect(pictures.pictureTimeMs(other, 5_000)).toBe(5_000);
  });

  it("is what the window's ask gives up at", async () => {
    status = 200;
    const timed = vi.spyOn(AbortSignal, "timeout");
    await pictures.fetchArtDataUrl(`${at}-1200.jpg`, trusted);
    await pictures.fetchArtDataUrl("https://pictures.example/cover.jpg", trusted);
    expect(timed.mock.calls.map(([ms]) => ms)).toEqual([30_000, 5_000]);
    timed.mockRestore();
  });
});

describe("a connection not made in time", () => {
  const cover = "https://coverartarchive.org/release-group/z/front-500";
  const failing = (code: string, times: number): { sent: () => number } => {
    let sent = 0;
    vi.stubGlobal("fetch", () =>
      ++sent <= times
        ? Promise.reject(Object.assign(new TypeError("fetch failed"), { cause: { code } }))
        : Promise.resolve(
            new Response("x", { status: 200, headers: { "content-type": "image/jpeg" } }),
          ),
    );
    return { sent: () => sent };
  };

  it("is tried again while the picture has time", async () => {
    const { sent } = failing("UND_ERR_CONNECT_TIMEOUT", 1);
    expect(await fetchPicture(cover, trusted, limits)).toMatchObject({ type: "image/jpeg" });
    expect(sent()).toBe(2);
  });

  it("is not tried again for any other failure, or once the time is up", async () => {
    const refused = failing("ECONNREFUSED", 1);
    await expect(fetchPicture(cover, trusted, limits)).rejects.toThrow("fetch failed");
    expect(refused.sent()).toBe(1);
    const late = failing("UND_ERR_CONNECT_TIMEOUT", 1);
    const over = vi.spyOn(AbortSignal, "timeout").mockReturnValue(AbortSignal.abort());
    await expect(fetchPicture(cover, trusted, limits)).rejects.toThrow("fetch failed");
    over.mockRestore();
    expect(late.sent()).toBe(1);
  });
});
