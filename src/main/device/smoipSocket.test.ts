import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SmoipSocketEvents } from "./smoipSocket";

// The streamer's connection: tried again after it drops, waiting longer each time, never after it
// was closed on purpose, and dropped itself when the streamer stops answering.
class FakeWs extends EventEmitter {
  static OPEN = 1;
  static made: FakeWs[] = [];
  readyState = 0;
  sent: string[] = [];
  answersPings = true;
  terminated = false;
  constructor(readonly url: string) {
    super();
    FakeWs.made.push(this);
  }
  send(text: string): void {
    this.sent.push(text);
  }
  ping(): void {
    if (this.answersPings) queueMicrotask(() => this.emit("pong"));
  }
  close(): void {
    this.drop();
  }
  terminate(): void {
    this.terminated = true;
    this.drop();
  }
  open(): void {
    this.readyState = FakeWs.OPEN;
    this.emit("open");
  }
  drop(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit("close", 1006, Buffer.from(""));
  }
}
vi.mock("ws", () => ({ default: FakeWs }));
const { SmoipSocket } = await import("./smoipSocket");

const last = (): FakeWs => FakeWs.made[FakeWs.made.length - 1];
let said: string[] = [];
const events: SmoipSocketEvents = {
  onFrame: (f) => said.push(`frame ${f.path}`),
  onOutgoing: () => {},
  onConnecting: (n) => said.push(`connecting ${n}`),
  onConnected: () => said.push("connected"),
  onDisconnected: (why, again) => said.push(`gone (${why})${again ? ", again" : ""}`),
  onLog: () => {},
};

beforeEach(() => {
  FakeWs.made = [];
  said = [];
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a streamer that drops the connection", () => {
  it("is tried again, waiting longer each time up to eight seconds, then from the start again", async () => {
    const s = new SmoipSocket("10.0.0.5", events);
    s.connect();
    expect(last().url).toBe("ws://10.0.0.5:80/smoip");
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      const before = FakeWs.made.length;
      last().drop();
      let waited = 0;
      while (FakeWs.made.length === before && waited < 60_000) {
        await vi.advanceTimersByTimeAsync(100);
        waited += 100;
      }
      waits.push(waited);
    }
    expect(waits).toEqual([1_000, 2_000, 4_000, 8_000, 8_000, 8_000]);
    // one that connected starts over: the first wait after it is the shortest
    last().open();
    last().drop();
    const made = FakeWs.made.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(FakeWs.made.length).toBe(made + 1);
    s.close();
  });

  it("is let go once closed on purpose, a wait under way or not", async () => {
    const waiting = new SmoipSocket("10.0.0.5", events);
    waiting.connect();
    last().drop();
    waiting.close();
    const open = new SmoipSocket("10.0.0.6", events);
    open.connect();
    last().open();
    said = [];
    open.close();
    expect(said).toEqual(["gone (disconnected)"]);
    const made = FakeWs.made.length;
    await vi.advanceTimersByTimeAsync(120_000);
    open.connect();
    expect(FakeWs.made.length).toBe(made);
  });
});

describe("a streamer that stops answering", () => {
  it("is found by a health check, and by the regular one, and connected to again", async () => {
    const s = new SmoipSocket("10.0.0.5", events);
    s.connect();
    last().open();
    expect(await s.healthCheck()).toBe(true);
    const quiet = last();
    quiet.answersPings = false;
    const check = s.healthCheck();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(await check).toBe(false);
    expect(quiet.terminated).toBe(true);
    await vi.advanceTimersByTimeAsync(500);
    expect(last()).not.toBe(quiet);
    // the regular check, half a minute in, gives it five seconds
    const second = last();
    second.open();
    second.answersPings = false;
    await vi.advanceTimersByTimeAsync(34_900);
    expect(second.terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(200);
    expect(second.terminated).toBe(true);
    s.close();
  });

  it("isn't asked when it spoke a moment ago", async () => {
    const s = new SmoipSocket("10.0.0.5", events);
    s.connect();
    last().open();
    last().answersPings = false;
    last().emit("message", JSON.stringify({ path: "/zone/state" }));
    expect(await s.healthCheck()).toBe(true);
    expect(last().terminated).toBe(false);
    s.close();
  });
});

describe("what the streamer sends", () => {
  it("is passed on when it is a frame, anything else left, and a changed queue fetched once", () => {
    const s = new SmoipSocket("10.0.0.5", events);
    s.connect();
    last().open();
    said = [];
    for (const raw of ["not json", "null", "[]", "3", JSON.stringify({ path: "/zone/state" })])
      last().emit("message", raw);
    expect(said).toEqual(["frame /zone/state"]);
    last().sent = [];
    last().emit("message", JSON.stringify({ path: "/queue/info" }));
    s.suppressQueueRefetch = true;
    last().emit("message", JSON.stringify({ path: "/queue/info" }));
    expect(last().sent).toEqual([JSON.stringify({ path: "/queue/list" })]);
    s.close();
  });

  it("is sent nothing while it is closed, and each thing as asked once open", () => {
    const warned: string[] = [];
    const out: unknown[] = [];
    const s = new SmoipSocket("10.0.0.5", {
      ...events,
      onLog: (level, text) => void warned.push(`${level} ${text}`),
      onOutgoing: (f) => void out.push(f),
    });
    s.connect();
    expect(s.isOpen()).toBe(false);
    s.send("/zone/state", { mute: true });
    expect(last().sent).toEqual([]);
    expect(warned.some((w) => w.startsWith("warn dropped /zone/state"))).toBe(true);
    last().open();
    expect(s.isOpen()).toBe(true);
    last().sent = [];
    out.length = 0;
    s.send("/zone/state", { mute: true });
    s.send("/queue/list");
    const frames = [{ path: "/zone/state", params: { mute: true } }, { path: "/queue/list" }];
    expect(last().sent.map((t) => JSON.parse(t) as unknown)).toEqual(frames);
    expect(out).toEqual(frames);
    s.close();
  });

  it("says why it went: its own words, else the error before, else the code", () => {
    const s = new SmoipSocket("10.0.0.5", events);
    s.connect();
    last().open();
    last().readyState = 3;
    last().emit("close", 1000, Buffer.from("switched off"));
    expect(said.at(-1)).toBe("gone (switched off), again");
    s.close();
    const t = new SmoipSocket("10.0.0.5", events);
    t.connect();
    last().emit("error", new Error("no route"));
    last().drop();
    expect(said.at(-1)).toBe("gone (no route), again");
    t.close();
    const u = new SmoipSocket("10.0.0.5", events);
    u.connect();
    last().drop();
    expect(said.at(-1)).toBe("gone (closed (code 1006)), again");
    u.close();
  });
});
