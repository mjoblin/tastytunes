import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// A media server that answers late, stops partway, refuses, or is quick.
let server: Server;
let base = "";
let stream: typeof import("./audioStream");
beforeAll(async () => {
  vi.stubEnv("TASTYTUNES_ANALYSIS_STALL_MS", "150");
  stream = await import("./audioStream");
  server = createServer((req, res) => {
    if (req.url === "/never") return;
    if (req.url === "/refused") return void res.writeHead(404).end();
    // answers after longer than a silence partway may last, and before the first answer's own time
    if (req.url === "/slow") return void setTimeout(() => res.writeHead(200).end("flac"), 220);
    res.writeHead(200, { "content-length": "8" });
    res.write("flac");
    if (req.url !== "/stops") res.end("flac");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.closeAllConnections();
  server.close();
});

describe("a track's file opened in pieces", () => {
  it("says the server never answered, apart from a file it won't give", async () => {
    expect(await stream.openAudioStream(`${base}/never`)).toEqual({ error: "unanswered" });
    expect(await stream.openAudioStream(`${base}/refused`)).toBeNull();
    expect(stream.openAudioStreams()).toBe(0);
  });

  it("waits longer for the first answer than for a silence partway", async () => {
    const slow = await stream.openAudioStream(`${base}/slow`);
    if (!slow || !("id" in slow)) throw new Error("the slow file wasn't opened");
    expect(Buffer.from((await stream.readAudioStream(slow.id)) as Uint8Array).toString()).toBe(
      "flac",
    );
    const stops = await stream.openAudioStream(`${base}/stops`);
    if (!stops || !("id" in stops)) throw new Error("the stopping file wasn't opened");
    expect(await stream.readAudioStream(stops.id)).toEqual({ error: "stalled" });
  });
});
