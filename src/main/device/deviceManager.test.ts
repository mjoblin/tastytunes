import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushMessage } from "@shared/ipc";
import type { DiscoveredDevice } from "@shared/model";
import type { SmoipSocketEvents } from "./smoipSocket";

// The window's connection over a stand-in socket, on a network of streamers the test sets.
const net = vi.hoisted(() => ({ found: [] as unknown[] }));
vi.mock("./discovery", () => ({ discoverStreamers: () => Promise.resolve(net.found) }));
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
