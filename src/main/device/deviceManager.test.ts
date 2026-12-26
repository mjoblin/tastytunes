import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage } from "@shared/ipc";
import type { DiscoveredDevice } from "@shared/model";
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
vi.mock("./smoipHttp", () => ({
  getAudioSpec: () => Promise.resolve(null),
  getDisplaySpec: () => Promise.resolve(null),
  getPowerSpec: () => Promise.resolve(null),
  getPresets: () => Promise.resolve(null),
}));
const { DeviceManager } = await import("./deviceManager");
const { getSettings, updateSettings } = await import("../data/persist");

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
