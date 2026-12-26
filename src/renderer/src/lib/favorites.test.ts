import { describe, expect, it, vi } from "vitest";
import type { MediaServerInfo } from "@shared/model";

vi.mock("@/api", () => ({ tt: {}, QueueDeclined: class extends Error {} }));
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { favoriteHasRoute } = await import("./favorites");

const server = (udn: string, searchable: boolean): MediaServerInfo => ({
  udn,
  name: udn,
  model: null,
  isStreamer: !searchable,
  searchable,
});
const drive = server("drive", false);
const nas = server("nas", true);

describe("whether a favorite can be reached", () => {
  const away = { serverUdn: "a-nas-that-is-off" };
  const unnamed = { serverUdn: null };
  it("by its own server, or by any that can be searched", () => {
    expect(favoriteHasRoute({ serverUdn: "drive" }, [drive], [])).toBe(true);
    expect(favoriteHasRoute(away, [drive, nas], [])).toBe(true);
    expect(favoriteHasRoute(away, [], [])).toBe(false);
  });
  it("by the index of a server that can't be searched, once it is ready", () => {
    expect(favoriteHasRoute(unnamed, [drive], [])).toBe(false);
    expect(favoriteHasRoute(unnamed, [drive], [{ udn: "drive", state: "building" }])).toBe(false);
    expect(favoriteHasRoute(unnamed, [drive], [{ udn: "drive", state: "ready" }])).toBe(true);
    // an index whose server isn't there finds nothing to play
    expect(favoriteHasRoute(unnamed, [], [{ udn: "drive", state: "ready" }])).toBe(false);
  });
});
