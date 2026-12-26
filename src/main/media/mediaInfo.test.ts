import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { playingFacts, type MediaInfoQuery, type MediaNode } from "@shared/model";
import { startFakeStreamer, type FakeStreamer } from "./__fixtures__/fakeStreamer";
import { lookupMediaInfo } from "./mediaInfo";
import * as mediaIndex from "./mediaIndex";
import { rebuild, status } from "./mediaIndex";
import { refreshServers } from "./upnpBrowser";

describe("lookupMediaInfo: a show and an act on the streamer's USB drive after its ids rotate", () => {
  // the streamer's own USB server: on its address, Browse-only, its ids re-minted by the mount
  let drive: FakeStreamer;
  let builtBefore: number | null = null;
  const builtAt = (): number | null =>
    status().find((s) => s.udn === "mock-udn-1")?.builtAt ?? null;
  const q: MediaInfoQuery = {
    kind: "track",
    title: "Mock Track 3",
    artist: "The Mock Artists",
    album: "Amber Nights",
  };

  beforeAll(async () => {
    drive = await startFakeStreamer({ searchCaps: "", rotatingIds: true, artists: 3 });
    const own = (await refreshServers(drive.host)).find((s) => s.udn === "mock-udn-1");
    if (!own) throw new Error("the fake streamer lists no server");
    await rebuild(drive.host, own);
    builtBefore = builtAt();
    drive.rotate();
  });

  afterAll(() => drive.stop());

  it("answers a show from the index as it stands, and starts no rebuild", async () => {
    const shown = await lookupMediaInfo(drive.host, q, "show");
    expect(shown?.node.id).toBe("26:alb-1-t3");
    expect(builtBefore).not.toBeNull();
    expect(builtAt()).toBe(builtBefore);
  });

  it("confirms an act, rebuilds and answers the new id", async () => {
    const acted = await lookupMediaInfo(drive.host, q, "act");
    expect(acted?.node.id).toBe("27:alb-1-t3");
    expect(builtAt()).not.toBe(builtBefore);
  });
});

describe("lookupMediaInfo: tracks and copies alike in every name", () => {
  const row = (id: string, over: Partial<MediaNode>): MediaNode => ({
    id,
    parentId: null,
    title: "Allegro",
    upnpClass: "object.item.audioItem.musicTrack",
    isContainer: false,
    artUrl: "http://nas.test/art/album.jpg",
    artist: "The Players",
    album: "Concertos",
    year: null,
    trackNumber: null,
    durationSecs: 200,
    serverUdn: "uuid:nas",
    ...over,
  });
  const indexed = (...tracks: MediaNode[]): void => {
    vi.spyOn(mediaIndex, "pools").mockReturnValue([
      { udn: "uuid:nas", serverName: "NAS", tracks, albums: [], artists: [] },
    ]);
  };
  /** The file found for a play of these facts. */
  const playing = async (md: {
    duration?: number;
    sample_rate?: number;
    bit_depth?: number;
    art_url?: string;
  }): Promise<string | undefined> => {
    const names = { title: "Allegro", artist: "The Players", album: "Concertos" };
    const q: MediaInfoQuery = { kind: "track", ...names, facts: playingFacts(md) };
    return (await lookupMediaInfo(null, q, "show"))?.node.id;
  };
  afterAll(() => vi.restoreAllMocks());

  it("finds the movement playing, by its length, among those of one title on an album", async () => {
    indexed(row("first", { durationSecs: 200 }), row("third", { durationSecs: 420 }));
    expect(await playing({ duration: 421 })).toBe("third");
    expect(await playing({ duration: 200 })).toBe("first");
    // a length neither has (the last track's, at a change of track) says nothing
    expect(await playing({ duration: 305 })).toBe("first");
    expect(await playing({})).toBe("first");
  });

  it("finds the copy playing, by its rate and depth or its picture", async () => {
    const format = (rate: number, bits: number) => ({ codec: "FLAC", rate, bits });
    indexed(
      row("cd", { format: format(44100, 16) }),
      row("hires", { format: format(96000, 24), artUrl: "http://nas.test/art/hires.jpg" }),
    );
    expect(await playing({ duration: 200, sample_rate: 96000, bit_depth: 24 })).toBe("hires");
    expect(await playing({ duration: 200, sample_rate: 44100, bit_depth: 16 })).toBe("cd");
    expect(await playing({ art_url: "http://nas.test/art/hires.jpg?size=600" })).toBe("hires");
  });

  it("keeps to the album named before any length", async () => {
    indexed(
      row("elsewhere", { album: "Encores", durationSecs: 420 }),
      row("here", { durationSecs: 200 }),
    );
    expect(await playing({ duration: 420 })).toBe("here");
  });
});
