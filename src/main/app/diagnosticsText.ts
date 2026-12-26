import type { NetworkInterfaceInfo } from "node:os";
import type { ConnectionState, KnownDevice, LogEntry } from "@shared/model";
import { listed } from "@shared/listed";
import type { Sweep } from "../device/discovery";
import { logLine } from "./logFile";

/**
 * COPY DIAGNOSTICS (0.20.0), the connect screen's button for someone whose streamer isn't found:
 * what a person helping them would ask for first, as text to paste into a message. The app sends
 * it nowhere. The version and system, this computer's networks (a streamer on another subnet shows
 * here), what the last search heard back (nothing at all points at the computer or the network;
 * other devices and no streamer points at the streamer), the streamers it remembers, and the log's
 * latest lines, a key or token in one hidden as the log file hides it. Another device is said by
 * its maker and model, never by its name, which is often a person's.
 */
export interface DiagnosticsFacts {
  app: string;
  system: string;
  at: Date;
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>;
  connection: ConnectionState;
  /** What the last search heard, or null when none has finished. */
  sweep: Sweep | null;
  known: readonly KnownDevice[];
  logs: readonly LogEntry[];
}

/** The site's contact form takes 5,000 characters; this leaves room for the question itself. */
export const DIAGNOSTICS_MAX = 4_000;

function networks(interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>): string {
  const found = Object.entries(interfaces).flatMap(([name, addrs]) =>
    (addrs ?? [])
      .filter((a) => a.family === "IPv4" && !a.internal)
      .map((a) => `${name} ${a.cidr ?? a.address}`),
  );
  return found.join(", ") || "none";
}

function connectionLine(c: ConnectionState): string {
  if (c.phase === "idle") return "none";
  const at = `${c.phase} ${c.phase === "disconnected" ? "from" : "to"} ${c.host}`;
  return c.phase === "disconnected" && c.reason ? `${at} (${c.reason})` : at;
}

function searchLine(s: Sweep | null): string {
  if (!s) return "none finished yet";
  const { streamers, others, unread } = s;
  const heard = streamers.length + others.length + unread;
  if (heard === 0) return "nothing answered";
  const parts = [
    `${heard} answered`,
    `streamers: ${streamers.map((d) => `${d.model || "unnamed model"} at ${d.host}`).join(", ") || "none"}`,
  ];
  if (others.length) parts.push(`others: ${listed([...new Set(others)], { max: 12 })}`);
  if (unread) parts.push(`couldn't be read: ${unread}`);
  return parts.join("; ");
}

export function diagnosticsText(f: DiagnosticsFacts): string {
  const head = [
    `TastyTunes ${f.app} on ${f.system}`,
    `Time: ${f.at.toISOString()}`,
    `Networks: ${networks(f.interfaces)}`,
    `Connection: ${connectionLine(f.connection)}`,
    `Last search: ${searchLine(f.sweep)}`,
    `Remembered: ${f.known.map((d) => `${d.model || "unnamed model"} at ${d.host}, last seen ${new Date(d.lastSeenAt).toISOString()}`).join("; ") || "none"}`,
    "Log:",
    "",
  ]
    .join("\n")
    .slice(0, DIAGNOSTICS_MAX);
  // the latest lines that fit, oldest first
  const lines: string[] = [];
  let room = DIAGNOSTICS_MAX - head.length;
  for (const e of [...f.logs].reverse()) {
    const line = logLine(e);
    if (line.length > room) break;
    room -= line.length;
    lines.unshift(line);
  }
  return head + lines.join("");
}
