import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type MediaNode } from "@shared/model";
import type { ToolImpl } from "./mcp/toolkit";

// history_resume over a stand-in listening record and library index: which album the run of plays
// belongs to, and what is said when there is nothing to resume.
const events = vi.hoisted(() => [] as unknown[]);
const index = vi.hoisted(() => [] as unknown[]);
vi.mock("../data/persist", async (actual) => ({
  ...(await actual<typeof import("../data/persist")>()),
  getSettings: () => DEFAULT_SETTINGS,
}));
vi.mock("../data/listeningRecord", () => ({
  listeningRecord: { readAll: () => Promise.resolve({ events, unreadable: 0, later: 0 }) },
}));
vi.mock("../media/mediaIndex", async (actual) => ({
  ...(await actual<typeof import("../media/mediaIndex")>()),
  pools: () => index,
  poolsKept: () => index,
}));

const { McpBridge } = await import("./mcpServer");

const TITLE = "Greatest Hits";
/** An album and its tracks as a server lists them; a track by a guest is `Title / Artist`. */
function record(artist: string, titles: string[]): { album: MediaNode; tracks: MediaNode[] } {
  const base = {
    parentId: null,
    year: null,
    artUrl: `http://10.0.0.8/${encodeURIComponent(artist)}.jpg`,
    serverUdn: "uuid:nas",
  };
  const album = {
    ...base,
    id: `album-${artist}`,
    title: TITLE,
    artist,
    isContainer: true,
    upnpClass: "object.container.album.musicAlbum",
  } as unknown as MediaNode;
  const tracks = titles.map((line, i) => {
    const [title, guest] = line.split(" / ");
    return {
      ...base,
      id: `${artist}-${i + 1}`,
      title,
      artist: guest ?? artist,
      albumArtist: artist,
      album: TITLE,
      trackNumber: i + 1,
      durationSecs: 200,
      isContainer: false,
      upnpClass: "object.item.audioItem.musicTrack",
    };
  });
  return { album, tracks };
}
const holds = (...records: ReturnType<typeof record>[]): void => {
  index.splice(0, index.length, {
    udn: "uuid:nas",
    serverName: "NAS",
    artists: [],
    albums: records.map((r) => r.album),
    tracks: records.flatMap((r) => r.tracks),
  });
};
/** The tracks played one after another in the past hour, each for `secs` of its 200. */
const played = (tracks: Array<Pick<MediaNode, "title" | "artist">>, secs = 200): void => {
  const from = Date.now() - 3_600_000;
  events.splice(
    0,
    events.length,
    ...tracks.map((t, i) => ({
      v: 1,
      kind: "play",
      at: from + i * 200_000,
      tzOffsetMin: 0,
      title: t.title,
      artist: t.artist,
      album: TITLE,
      playedSeconds: secs,
      duration: 200,
      source: "Media Player",
      streamer: "uuid:evo",
      artUrl: null,
      sampleRate: null,
      bitDepth: null,
    })),
  );
};
async function resume(): Promise<unknown> {
  const dm = { snapshot: () => ({ devices: [] }), log: () => {}, setMcpStatus: () => {} };
  const bridge = new McpBridge(dm as never) as unknown as { toolImpls(): Record<string, ToolImpl> };
  const r = await bridge.toolImpls().history_resume.handler({});
  const [said] = r.content;
  return JSON.parse(said.type === "text" ? said.text : "null");
}

const lanterns = record("The Lanterns", ["Harbor", "Low Tide"]);
const parade = record("Dusk Parade", [
  "Atlas",
  "Ember",
  "Under Glass / Dusk Parade & June Vale",
  "North",
]);

describe("history_resume", () => {
  beforeEach(() => holds(lanterns, parade));

  it("offers the album that was playing where two artists' albums share its title", async () => {
    played(parade.tracks.slice(0, 3));
    expect(await resume()).toMatchObject({
      offer: { artist: "Dusk Parade", resume_from: { title: "North", track: 4, of: 4 } },
    });
  });

  it("offers a compilation by the track that played last", async () => {
    const various = record("Various Artists", ["Tin Roof / June Vale", "Slow Train / Paper Moons"]);
    holds(lanterns, various);
    played(various.tracks.slice(0, 1));
    expect(await resume()).toMatchObject({
      offer: { artist: "Various Artists", resume_from: { title: "Slow Train" } },
    });
  });

  it("says an album was played to the end only when it was", async () => {
    played(parade.tracks);
    expect(await resume()).toEqual({
      offer: null,
      reason: '"Greatest Hits" was played to the end.',
    });
    played([{ title: "Night Bus", artist: "Paper Moons" }]);
    expect(await resume()).toEqual({
      offer: null,
      reason: '"Greatest Hits" is in the library, but not with "Night Bus", the track played last.',
    });
  });
});
