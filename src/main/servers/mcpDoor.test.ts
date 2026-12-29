import { createServer, request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { MCP_CLUSTERS } from "@shared/mcpCatalog";
import { DEFAULT_SETTINGS, type AppSettings } from "@shared/model";

// WHO THE AGENTS' SERVER ANSWERS, over a real one on this computer: a request made to look as if it
// came from another machine needs the token, a page's from elsewhere is refused with or without it,
// and what is off in Settings isn't there to be called.
const TOKEN = "the-real-token-0123456789";
let settings: AppSettings;
vi.mock("../data/persist", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  getSettings: () => settings,
}));
vi.mock("../data/secrets", async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  getSecret: () => Promise.resolve(TOKEN),
}));
const { McpBridge } = await import("./mcpServer");

let server: Server;
let bind: "localhost" | "lan";
/** The address a request says it is from. */
let from: string;
const logged: string[] = [];
beforeAll(async () => {
  const dm = {
    snapshot: () => ({ connection: { phase: "idle" }, devices: [] }),
    setMcpStatus: (_s: unknown, text: string) => void logged.push(text),
    onMcp: () => {},
    log: () => {},
  };
  const b = new McpBridge(dm as never) as unknown as {
    route(req: unknown, res: unknown, bind: string): Promise<void>;
  };
  server = createServer((req, res) => {
    Object.defineProperty(req.socket, "remoteAddress", { value: from, configurable: true });
    void b.route(req, res, bind);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  settings = structuredClone(DEFAULT_SETTINGS);
  bind = "lan";
  from = "192.168.1.30";
  logged.length = 0;
});

interface Answer {
  status: number;
  headers: Record<string, unknown>;
  body: string;
}
const call = (method: string, params: object = {}): string =>
  JSON.stringify({ jsonrpc: "2.0", id: 1, method, params });
function ask(
  over: { path?: string; method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Answer> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        port,
        host: "127.0.0.1",
        path: over.path ?? "/mcp",
        method: over.method ?? "POST",
        agent: false,
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${TOKEN}`,
          ...over.headers,
        },
      },
      (res) => {
        let body = "";
        res.on("data", (c: Buffer) => (body += c.toString()));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
      },
    );
    req.on("error", reject);
    req.end(over.body ?? call("tools/list"));
  });
}
const tools = async (): Promise<string[]> => {
  const r = await ask();
  return (JSON.parse(r.body) as { result: { tools: Array<{ name: string }> } }).result.tools.map(
    (t) => t.name,
  );
};

describe("a request from another machine", () => {
  it("is answered with the token, and only the whole of it", async () => {
    expect((await ask()).status).toBe(200);
    for (const authorization of [
      "",
      TOKEN,
      "Bearer",
      "Bearer ",
      `Bearer ${TOKEN.slice(0, -1)}x`,
      `Bearer ${TOKEN}x`,
      `Bearer ${TOKEN.toUpperCase()}`,
      `Basic ${TOKEN}`,
    ]) {
      const r = await ask({ headers: { authorization } });
      expect([authorization, r.status]).toEqual([authorization, 401]);
      expect(r.headers["www-authenticate"]).toContain("Bearer");
      expect(r.body).not.toContain(TOKEN);
    }
  });

  it("needs it whatever address of another machine it comes from", async () => {
    for (from of ["10.0.0.4", "::ffff:192.168.1.30", "fe80::1", "128.0.0.1", ""])
      expect([from, (await ask({ headers: { authorization: "" } })).status]).toEqual([from, 401]);
  });
});

describe("a request from this computer", () => {
  it("needs no token, however its address is written, with the network let in or not", async () => {
    for (from of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "127.1.2.3"])
      for (bind of ["localhost", "lan"] as const)
        expect([from, bind, (await ask({ headers: { authorization: "" } })).status]).toEqual([
          from,
          bind,
          200,
        ]);
  });
});

describe("any request", () => {
  it("is refused for a page elsewhere, with the token too", async () => {
    for (from of ["127.0.0.1", "192.168.1.30"])
      for (const origin of ["https://a.test", "http://192.168.1.30", "null"])
        expect([origin, (await ask({ headers: { origin } })).status]).toEqual([origin, 403]);
    expect((await ask({ headers: { origin: "http://localhost:6274" } })).status).toBe(200);
  });

  it("is refused for a site that points its own name at this computer", async () => {
    from = "127.0.0.1";
    const page = { host: "a.test:8555", origin: "http://a.test:8555", authorization: "" };
    for (bind of ["localhost", "lan"] as const)
      expect([bind, (await ask({ headers: page })).status]).toEqual([bind, 403]);
    // on this computer alone, by the name it was asked for, whether or not a page says where it is
    bind = "localhost";
    expect((await ask({ headers: { host: "a.test:8555" } })).status).toBe(403);
    expect((await ask({ headers: { host: "localhost:8555" } })).status).toBe(200);
  });

  it("has one place, one method and one kind of body", async () => {
    expect((await ask({ path: "/" })).status).toBe(404);
    expect((await ask({ path: "/mcp/more" })).status).toBe(404);
    expect((await ask({ method: "GET", body: "" })).status).toBe(405);
    expect((await ask({ headers: { "content-type": "text/plain" } })).status).toBe(415);
  });

  it("that is broken is an error answer and a line in the log, the server still up", async () => {
    expect((await ask({ body: "{" })).status).toBe(500);
    expect(logged.at(-1)).toContain("request failed");
    expect((await ask()).status).toBe(200);
  });

  it("is refused past a megabyte", async () => {
    const got = await ask({ body: `"${"x".repeat(1_100_000)}"` }).then(
      (r) => r.status,
      () => "closed",
    );
    expect([413, "closed"]).toContain(got);
    expect((await ask()).status).toBe(200);
  });
});

describe("the tools an agent sees", () => {
  const optIn = MCP_CLUSTERS.filter((c) => c.optIn);
  const always = MCP_CLUSTERS.filter((c) => !c.optIn);

  it("are every group but the ones that ask to be turned on", async () => {
    expect(optIn.length).toBeGreaterThan(0);
    expect((await tools()).sort()).toEqual(
      always.flatMap((c) => c.tools.map((t) => t.name)).sort(),
    );
  });

  it("leave out a tool turned off, which can't be called either", async () => {
    settings.mcp.disabledTools = ["set_volume"];
    expect(await tools()).not.toContain("set_volume");
    const r = await ask({ body: call("tools/call", { name: "set_volume", arguments: {} }) });
    expect(r.body).toMatch(/not found/i);
    const off = optIn[0].tools[0].name;
    const o = await ask({ body: call("tools/call", { name: off, arguments: {} }) });
    expect(o.body).toMatch(/not found/i);
  });

  it("say plainly when one can't be done, as an answer and not a failure", async () => {
    const r = await ask({ body: call("tools/call", { name: "pause", arguments: {} }) });
    expect(r.status).toBe(200);
    expect((JSON.parse(r.body) as { result: { isError?: boolean } }).result.isError).toBe(true);
  });
});
