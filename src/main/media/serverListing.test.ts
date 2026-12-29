import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaServerInfo } from "@shared/model";

const h = vi.hoisted(() => ({
  here: [] as string[],
  known: new Set<string>(),
  listed: [] as string[],
  fails: false,
  asks: 0,
  listings: 0,
  heard: (_host: string, _servers: MediaServerInfo[]): void => undefined,
}));
const servers = (): MediaServerInfo[] => h.here.map((udn) => ({ udn }) as MediaServerInfo);
vi.mock("./upnpBrowser", () => ({
  whenListed: (tell: typeof h.heard) => void (h.heard = tell),
  refreshServers: () => {
    h.listings++;
    if (h.fails) return Promise.reject(new Error("timed out"));
    return Promise.resolve(servers());
  },
  answersAgain: (_host: string, udns: string[]) => {
    h.asks++;
    return Promise.resolve(udns.some((u) => h.here.includes(u)));
  },
}));
vi.mock("./mediaIndex", () => ({
  ensureFresh: (_host: string, servers: MediaServerInfo[]) => {
    h.listed = servers.map((s) => s.udn);
    for (const u of h.listed) h.known.add(u);
  },
  unlistedServers: () => [...h.known].filter((u) => !h.listed.includes(u)),
}));

const HOST = "192.168.1.45";
const MINUTE = 60_000;
let host: string | null = HOST;
let told: string[][] = [];
let listing: typeof import("./serverListing");

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  Object.assign(h, { here: ["usb", "nas"], listed: [], fails: false, asks: 0, listings: 0 });
  h.known.clear();
  host = HOST;
  told = [];
  listing = await import("./serverListing");
  listing.initServerListing({
    host: () => host,
    tell: (servers) => void told.push(servers.map((s) => s.udn)),
  });
  await listing.listServers(HOST);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a media server that left the network", () => {
  it("is not looked for while every server is listed", async () => {
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(h.asks).toBe(0);
    expect(h.listings).toBe(1);
  });

  it("is listed again, and said, within seconds of answering", async () => {
    h.here = ["usb"];
    listing.listServersAnew(HOST);
    await vi.advanceTimersByTimeAsync(6_000);
    expect(told.at(-1)).toEqual(["usb"]);
    expect(h.asks).toBe(1);
    h.here = ["usb", "nas"];
    await vi.advanceTimersByTimeAsync(10_000);
    expect(told.at(-1)).toEqual(["usb", "nas"]);
    // and the looking ends there
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(h.asks).toBe(2);
  });

  it("is asked for less and less often, and a whole listing never made for it", async () => {
    h.here = ["usb"];
    listing.listServersAnew(HOST);
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(h.asks).toBeGreaterThanOrEqual(7);
    await vi.advanceTimersByTimeAsync(10 * MINUTE);
    const before = h.asks;
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(h.asks - before).toBe(12);
    expect(h.listings).toBe(2);
  });

  it("waits for a streamer, and starts over with the next to connect", async () => {
    h.here = ["usb"];
    listing.listServersAnew(HOST);
    host = null;
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(h.asks).toBe(0);
    host = HOST;
    listing.listServersAnew(HOST);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(h.asks).toBe(1);
  });
});

describe("a listing made by a lookup", () => {
  it("that misses a server is said, and the server looked for until it is back", async () => {
    h.here = ["usb"];
    h.heard(HOST, servers());
    expect(told.at(-1)).toEqual(["usb"]);
    h.here = ["usb", "nas"];
    await vi.advanceTimersByTimeAsync(5_000);
    expect(told.at(-1)).toEqual(["usb", "nas"]);
  });

  it("that finds a server for the first time says so", () => {
    h.here = ["usb", "nas", "new"];
    h.heard(HOST, servers());
    expect(told.at(-1)).toEqual(["usb", "nas", "new"]);
  });

  it("that finds the same servers, or another streamer's, changes nothing", () => {
    h.heard(HOST, servers().reverse());
    h.here = ["other"];
    h.heard("192.168.1.99", servers());
    expect(told).toHaveLength(1);
  });
});

describe("a listing the streamer didn't answer", () => {
  it("is made again", async () => {
    h.fails = true;
    await expect(listing.listServers(HOST)).rejects.toThrow("timed out");
    h.fails = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(told).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(60 * MINUTE);
    expect(h.listings).toBe(3);
  });
});
