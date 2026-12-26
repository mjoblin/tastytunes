import type { NetworkInterfaceInfo } from "node:os";
import { describe, expect, it } from "vitest";
import type { LogEntry } from "@shared/model";
import { DIAGNOSTICS_MAX, diagnosticsText, type DiagnosticsFacts } from "./diagnosticsText";

const v4 = (address: string, cidr: string, internal = false): NetworkInterfaceInfo => ({
  family: "IPv4",
  address,
  cidr,
  internal,
  netmask: "",
  mac: "",
});
const log = (text: string, at = 0): LogEntry => ({ at, level: "info", scope: "discovery", text });
const facts: DiagnosticsFacts = {
  app: "0.20.0",
  system: "macOS 26.1 (arm64)",
  at: new Date(0),
  interfaces: {
    lo0: [v4("127.0.0.1", "127.0.0.1/8", true)],
    en0: [v4("10.0.0.8", "10.0.0.8/24")],
    utun4: [v4("10.9.0.2", "10.9.0.2/32")],
  },
  connection: { phase: "idle" },
  sweep: { streamers: [], others: [], unread: 0 },
  known: [],
  logs: [log("found 0 streamer(s)")],
};

describe("the copied diagnostics", () => {
  it("say the version, the system, the networks and what the search heard", () => {
    expect(diagnosticsText(facts)).toBe(
      [
        "TastyTunes 0.20.0 on macOS 26.1 (arm64)",
        "Time: 1970-01-01T00:00:00.000Z",
        "Networks: en0 10.0.0.8/24, utun4 10.9.0.2/32",
        "Connection: none",
        "Last search: nothing answered",
        "Remembered: none",
        "Log:",
        "1970-01-01T00:00:00.000Z info  [discovery] found 0 streamer(s)",
        "",
      ].join("\n"),
    );
  });

  it("tell a silent network from one where only other devices answer", () => {
    const heard = diagnosticsText({
      ...facts,
      sweep: { streamers: [], others: ["Acme Speaker", "Acme Speaker", "Acme TV"], unread: 1 },
      connection: {
        phase: "disconnected",
        host: "10.0.0.5",
        reason: "connect EHOSTUNREACH 10.0.0.5:80",
        reconnecting: true,
      },
    });
    expect(heard).toContain(
      "Last search: 4 answered; streamers: none; others: Acme Speaker and Acme TV; couldn't be read: 1\n",
    );
    expect(heard).toContain(
      "Connection: disconnected from 10.0.0.5 (connect EHOSTUNREACH 10.0.0.5:80)\n",
    );
    expect(diagnosticsText({ ...facts, sweep: null })).toContain("Last search: none finished yet");
  });

  it("hide a key or token in a log line", () => {
    const text = diagnosticsText({ ...facts, logs: [log("sent with token=abc123secret")] });
    expect(text).toContain("token=[hidden]");
    expect(text).not.toContain("abc123secret");
  });

  it("fit the site's contact form with the log's latest lines, oldest first", () => {
    const logs = Array.from({ length: 300 }, (_, i) => log(`line ${i} of the log`, i));
    const text = diagnosticsText({ ...facts, logs });
    expect(text.length).toBeLessThanOrEqual(DIAGNOSTICS_MAX);
    const kept = [...text.matchAll(/line (\d+) of/g)].map((m) => Number(m[1]));
    expect(kept.at(-1)).toBe(299);
    expect(kept).toEqual(Array.from({ length: kept.length }, (_, i) => 300 - kept.length + i));
  });
});
