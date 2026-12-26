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
vi.mock("./smoipHttp", () => ({
  getAudioSpec: () => Promise.resolve(null),
  getPowerSpec: () => Promise.resolve(null),
  getPresets: () => Promise.resolve(null),
}));
const { RemoteStreamer, RemoteStreamers } = await import("./remoteStreamer");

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

beforeEach(() => void vi.useFakeTimers());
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
