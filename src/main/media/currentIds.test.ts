import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaIndexPools, MediaNode, MediaServerInfo } from "@shared/model";

// An id in hand, before and after its server gave everything new ones.
const node = (id: string, title: string, over: Partial<MediaNode> = {}): MediaNode =>
  ({ id, title, artist: "Band", isContainer: true, ...over }) as MediaNode;
const pool = (albums: MediaNode[], tracks: MediaNode[] = []): MediaIndexPools =>
  ({ udn: "drive", name: "Drive", albums, tracks, artists: [] }) as unknown as MediaIndexPools;

let kept: MediaIndexPools[] = [];
let now: MediaIndexPools[] = [];
let rebuilt = false;
let server: Pick<MediaServerInfo, "isStreamer" | "searchable"> | null = null;
const currentIdFor = vi.fn<(host: string, udn: string, id: string) => Promise<string | null>>();
vi.mock("./mediaIndex", () => ({
  pools: () => now,
  poolsKept: () => kept,
  revalidate: () => Promise.resolve(rebuilt),
  serverKnown: () => server,
  currentIdFor: (host: string, udn: string, id: string) => currentIdFor(host, udn, id),
}));
class ObjectGoneError extends Error {}
vi.mock("./upnpBrowser", () => ({ ObjectGoneError }));
const { freshObjectId, idForPlay, withCurrentIds } = await import("./currentIds");

beforeEach(() => {
  kept = [pool([node("a1", "One"), node("a2", "Two")])];
  now = [pool([node("b2", "two "), node("b1", "One")])];
  rebuilt = true;
  server = null;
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

describe("the id a play starts from", () => {
  it("is asked about first on the streamer's own drive, where an old id can name another album", async () => {
    server = { isStreamer: true, searchable: false };
    expect(await idForPlay("h", "drive", "a2")).toEqual({ id: "b2" });
    now = [pool([])];
    expect(await idForPlay("h", "drive", "a2")).toEqual({ gone: "Two" });
  });

  it("is used as it is anywhere else, so a play never waits out an index", async () => {
    server = { isStreamer: false, searchable: true };
    expect(await idForPlay("h", "nas", "a2")).toEqual({ id: "a2" });
    server = null;
    expect(await idForPlay("h", "nas", "a2")).toEqual({ id: "a2" });
  });
});

describe("a play whose id its server says is gone", () => {
  const act = vi.fn<(id: string) => Promise<string>>();
  beforeEach(() => {
    act.mockReset();
    act.mockImplementation((id) =>
      id.startsWith("a") ? Promise.reject(new ObjectGoneError(id)) : Promise.resolve(id),
    );
  });
  const go = (): Promise<string> => withCurrentIds(() => "h", "drive", "a1", act);

  it("goes once more under the current ids", async () => {
    currentIdFor.mockImplementation((_h, _u, id) => Promise.resolve(id.replace("a", "b")));
    expect(await go()).toBe("b1");
    expect(act).toHaveBeenCalledTimes(2);
  });

  it("stays refused when it isn't found, and any other failure is never tried again", async () => {
    currentIdFor.mockResolvedValue(null);
    await expect(go()).rejects.toBeInstanceOf(ObjectGoneError);
    act.mockRejectedValue(new Error("timed out"));
    act.mockClear();
    await expect(go()).rejects.toThrow("timed out");
    expect(act).toHaveBeenCalledTimes(1);
  });
});
