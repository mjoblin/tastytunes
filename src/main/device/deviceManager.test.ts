import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage } from "@shared/ipc";
import type { DiscoveredDevice, HeldState } from "@shared/model";
import type { SmoipSocketEvents } from "./smoipSocket";

// The window's connection over a stand-in socket, on a network of streamers the test sets.
const net = vi.hoisted(() => ({ found: [] as unknown[] }));
vi.mock("./discovery", () => ({
  discoverStreamers: () => Promise.resolve({ streamers: net.found, others: [], unread: 0 }),
}));
class FakeSocket {
  static last: FakeSocket;
  suppressQueueRefetch = false;
  open = false;
  sent: Array<[string, Record<string, unknown> | undefined]> = [];
  constructor(
    readonly host: string,
    readonly events: SmoipSocketEvents,
  ) {
    FakeSocket.last = this;
  }
  connect(): void {
    this.events.onConnecting(1);
  }
  close(): void {
    this.open = false;
  }
  isOpen(): boolean {
    return this.open;
  }
  send(path: string, params?: Record<string, unknown>): void {
    if (this.open) this.sent.push([path, params]);
  }
  healthCheck(): Promise<boolean> {
    return Promise.resolve(this.open);
  }
  /** Connected, to a streamer that says who it is and that it is on. */
  up(udn: string, power = "ON"): void {
    this.open = true;
    this.events.onConnected();
    this.hear("/system/info", { udn, name: udn, model: "Evo 150" });
    this.hear("/system/power", { power });
  }
  down(): void {
    this.open = false;
    this.events.onDisconnected("gone", true);
  }
  hear(path: string, data: unknown): void {
    this.events.onFrame({ path, params: { data } });
  }
}
vi.mock("./smoipSocket", () => ({ SmoipSocket: FakeSocket }));
/** The presets as the streamer lists them when asked, and the writes it has done. */
const http = vi.hoisted((): { presets: object | null; refuse: boolean; done: string[] } => ({
  presets: null,
  refuse: false,
  done: [],
}));
const wrote = (what: string) => async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, 50));
  if (http.refuse) throw new Error("refused");
  http.done.push(what);
};
vi.mock("./smoipHttp", () => ({
  presetMove: async (_h: string, from: number, to: number) => {
    await wrote(`move ${from} ${to}`)();
    // onto a slot, whatever was in it gone, and the new list pushed before the answer
    const was = http.presets as { presets: Array<{ id: number }> };
    const rest = was.presets.filter((p) => p.id !== from && p.id !== to);
    const moved = was.presets.filter((p) => p.id === from).map((p) => ({ ...p, id: to }));
    http.presets = { ...was, presets: [...rest, ...moved].toSorted((a, b) => a.id - b.id) };
    FakeSocket.last.hear("/presets/list", http.presets);
  },
  presetRename: (_h: string, slot: number, name: string) => wrote(`rename ${slot} ${name}`)(),
  getAudioSpec: () => Promise.resolve(null),
  getDisplaySpec: () => Promise.resolve(null),
  getPowerSpec: () => Promise.resolve(null),
  getPresets: () => Promise.resolve(http.presets),
}));
const { DeviceManager } = await import("./deviceManager");
const { getSettings, updateSettings } = await import("../data/persist");
const { saveHeld } = await import("./heldState");
const { TrackNotifier } = await import("./trackNotifier");

const at = (udn: string, host: string): DiscoveredDevice => ({
  udn,
  host,
  friendlyName: udn,
  model: "Evo 150",
  descriptionUrl: "",
});
const MIN = 60_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "log").mockImplementation(() => {});
  net.found = [];
  updateSettings({ knownDevices: [], lastHost: null });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** A window connected to the lounge, which is on. */
const inTheLounge = () => {
  const dm = new DeviceManager();
  dm.connect("10.0.0.5");
  FakeSocket.last.up("lounge");
  return dm;
};

describe("a connected streamer whose address changed", () => {
  it("is followed to its new address with another streamer in the home, and remembered there", async () => {
    const dm = inTheLounge();
    net.found = [at("bedroom", "10.0.0.6"), at("lounge", "10.0.0.20")];
    FakeSocket.last.down();
    // a moment's silence is a blip: its own address is tried again first
    await vi.advanceTimersByTimeAsync(10_000);
    expect(FakeSocket.last.host).toBe("10.0.0.5");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(FakeSocket.last.host).toBe("10.0.0.20");
    FakeSocket.last.up("lounge");
    expect(dm.connectionNow).toEqual({ phase: "connected", host: "10.0.0.20" });
    expect(getSettings().lastHost).toBe("10.0.0.20");
  });

  it("is followed at the next launch too, by the address it was last connected at", async () => {
    updateSettings({
      lastHost: "10.0.0.5",
      knownDevices: [
        { udn: "lounge", host: "10.0.0.5", friendlyName: "lounge", model: "", lastSeenAt: 1 },
      ],
    });
    net.found = [at("bedroom", "10.0.0.6"), at("lounge", "10.0.0.20")];
    const dm = new DeviceManager();
    void dm.startup();
    FakeSocket.last.down();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(FakeSocket.last.host).toBe("10.0.0.20");
  });

  it("is waited for while only others answer, or while it is seen at its own address", async () => {
    inTheLounge();
    FakeSocket.last.down();
    net.found = [at("bedroom", "10.0.0.6"), at("kitchen", "10.0.0.7")];
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(FakeSocket.last.host).toBe("10.0.0.5");
    net.found = [at("lounge", "10.0.0.5"), at("lounge", "10.0.0.20")];
    await vi.advanceTimersByTimeAsync(5 * MIN);
    expect(FakeSocket.last.host).toBe("10.0.0.5");
  });
});

describe("the offer to resume on a streamer's standby", () => {
  const playing = (title: string) => ({
    state: "play",
    queue_id: 4,
    position: 10,
    metadata: { class: "md.track", source: "MEDIA_PLAYER", title, duration: 200 },
  });
  const zone = { source: "MEDIA_PLAYER", power: true, volume_percent: 20 };
  const offers = (dm: InstanceType<typeof DeviceManager>) => {
    const titles: Array<string | null> = [];
    dm.onPush = (m: PushMessage) => {
      if (m.kind === "held") titles.push(m.held?.title ?? null);
    };
    return titles;
  };

  it("is what that streamer was playing", () => {
    const offered = offers(inTheLounge());
    FakeSocket.last.hear("/zone/state", zone);
    FakeSocket.last.hear("/zone/play_state", playing("One"));
    FakeSocket.last.hear("/system/power", { power: "NETWORK" });
    expect(offered.at(-1)).toBe("One");
  });

  it("is never what the streamer before it was playing", () => {
    const dm = inTheLounge();
    const offered = offers(dm);
    FakeSocket.last.hear("/zone/state", zone);
    FakeSocket.last.hear("/zone/play_state", playing("One"));
    dm.connect("10.0.0.6");
    FakeSocket.last.up("bedroom");
    FakeSocket.last.hear("/zone/state", zone);
    FakeSocket.last.hear("/zone/play_state", { state: "stop", metadata: null });
    FakeSocket.last.hear("/system/power", { power: "NETWORK" });
    expect(offered).not.toContain("One");
  });
});

describe("a station the streamer has no picture for", () => {
  const LOGO = "https://img.example/harbour.png";
  const station = (title: string | null) => ({
    state: "play",
    metadata: { class: "stream.radio", source: "IR", station: "Harbour FM", title },
  });
  /** On the station, started over an album whose picture now_playing still has for a moment. */
  const onTheStation = () => {
    updateSettings({ stationLogos: { "harbour fm": LOGO } });
    const dm = inTheLounge();
    FakeSocket.last.hear("/presets/list", {
      presets: [{ id: 2, name: "Harbour FM", type: "Stream", class: "stream.radio", state: "OK" }],
    });
    FakeSocket.last.hear("/zone/state", { source: "IR", power: true, volume_percent: 20 });
    FakeSocket.last.hear("/zone/now_playing", { display: { art_url: "http://10.0.0.5/last.jpg" } });
    return dm;
  };
  afterEach(() => void updateSettings({ stationLogos: {} }));

  it("has its logo wherever its preset or itself is read, as in the windows", () => {
    const dm = onTheStation();
    FakeSocket.last.hear("/zone/now_playing", { display: {} });
    FakeSocket.last.hear("/zone/play_state", station("Slow Tide"));
    for (const read of [dm.streamerNow, dm.snapshot()]) {
      expect(read.playState?.metadata?.art_url).toBe(LOGO);
      expect(read.presets?.presets?.map((p) => p.art_url)).toEqual([LOGO]);
    }
  });

  it("has it in the offer to resume", () => {
    const dm = onTheStation();
    const offers: Array<string | null | undefined> = [];
    dm.onPush = (m: PushMessage) => {
      if (m.kind === "held") offers.push(m.held?.artUrl);
    };
    FakeSocket.last.hear("/zone/play_state", station("Slow Tide"));
    FakeSocket.last.hear("/zone/now_playing", { display: {} });
    FakeSocket.last.hear("/system/power", { power: "NETWORK" });
    expect(offers).toEqual([LOGO]);
  });

  it("has it in the notice of a song, even while now_playing has the last album's picture", () => {
    const noted = vi.spyOn(TrackNotifier.prototype, "note");
    onTheStation();
    FakeSocket.last.hear("/zone/play_state", station("Slow Tide"));
    expect(noted.mock.lastCall?.[0].metadata?.art_url).toBe(LOGO);
  });
});

describe("play on a sleeping streamer", () => {
  const asleep = (udn: string) => {
    FakeSocket.last.up(udn, "NETWORK");
    return FakeSocket.last;
  };
  const wakings = (dm: InstanceType<typeof DeviceManager>) => {
    const said: boolean[] = [];
    dm.onPush = (m: PushMessage) => {
      if (m.kind === "waking") said.push(m.waking);
    };
    return said;
  };
  const powerOns = (socket: FakeSocket) =>
    socket.sent.filter(([path, params]) => path === "/system/power" && params?.power === "ON");

  it("wakes it once, however often it is asked", async () => {
    const dm = new DeviceManager();
    dm.connect("10.0.0.5");
    const lounge = asleep("lounge");
    const said = wakings(dm);
    void dm.command({ type: "play" }).catch(() => {});
    void dm.command({ type: "play" }).catch(() => {});
    await vi.advanceTimersByTimeAsync(30_000);
    expect(powerOns(lounge)).toHaveLength(1);
    expect(said).toEqual([true, false]);
  });

  it("wakes the one switched to while the first is still being woken, and says so to its end", async () => {
    const dm = new DeviceManager();
    dm.connect("10.0.0.5");
    asleep("lounge");
    const said = wakings(dm);
    void dm.command({ type: "play" }).catch(() => {});
    await vi.advanceTimersByTimeAsync(5_000);
    dm.connect("10.0.0.6");
    expect(said).toEqual([true, false]);
    const bedroom = asleep("bedroom");
    void dm.command({ type: "play" }).catch(() => {});
    await vi.advanceTimersByTimeAsync(1_000);
    expect(powerOns(bedroom)).toHaveLength(1);
    // the first wake's time is up at 10.5 s; the second's is not
    await vi.advanceTimersByTimeAsync(7_000);
    expect(said).toEqual([true, false, true]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(said).toEqual([true, false, true, false]);
  });
});

describe("quitting in the last minute of a sleep timer", () => {
  it("puts the level back before the connection closes", async () => {
    const dm = inTheLounge();
    const lounge = FakeSocket.last;
    lounge.hear("/zone/state", {
      source: "MEDIA_PLAYER",
      power: true,
      pre_amp_mode: true,
      volume_percent: 40,
    });
    dm.setSleep({
      action: "pause",
      minutes: 15,
      firesAt: Date.now() + 15 * MIN,
      trackKey: null,
    });
    await vi.advanceTimersByTimeAsync(15 * MIN - 10_000);
    const levels = () =>
      lounge.sent.flatMap(([path, p]) => (path === "/zone/state" ? [p?.volume_percent] : []));
    expect(levels().at(-1)).toBeLessThan(10);
    dm.shutdown();
    expect(levels().at(-1)).toBe(40);
    expect(lounge.open).toBe(false);
  });
});

describe("another streamer at the last one's address", () => {
  const book = (udn: string, host: string) => ({
    udn,
    host,
    friendlyName: udn,
    model: "",
    lastSeenAt: 1,
  });
  const launched = () => {
    updateSettings({ lastHost: "10.0.0.5", knownDevices: [book("lounge", "10.0.0.5")] });
    const dm = new DeviceManager();
    void dm.startup();
    return dm;
  };

  it("is left for the one meant, wherever that is now", async () => {
    net.found = [at("bedroom", "10.0.0.5"), at("lounge", "10.0.0.20")];
    launched();
    await vi.advanceTimersByTimeAsync(100);
    FakeSocket.last.up("bedroom");
    await vi.advanceTimersByTimeAsync(100);
    expect(FakeSocket.last.host).toBe("10.0.0.20");
    FakeSocket.last.up("lounge");
    expect(getSettings().knownDevices.map((d) => [d.udn, d.host])).toEqual([
      ["lounge", "10.0.0.20"],
    ]);
  });

  it("is the streamer when the one meant is nowhere, or when it was asked for", async () => {
    net.found = [at("bedroom", "10.0.0.5")];
    const dm = launched();
    FakeSocket.last.up("bedroom");
    await vi.advanceTimersByTimeAsync(100);
    expect(dm.connectionNow).toEqual({ phase: "connected", host: "10.0.0.5" });
    expect(getSettings().knownDevices[0]).toMatchObject({ udn: "bedroom", host: "10.0.0.5" });
    updateSettings({ knownDevices: [book("lounge", "10.0.0.7")] });
    net.found = [at("lounge", "10.0.0.20")];
    dm.connect("10.0.0.7");
    FakeSocket.last.up("kitchen");
    await vi.advanceTimersByTimeAsync(100);
    expect(FakeSocket.last.host).toBe("10.0.0.7");
  });
});

describe("leaving a streamer part way through a fade", () => {
  it("sends it the level the fade was on its way to", async () => {
    for (const leave of ["switch", "disconnect"]) {
      const dm = inTheLounge();
      const lounge = FakeSocket.last;
      const zone = { source: "IR", power: true, pre_amp_mode: true, volume_percent: 1 };
      lounge.hear("/zone/state", zone);
      void dm.fadeInTo(40);
      await vi.advanceTimersByTimeAsync(5_000);
      if (leave === "switch") dm.connect("10.0.0.6");
      else dm.disconnect();
      const levels = lounge.sent.flatMap(([path, p]) =>
        path === "/zone/state" ? [p?.volume_percent] : [],
      );
      expect(levels.at(-1), leave).toBe(40);
    }
  });
});

describe("the app's own preset edits", () => {
  const heard = (...names: string[]) => ({
    presets: names.map((name, i) => ({ id: i + 1, name, class: "stream.media.upnp" })),
  });
  const shown = (dm: InstanceType<typeof DeviceManager>): string[] =>
    (dm.snapshot().presets?.presets ?? []).map((p) => `${p.id}${p.name}`);

  it("show at once, one written after another, and a schedule goes with its preset", async () => {
    const wake = { id: "s", enabled: true, time: "07:00", days: [1], action: "on" as const };
    updateSettings({ schedules: [{ ...wake, presetId: 1, volumePercent: null }] });
    const dm = inTheLounge();
    http.presets = heard("A", "B", "C");
    FakeSocket.last.hear("/presets/list", http.presets);
    http.done = [];
    const drawn = new Set<string>();
    const moves = [
      dm.command({ type: "presetMove", from: 1, to: 3 }),
      dm.command({ type: "presetMove", from: 1, to: 2 }),
    ];
    await vi.advanceTimersByTimeAsync(0);
    expect(http.done).toEqual([]);
    expect(shown(dm)).toEqual(["1C", "2B", "3A"]);
    // the list as it was, pushed again before the streamer has caught up
    FakeSocket.last.hear("/presets/list", heard("A", "B", "C"));
    expect(shown(dm)).toEqual(["1C", "2B", "3A"]);
    for (let ms = 0; ms < 400; ms += 10) {
      await vi.advanceTimersByTimeAsync(10);
      drawn.add(shown(dm).join(" "));
    }
    await Promise.all(moves);
    // by way of an empty slot, no preset sent onto another, and nothing of the way there shown
    const [first, second] = [
      ["1 99", "2 1", "3 2", "99 3"],
      ["1 99", "2 1", "99 2"],
    ];
    expect(http.done).toEqual([...first, ...second].map((m) => `move ${m}`));
    expect([...drawn]).toEqual(["1C 2B 3A"]);
    expect(getSettings().schedules[0]).toMatchObject({ presetId: 3 });
    updateSettings({ schedules: [] });
    http.presets = null;
  });

  it("go back when the streamer refuses one, and give way to its list in time", async () => {
    const dm = inTheLounge();
    FakeSocket.last.hear("/presets/list", heard("A", "B"));
    http.refuse = true;
    const refused = dm.command({ type: "presetRename", slot: 1, name: "Evening" });
    const said = expect(refused).rejects.toThrow("refused");
    await vi.advanceTimersByTimeAsync(0);
    expect(shown(dm)).toEqual(["1Evening", "2B"]);
    await vi.advanceTimersByTimeAsync(100);
    await said;
    expect(shown(dm)).toEqual(["1A", "2B"]);
    http.refuse = false;
    await dm.savePreset(3, () => Promise.resolve());
    expect(dm.snapshot().presets?.taken).toEqual([3]);
    http.presets = heard("A", "B");
    await vi.advanceTimersByTimeAsync(11_000);
    expect(dm.snapshot().presets?.taken).toBeUndefined();
    http.presets = null;
  });
});

describe("resuming what a streamer was doing", () => {
  const held = (over: Partial<HeldState> = {}): HeldState => ({
    streamer: "lounge",
    at: 1,
    kind: "queue",
    sourceId: "MEDIA_PLAYER",
    sourceName: "Media Player",
    title: "One",
    artist: "Band",
    album: null,
    artUrl: null,
    queueId: 7,
    position: 61.6,
    duration: 200,
    via: null,
    ...over,
  });
  /** The lounge, holding this queue and on this source, its state after a wake as given. */
  const woken = (h: HeldState | null, play: object, source = "MEDIA_PLAYER", ids = [6, 7]) => {
    const dm = inTheLounge();
    if (h) saveHeld(h);
    const s = FakeSocket.last;
    s.hear("/zone/state", { source });
    s.hear("/queue/list", { total: ids.length, items: ids.map((id) => ({ id })) });
    s.hear("/zone/play_state", play);
    s.sent = [];
    const done = dm.command({ type: "resumeHeld" });
    done.catch(() => {});
    return { s, done };
  };
  const sent = (s: FakeSocket) => s.sent.filter(([p]) => p.startsWith("/zone/"));
  const control = (p: object) => ["/zone/play_control", p];

  it("plays the same entry of the queue, then goes to where it was", async () => {
    const { s, done } = woken(held(), { state: "pause", queue_id: 6 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent(s)).toEqual([control({ queue_id: 7 })]);
    // the one before it still playing is no place to seek in
    s.hear("/zone/play_state", { state: "play", queue_id: 6 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(sent(s)).toHaveLength(1);
    s.hear("/zone/play_state", { state: "play", queue_id: 7 });
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(sent(s)).toEqual([control({ queue_id: 7 }), control({ position: 62 })]);
  });

  it("carries on with the entry it is still on, never seeking when that doesn't start", async () => {
    const { s, done } = woken(held(), { state: "pause", queue_id: 7 });
    await vi.advanceTimersByTimeAsync(9000);
    await done;
    expect(sent(s)).toEqual([control({ action: "play" })]);
  });

  it("starts one barely begun or all but over from its start", async () => {
    for (const position of [4, 197, null]) {
      const { s, done } = woken(held({ position }), { state: "play", queue_id: 6 });
      await vi.advanceTimersByTimeAsync(1000);
      await done;
      expect(sent(s), String(position)).toEqual([control({ queue_id: 7 })]);
    }
  });

  it("plays what the streamer holds when the queue has changed since", async () => {
    const { s, done } = woken(held(), { state: "stop" }, "MEDIA_PLAYER", [1, 2]);
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    expect(sent(s)).toEqual([control({ action: "play" })]);
  });

  it("asked for asleep, wakes it and comes back on its own source first, when it woke on another", async () => {
    const dm = inTheLounge();
    const s = FakeSocket.last;
    s.hear("/queue/list", { total: 1, items: [{ id: 7 }] });
    s.hear("/system/power", { power: "NETWORK" });
    saveHeld(held());
    s.sent = [];
    const done = dm.command({ type: "resumeHeld" });
    await vi.advanceTimersByTimeAsync(500);
    expect(sent(s)).toEqual([]);
    expect(s.sent.map(([p]) => p)).toEqual(["/system/power"]);
    // the television took it: what it is doing now is no longer what was asked for
    s.hear("/system/power", { power: "ON" });
    s.hear("/zone/state", { source: "ARC" });
    s.hear("/zone/play_state", { state: "stop" });
    await vi.advanceTimersByTimeAsync(4000);
    expect(sent(s)).toEqual([["/zone/state", { source: "MEDIA_PLAYER" }]]);
    s.hear("/zone/state", { source: "MEDIA_PLAYER" });
    await vi.advanceTimersByTimeAsync(200);
    expect(sent(s).slice(1)).toEqual([control({ queue_id: 7 })]);
    await vi.advanceTimersByTimeAsync(9000);
    await done;
  });

  it("asks a station to play only when it doesn't by itself, and an input for nothing", async () => {
    const station = held({ kind: "radio", sourceId: "IR", queueId: null });
    const waiting = woken(station, { state: "ready" }, "IR");
    await vi.advanceTimersByTimeAsync(2000);
    expect(sent(waiting.s)).toEqual([]);
    await vi.advanceTimersByTimeAsync(2000);
    await waiting.done;
    expect(sent(waiting.s)).toEqual([control({ action: "play" })]);
    const back = woken(station, { state: "play" }, "IR");
    await vi.advanceTimersByTimeAsync(4000);
    await back.done;
    expect(sent(back.s)).toEqual([]);
    const input = held({ kind: "input", sourceId: "SPDIF", queueId: null });
    const digital = woken(input, { state: "ready" }, "SPDIF");
    await vi.advanceTimersByTimeAsync(4000);
    await digital.done;
    expect(sent(digital.s)).toEqual([]);
  });
});

describe("a streamer that wakes", () => {
  it("is asked for its queue again, twice, and not on a first word that it is on", async () => {
    inTheLounge();
    const s = FakeSocket.last;
    const asks = () => s.sent.filter(([p]) => p === "/queue/list").length;
    s.sent = [];
    s.hear("/system/power", { power: "ON" });
    await vi.advanceTimersByTimeAsync(11_000);
    expect(asks()).toBe(0);
    s.hear("/system/power", { power: "NETWORK" });
    s.hear("/system/power", { power: "ON" });
    await vi.advanceTimersByTimeAsync(2500);
    expect(asks()).toBe(1);
    await vi.advanceTimersByTimeAsync(7500);
    expect(asks()).toBe(2);
    await vi.advanceTimersByTimeAsync(MIN);
    expect(asks()).toBe(2);
  });
});
