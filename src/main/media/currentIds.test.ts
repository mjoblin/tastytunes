import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaIndexPools, MediaNode } from "@shared/model";

// An id in hand, before and after its server gave everything new ones.
const node = (id: string, title: string, over: Partial<MediaNode> = {}): MediaNode =>
  ({ id, title, artist: "Band", isContainer: true, ...over }) as MediaNode;
const pool = (albums: MediaNode[], tracks: MediaNode[] = []): MediaIndexPools =>
  ({ udn: "drive", name: "Drive", albums, tracks, artists: [] }) as unknown as MediaIndexPools;

let kept: MediaIndexPools[] = [];
let now: MediaIndexPools[] = [];
let rebuilt = false;
const currentIdFor = vi.fn<(host: string, udn: string, id: string) => Promise<string | null>>();
vi.mock("./mediaIndex", () => ({
  pools: () => now,
  poolsKept: () => kept,
  revalidate: () => Promise.resolve(rebuilt),
  currentIdFor: (host: string, udn: string, id: string) => currentIdFor(host, udn, id),
}));
class ObjectGoneError extends Error {}
vi.mock("./upnpBrowser", () => ({ ObjectGoneError }));
const { freshObjectId, withCurrentIds } = await import("./currentIds");

beforeEach(() => {
  kept = [pool([node("a1", "One"), node("a2", "Two")])];
  now = [pool([node("b2", "two "), node("b1", "One")])];
  rebuilt = true;
  currentIdFor.mockReset();
});

describe("an id asked about before it is used", () => {
  it("is itself while its server's ids stand", async () => {
    rebuilt = false;
    expect(await freshObjectId("h", "drive", "a2")).toEqual({ id: "a2" });
  });

  it("is the same album's new one once they moved, or said to be gone by its title", async () => {
    expect(await freshObjectId("h", "drive", "a2")).toEqual({ id: "b2" });
    now = [pool([node("b2", "Two", { artist: "Another" })])];
    expect(await freshObjectId("h", "drive", "a2")).toEqual({ gone: "Two" });
    expect(await freshObjectId("h", "drive", "never")).toEqual({ gone: "never" });
  });

  it("tells a track's copies apart by their album", async () => {
    const song = (id: string, album: string): MediaNode =>
      node(id, "Song", { isContainer: false, album });
    kept = [pool([], [song("t1", "Live")])];
    now = [pool([], [song("n1", "Studio"), song("n2", "Live")])];
    expect(await freshObjectId("h", "drive", "t1")).toEqual({ id: "n2" });
  });
});

describe("a play whose id its server says is gone", () => {
  const act = vi.fn<(id: string, from?: string) => Promise<string>>();
  beforeEach(() => {
    act.mockReset();
    act.mockImplementation((id, from) =>
      id.startsWith("a")
        ? Promise.reject(new ObjectGoneError(id))
        : Promise.resolve(`${id} ${from}`),
    );
  });
  const go = (from?: string): Promise<string> =>
    withCurrentIds(() => "h", "drive", "a1", from, act);

  it("goes once more under the current ids", async () => {
    currentIdFor.mockImplementation((_h, _u, id) => Promise.resolve(id.replace("a", "b")));
    expect(await go("a7")).toBe("b1 b7");
    expect(act).toHaveBeenCalledTimes(2);
  });

  it("stays refused when either isn't found, and any other failure is never tried again", async () => {
    currentIdFor.mockImplementation((_h, _u, id) => Promise.resolve(id === "a1" ? "b1" : null));
    await expect(go("a7")).rejects.toBeInstanceOf(ObjectGoneError);
    act.mockRejectedValue(new Error("timed out"));
    act.mockClear();
    await expect(go()).rejects.toThrow("timed out");
    expect(act).toHaveBeenCalledTimes(1);
  });
});
