import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SmoipSocketEvents } from "./smoipSocket";

// A background connection to another streamer over a stand-in socket.
class FakeSocket {
  static last: FakeSocket;
  suppressQueueRefetch = false;
  open = false;
  /** What the liveness check finds. */
  alive = true;
  sent: Array<[string, unknown]> = [];
  constructor(
    readonly host: string,
    readonly events: SmoipSocketEvents,
  ) {
    FakeSocket.last = this;
  }
  connect(): void {}
  close(): void {
    this.open = false;
  }
  isOpen(): boolean {
    return this.open;
  }
  send(path: string, params: unknown): void {
    this.sent.push([path, params]);
  }
  /** As SmoipSocket's: one found dead is dropped, and connected again a moment later. */
  healthCheck(): Promise<boolean> {
    if (!this.open || this.alive) return Promise.resolve(this.open);
    this.open = false;
    setTimeout(() => {
      this.alive = true;
      this.up();
    }, 500);
    return Promise.resolve(false);
  }
  up(): void {
    this.open = true;
    this.events.onConnected();
  }
  hear(path: string, data: unknown): void {
    this.events.onFrame({ path, params: { data } });
  }
}
vi.mock("./smoipSocket", () => ({ SmoipSocket: FakeSocket }));
/** What went over HTTP, and the preset list it answers. */
const http: unknown[][] = [];
let presets: unknown = null;
const over =
  (what: string) =>
  (...args: unknown[]) => {
    http.push([what, ...args]);
    return Promise.resolve();
  };
vi.mock("./smoipHttp", () => ({
  getAudioSpec: () => Promise.resolve(null),
  getPowerSpec: () => Promise.resolve(null),
  getPresets: () => Promise.resolve(presets),
  streamRadio: over("radio"),
  queueClear: over("clear"),
  queueDelete: over("delete"),
  queueMove: over("move"),
}));
vi.mock("../media/upnpBrowser", () => ({ queueAdd: over("add") }));
const { REMOTE_IDLE_MS, REMOTE_MAX, RemoteStreamer, RemoteStreamers } =
  await import("./remoteStreamer");

/** A connection to a streamer that is on and playing at 40. */
const connected = () => {
  const remote = new RemoteStreamer("10.0.0.9", () => {});
  const socket = FakeSocket.last;
  socket.up();
  socket.hear("/system/info", { udn: "kitchen", name: "Kitchen" });
  socket.hear("/system/power", { power: "ON" });
  socket.hear("/zone/state", { source: "MEDIA_PLAYER", power: true, volume_percent: 40 });
  socket.hear("/zone/play_state", { state: "play", metadata: null });
  socket.hear("/queue/list", { items: [] });
  return { remote, socket };
};

beforeEach(() => {
  vi.useFakeTimers();
  http.length = 0;
  presets = null;
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("a connection open from before the computer slept", () => {
  it("is ready only once the dead one is replaced", async () => {
    const { remote, socket } = connected();
    socket.alive = false;
    let ready: boolean | null = null;
    void remote.ready().then((is) => (ready = is));
    await vi.advanceTimersByTimeAsync(300);
    expect(ready).toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    expect(ready).toBe(true);
    expect(socket.open).toBe(true);
  });

  it("is ready at once when it still answers", async () => {
    const { remote } = connected();
    let ready: boolean | null = null;
    void remote.ready().then((is) => (ready = is));
    await vi.advanceTimersByTimeAsync(0);
    expect(ready).toBe(true);
  });
});

describe("the app quitting", () => {
  it("closes every connection, one with a sleep timer too, its level put back first", async () => {
    const pool = new RemoteStreamers();
    const remote = pool.get("10.0.0.9");
    const socket = FakeSocket.last;
    socket.up();
    socket.hear("/system/power", { power: "ON" });
    socket.hear("/zone/state", {
      source: "MEDIA_PLAYER",
      power: true,
      pre_amp_mode: true,
      volume_percent: 40,
    });
    remote.setSleep({
      action: "pause",
      minutes: 15,
      firesAt: Date.now() + 15 * 60_000,
      trackKey: null,
    });
    await vi.advanceTimersByTimeAsync(15 * 60_000 - 10_000);
    expect(socket.sent.at(-1)).not.toEqual(["/zone/state", { volume_percent: 40 }]);
    pool.shutdown();
    expect(socket.sent.at(-1)).toEqual(["/zone/state", { volume_percent: 40 }]);
    expect(socket.open).toBe(false);
  });
});

describe("a connection just opened", () => {
  it("is ready once it knows the streamer, its power, what it plays and its queue", async () => {
    const remote = new RemoteStreamer("10.0.0.9", () => {});
    const socket = FakeSocket.last;
    let ready: boolean | null = null;
    void remote.ready().then((is) => (ready = is));
    const after = async (...heard: Array<[string, unknown]>): Promise<boolean | null> => {
      for (const [path, data] of heard) socket.hear(path, data);
      await vi.advanceTimersByTimeAsync(200);
      return ready;
    };
    socket.up();
    expect(await after()).toBeNull();
    expect(await after(["/system/info", { udn: "k", name: "Kitchen" }])).toBeNull();
    expect(await after(["/zone/state", { source: "MEDIA_PLAYER", power: true }])).toBeNull();
    expect(await after(["/system/power", { power: "ON" }])).toBeNull();
    expect(await after(["/zone/play_state", { state: "play", metadata: null }])).toBeNull();
    expect(await after(["/queue/list", { items: [] }])).toBe(true);
  });

  it("is ready without what a model never says, once the wait is up; never without knowing it", async () => {
    const some = new RemoteStreamer("10.0.0.9", () => {});
    FakeSocket.last.up();
    FakeSocket.last.hear("/system/info", { udn: "k", name: "Kitchen" });
    FakeSocket.last.hear("/zone/state", { source: "MEDIA_PLAYER", power: true });
    const none = new RemoteStreamer("10.0.0.8", () => {});
    FakeSocket.last.up();
    const both = Promise.all([some.ready(1000), none.ready(1000)]);
    await vi.advanceTimersByTimeAsync(1200);
    expect(await both).toEqual([true, false]);
  });

  it("goes by its name once it says it, and keeps the presets it had when a read fails", async () => {
    const remote = new RemoteStreamer("10.0.0.9", () => {});
    expect(remote.name).toBe("10.0.0.9");
    FakeSocket.last.hear("/system/info", { udn: "k", name: "Kitchen" });
    expect(remote.name).toBe("Kitchen");
    presets = { start: 1, end: 99, presets: [{ id: 1, name: "One" }] };
    await remote.refreshPresets();
    presets = null;
    await remote.refreshPresets();
    expect(remote.cache.presets?.presets?.[0].name).toBe("One");
  });
});

describe("a command to another streamer", () => {
  it("clears, removes and moves in its queue, and plays a station there", async () => {
    const { remote } = connected();
    await remote.command({ type: "queueClear" });
    await remote.command({ type: "queueDelete", id: 7 });
    await remote.command({ type: "queueMove", id: 7, from: 3, to: 0 });
    await remote.command({ type: "streamRadio", url: "http://a.test", name: "A" });
    expect(http).toEqual([
      ["clear", "10.0.0.9"],
      ["delete", "10.0.0.9", 7],
      ["move", "10.0.0.9", 7, 3, 0],
      ["radio", "10.0.0.9", "http://a.test", "A"],
    ]);
  });

  it("recalls a preset over the socket", async () => {
    const { remote, socket } = connected();
    await remote.command({ type: "recallPreset", presetId: 5 });
    expect(socket.sent.at(-1)).toEqual(["/zone/recall_preset", { preset: 5 }]);
  });

  it("is refused, saying what to do, when only the window's streamer takes it", async () => {
    const { remote } = connected();
    await expect(remote.command({ type: "presetDelete", presetId: 5 } as never)).rejects.toThrow(
      "connect_device",
    );
  });

  it("wakes it first, once for two asked together, and only when it is asleep", async () => {
    const { remote, socket } = connected();
    const wakes = (): number =>
      socket.sent.filter(
        ([p, v]) => p === "/system/power" && (v as { power: string }).power === "ON",
      ).length;
    await remote.queueAdd("s", "o", "APPEND");
    expect(wakes()).toBe(0);
    socket.hear("/system/power", { power: "NETWORK" });
    http.length = 0;
    const two = [remote.queueAdd("s", "o", "APPEND"), remote.queueAdd("s", "p", "APPEND")];
    await vi.advanceTimersByTimeAsync(1000);
    expect(wakes()).toBe(1);
    expect(http).toEqual([]);
    socket.hear("/system/power", { power: "ON" });
    await vi.advanceTimersByTimeAsync(3000);
    await Promise.all(two);
    expect(http.map((h) => h[3])).toEqual(["o", "p"]);
  });

  it("still goes when the streamer never says it woke", async () => {
    const { remote, socket } = connected();
    socket.hear("/system/power", { power: "NETWORK" });
    const add = remote.queueAdd("s", "o", "REPLACE");
    await vi.advanceTimersByTimeAsync(8000 + 2500 + 400);
    await add;
    expect(http.map((h) => h[0])).toEqual(["add"]);
  });
});

describe("the connections agents have open", () => {
  const sleep = () => ({
    action: "pause" as const,
    minutes: 60,
    firesAt: Date.now() + 60 * 60_000,
    trackKey: null,
  });
  /** A pool with a connection to each host, a second apart. */
  const pool = (n: number) => {
    const said: string[] = [];
    const all = new RemoteStreamers();
    all.log = (t) => void said.push(t);
    const sockets = Array.from({ length: n }, (_, i) => {
      vi.advanceTimersByTime(1000);
      all.get(`h${i}`);
      FakeSocket.last.up();
      return FakeSocket.last;
    });
    return { all, sockets, said };
  };

  it("are one to a streamer", () => {
    const { all } = pool(1);
    expect(all.get("h0")).toBe(all.get("h0"));
    expect(all.hosts()).toEqual(["h0"]);
  });

  it("are a few at once: another closes the one longest unused, never one with a timer", () => {
    const { all, sockets } = pool(REMOTE_MAX);
    all.get("h0").setSleep(sleep());
    vi.advanceTimersByTime(1000);
    all.get("h1");
    all.get("new");
    expect(all.hosts()).toEqual(["h0", "h1", "h3", "new"]);
    expect(sockets.map((s) => s.open)).toEqual([true, true, false, true]);
  });

  it("are refused past that when every one has a timer", () => {
    const { all } = pool(REMOTE_MAX);
    for (const h of all.hosts()) all.get(h).setSleep(sleep());
    expect(() => all.get("new")).toThrow("each with a sleep timer set");
    expect(all.hosts()).toHaveLength(REMOTE_MAX);
  });

  it("close when left idle, one with a timer or used since staying", () => {
    const { all, sockets } = pool(3);
    all.get("h1").setSleep(sleep());
    vi.advanceTimersByTime(REMOTE_IDLE_MS - 30_000);
    all.get("h2");
    vi.advanceTimersByTime(90_000);
    expect(all.hosts()).toEqual(["h1", "h2"]);
    expect(sockets.map((s) => s.open)).toEqual([false, true, true]);
  });

  it("let go of one no streamer answered on, unless it has a timer", () => {
    const { all, sockets } = pool(2);
    all.get("h1").setSleep(sleep());
    all.forget("h0");
    all.forget("h1");
    all.forget("never");
    expect(all.hosts()).toEqual(["h1"]);
    expect(sockets[0].open).toBe(false);
  });

  it("hand a timer to the window's connection when it goes there, and otherwise stay", () => {
    const { all, sockets } = pool(2);
    const timer = sleep();
    all.get("h1").setSleep(timer);
    expect(all.takeSleep("h0")).toBeNull();
    expect(all.takeSleep("never")).toBeNull();
    expect(all.takeSleep("h1")).toMatchObject({ minutes: 60, firesAt: timer.firesAt });
    expect(all.hosts()).toEqual(["h0"]);
    expect(sockets.map((s) => s.open)).toEqual([true, false]);
    expect(all.drop("never")).toBeNull();
    expect(all.drop("h0")).toBeNull();
    expect(all.hosts()).toEqual([]);
  });

  it("close with the agents' server, one with a timer staying until it has fired", () => {
    const { all } = pool(2);
    all.get("h1").setSleep(sleep());
    all.closeAll();
    expect(all.hosts()).toEqual(["h1"]);
    all.get("h1").setSleep(null);
    all.closeAll();
    expect(all.hosts()).toEqual([]);
  });
});
