import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  type ConnectionState,
  type McpStatus,
  type SleepTimer,
} from "@shared/model";

// The agents' server over a stand-in HTTP server (it "listens" at once and opens no port), a
// stand-in address picker: the address on 192.168.1.x once a streamer there is connected, else
// another interface's, and a token mint the test answers.
const mint = vi.hoisted(() => ({ fails: null as Error | null }));
vi.mock("../data/persist", async (actual) => ({
  ...(await actual<typeof import("../data/persist")>()),
  ensureMcpToken: () => (mint.fails ? Promise.reject(mint.fails) : Promise.resolve()),
}));
vi.mock("node:http", async (actual) => ({
  ...(await actual<typeof import("node:http")>()),
  createServer: () => ({
    on: () => {},
    listen: (_port: number, _host: string, done: () => void) => done(),
    closeAllConnections: () => {},
    close: () => {},
  }),
}));
vi.mock("./lanAddress", () => ({
  lanAddress: (streamer: string | null) =>
    streamer?.startsWith("192.168.1.") ? "192.168.1.7" : "10.0.0.5",
}));

// what is sent to a streamer an agent reached, by host
const sent = vi.hoisted(() => [] as string[]);
vi.mock("../device/smoipSocket", () => ({
  SmoipSocket: class {
    private open = true;
    constructor(readonly host: string) {}
    connect(): void {}
    close(): void {
      this.open = false;
    }
    isOpen(): boolean {
      return this.open;
    }
    send(path: string): void {
      sent.push(`${this.host} ${path}`);
    }
  },
}));

const { McpBridge } = await import("./mcpServer");
const { remoteStreamers } = await import("../device/remoteStreamer");

/** A bridge over a device manager that holds only its connection and what Settings was told. */
function bridge() {
  let connection: ConnectionState = { phase: "idle" };
  const said: McpStatus[] = [];
  const logged: string[] = [];
  const timer = { now: null as SleepTimer | null };
  const dm = {
    get connectionNow() {
      return connection;
    },
    get sleepNow() {
      return timer.now;
    },
    setSleep: (s: SleepTimer | null) => void (timer.now = s),
    setMcpStatus: (status: McpStatus | null, text: string, level = "info") => {
      logged.push(`${level}: ${text}`);
      if (status) said.push(status);
    },
    log: (level: string, _scope: string, text: string) => logged.push(`${level}: ${text}`),
  };
  const b = new McpBridge(dm as never);
  return {
    b,
    said,
    logged,
    timer,
    connect: (host: string) => {
      connection = { phase: "connected", host };
      b.streamerConnected();
    },
  };
}

const mcp = (bind: "lan" | "localhost") => ({
  mcp: { ...DEFAULT_SETTINGS.mcp, enabled: true, bind, port: 8765 },
});

describe("the agents' address", () => {
  it("moves to the streamer's network when one connects after the server started", () => {
    const { b, said, connect } = bridge();
    b.sync(mcp("lan"));
    expect(said.at(-1)?.url).toBe("http://10.0.0.5:8765/mcp");
    connect("192.168.1.20");
    expect(said.at(-1)).toEqual({ running: true, url: "http://192.168.1.7:8765/mcp", error: null });
    // the same address again says nothing new
    const n = said.length;
    connect("192.168.1.20");
    expect(said).toHaveLength(n);
    b.stop();
  });

  it("says nothing new on this computer alone, or with the server off", () => {
    const local = bridge();
    local.b.sync(mcp("localhost"));
    const n = local.said.length;
    local.connect("192.168.1.20");
    expect(local.said).toHaveLength(n);
    expect(local.said.at(-1)?.url).toBe("http://127.0.0.1:8765/mcp");
    local.b.stop();
    const off = bridge();
    off.connect("192.168.1.20");
    expect(off.said).toEqual([]);
  });
});

describe("the agents' token", () => {
  it("says on the card and in the log when the first one couldn't be made", async () => {
    mint.fails = new Error("ENOSPC: no space left on device");
    const { b, said, logged } = bridge();
    b.sync(mcp("lan"));
    await vi.waitFor(() => expect(said.at(-1)?.tokenFailed).toBe(true));
    expect(said.at(-1)).toEqual({
      running: true,
      url: "http://10.0.0.5:8765/mcp",
      error: null,
      tokenFailed: true,
    });
    expect(logged).toContain("error: the token couldn't be made (ENOSPC: no space left on device)");
    // a start that makes it says nothing of the last one's failure
    mint.fails = null;
    b.stop();
    b.sync(mcp("lan"));
    expect(said.at(-1)).toEqual({ running: true, url: "http://10.0.0.5:8765/mcp", error: null });
    b.stop();
  });
});

describe("a sleep timer an agent armed on another streamer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    for (const host of remoteStreamers.hosts()) remoteStreamers.drop(host);
    vi.useRealTimers();
  });
  const inMinutes = (minutes: number): SleepTimer => ({
    action: "pause",
    minutes,
    firesAt: Date.now() + minutes * 60_000,
    trackKey: null,
  });

  it("is the window's once the window shows that streamer, so cancelling there cancels it", async () => {
    const { connect, timer } = bridge();
    connect("192.168.1.20");
    const armed = inMinutes(30);
    const kitchen = remoteStreamers.get("192.168.1.30");
    kitchen.setSleep(armed);
    connect("192.168.1.20");
    expect(timer.now).toBeNull();
    connect("192.168.1.30");
    expect(timer.now).toEqual(armed);
    timer.now = null;
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(sent).toEqual([]);
  });

  it("gives way to one the window has already", () => {
    const { connect, timer } = bridge();
    const own = inMinutes(10);
    timer.now = own;
    remoteStreamers.get("192.168.1.30").setSleep(inMinutes(30));
    connect("192.168.1.30");
    expect(timer.now).toEqual(own);
  });

  it("leaves an agent's connection without one as it is", () => {
    remoteStreamers.get("192.168.1.30");
    bridge().connect("192.168.1.30");
    expect(remoteStreamers.hosts()).toEqual(["192.168.1.30"]);
  });
});

describe("a request to the agents' server", () => {
  /** The status one is answered with. */
  async function answer(url: string): Promise<number[]> {
    const { b } = bridge();
    const statuses: number[] = [];
    const res = { writeHead: (n: number) => (statuses.push(n), res), end: () => res };
    const req = { url, method: "GET", headers: { host: "192.168.1.7:8765" }, socket: {} };
    type Route = (req: unknown, res: unknown, bind: string) => Promise<void>;
    await (b as unknown as { route: Route }).route(req, res, "lan");
    return statuses;
  }

  it("is refused, not left waiting, when its address is no address", async () => {
    expect(await answer("//")).toEqual([400]);
    expect(await answer("/elsewhere")).toEqual([404]);
  });
});
