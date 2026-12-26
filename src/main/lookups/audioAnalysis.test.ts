import { describe, expect, it } from "vitest";
import { audioAnalysisKey, type MediaIndexPools, type MediaNode } from "@shared/model";
import {
  albumDrMap,
  albumDrPut,
  audioAnalysisPut,
  audioDrMany,
  audioStatsMany,
  recordAlbumDrsFromTracks,
} from "./audioAnalysis";

const none = { dr: 0, peakDb: null, rmsDb: null, crestDb: null, peakQ: [0, 0], rmsQ: [0, 0] };

describe("audioStatsMany: what is known of each track", () => {
  it("has every measured track, a silent one with no figure among them", () => {
    audioAnalysisPut("band|lp|song|200", { ...none, dr: 12, lufs: -9.5, peakQ: [900, 800] });
    audioAnalysisPut("band|lp|silence|12", { ...none, lufs: null, lra: null });
    const keys = ["band|lp|song|200", "band|lp|silence|12", "band|lp|unplayed|180"];
    expect(audioStatsMany(keys)).toEqual({
      "band|lp|song|200": { dr: 12, lufs: -9.5, bpm: null, key: null },
      "band|lp|silence|12": { dr: null, lufs: null, bpm: null, key: null },
    });
    // a DR is shown only where there is one
    expect(audioDrMany(keys)).toEqual({ "band|lp|song|200": 12 });
  });
});

describe("an album's DR kept from before a withheld one was told from 0", () => {
  const node = (over: Partial<MediaNode>): MediaNode => ({
    id: over.title ?? "x",
    parentId: null,
    title: "x",
    upnpClass: "object.item.audioItem.musicTrack",
    isContainer: false,
    artUrl: null,
    artist: "Band",
    album: "Kept",
    year: null,
    trackNumber: null,
    durationSecs: 200,
    ...over,
  });
  const tracks = ["One", "Two", "Three"].map((title) => node({ title }));
  const album = node({
    title: "Kept",
    album: null,
    durationSecs: null,
    isContainer: true,
    upnpClass: "object.container.album.musicAlbum",
  });
  const pools: MediaIndexPools[] = [
    { udn: "u", serverName: "s", albums: [album], artists: [], tracks },
  ];
  const hist = [0, 5, 5];

  it("is taken out as the values are read, and recorded once the track has a DR", () => {
    const [one, two, three] = tracks.map((t) => audioAnalysisKey(t));
    audioAnalysisPut(one, { ...none, dr: 12, loudHist: hist });
    audioAnalysisPut(two, { ...none, dr: 12, loudHist: hist });
    audioAnalysisPut(three, { ...none, loudHist: null });
    const key = "band|kept|3||";
    albumDrPut(key, { dr: 8, tracks: 3, analyzedAt: 1, secs: 600 });
    expect(recordAlbumDrsFromTracks(pools)).toEqual([]);
    expect(albumDrMap()).toEqual({});
    // the tracks' own results stand, so nothing is measured again for it
    expect(audioDrMany([one, two, three])).toEqual({ [one]: 12, [two]: 12 });
    audioAnalysisPut(three, { ...none, dr: 9, loudHist: hist });
    expect(recordAlbumDrsFromTracks(pools, three).map((f) => [f.key, f.entry.dr])).toEqual([
      [key, 11],
    ]);
  });
});
