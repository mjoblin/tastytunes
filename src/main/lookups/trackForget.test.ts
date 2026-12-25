import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeAll, describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import { cachedTrackInfo, forgetAlbumTracks } from "./trackInfo";

// The answers kept for an album's tracks, let go when its release changes: under every spelling a
// look could have asked with and been read from this copy, and nobody else's.
const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "Björn Band",
  album: "Première",
  year: null,
  trackNumber: null,
  durationSecs: 200,
  serverUdn: "uuid:a",
  ...over,
});
const KEPT = [
  // the files' own spelling, and the streamer's (each accent a character of its own)
  "björn band|première|first song",
  "björn band|première|first song".normalize("NFD"),
  // asked with the disc its tags add, and by a joined credit's lead artist
  "björn band|première [disc 2]|second song",
  "björn band & guest|première|second song",
  "lead:björn band|première|second song",
  // another album's track of the name, another artist's, and a track this copy doesn't hold
  "björn band|encore|first song",
  "other band|première|first song",
  "björn band|première|third song",
];
const query = (key: string) => {
  const [artist, album, title] = key.split("|");
  return { artist, album, title, duration: null };
};

beforeAll(() => {
  const cache = join(app.getPath("userData"), "cache");
  mkdirSync(cache, { recursive: true });
  writeFileSync(
    join(cache, "track.json"),
    JSON.stringify({ version: 4, entries: KEPT.map((k) => [k, { v: { title: k }, at: 1 }]) }),
  );
});

describe("the answers for an album's tracks forgotten", () => {
  it("under every spelling of their names a look could ask with, and no other track's", () => {
    const album = node({ title: "Première", isContainer: true });
    const joined = node({ title: "Second Song", artist: "Björn Band & Guest" });
    forgetAlbumTracks(album, [node({ title: "First Song" }), joined]);
    const left = KEPT.filter((k) => !k.startsWith("lead:") && cachedTrackInfo(query(k)));
    expect(left).toEqual([
      "björn band|encore|first song",
      "other band|première|first song",
      "björn band|première|third song",
    ]);
  });
});
