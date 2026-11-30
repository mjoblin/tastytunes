import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FileTags } from "./fileTags";
import {
  asksFor,
  candidatesOf,
  releaseTrackAt,
  releaseTracks,
  trackListAgrees,
  type CopyTrack,
  type MbReleaseAnswer,
} from "./releaseMatch";

// MusicBrainz's answer to the one release request (RELEASE_INC) for "Blur: The Best Of", 18 tracks,
// as it answered on 2026-11-29.
const release = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-blur-the-best-of.json"),
    "utf8",
  ),
) as MbReleaseAnswer;
/** The copy as its files say: each track's title, and its length a second off MusicBrainz's. */
const copy: CopyTrack[] = releaseTracks(release).map((t) => ({
  title: t.title ?? "",
  secs: Math.round((t.length ?? 0) / 1000) + 1,
}));
const tags = (over: Partial<FileTags>): FileTags => ({
  recordingId: null,
  releaseTrackId: null,
  releaseId: null,
  releaseGroupId: null,
  isrcs: [],
  barcode: null,
  catalogNumber: null,
  label: null,
  title: null,
  artist: null,
  album: null,
  albumArtist: null,
  track: null,
  disc: null,
  date: null,
  ...over,
});

describe("whether a release is this copy", () => {
  it("takes the release whose track list is the copy's, lengths a second apart", () => {
    expect(releaseTracks(release)).toHaveLength(18);
    expect(trackListAgrees(copy, release)).toBe(true);
  });

  it("refuses another count, and lengths that disagree", () => {
    expect(trackListAgrees(copy.slice(1), release)).toBe(false);
    // six tracks of 18 half a minute off: another edition's cuts
    const edited = copy.map((c, i) => (i % 3 === 0 ? { ...c, secs: (c.secs ?? 0) + 30 } : c));
    expect(trackListAgrees(edited, release)).toBe(false);
  });

  it("takes every length agreeing whatever the titles, and the titles where no length is known", () => {
    const foreign = copy.map((c, i) => ({ ...c, title: `Titre ${i + 1}` }));
    expect(trackListAgrees(foreign, release)).toBe(true);
    const untimed = copy.map((c) => ({ ...c, secs: null }));
    expect(trackListAgrees(untimed, release)).toBe(true);
    // an edition's suffix is the same title
    const remastered = copy.map((c) => ({ ...c, title: `${c.title} (2012 Remaster)`, secs: null }));
    expect(trackListAgrees(remastered, release)).toBe(true);
  });
});

describe("a track at its place on the release", () => {
  it("takes the release's track at the copy's track's place, its length agreeing", () => {
    expect(releaseTrackAt(copy, 1, release)?.title).toBe("Song 2");
  });

  it("refuses a place whose length disagrees, past either end, or another count", () => {
    const long = copy.map((c, i) => (i === 1 ? { ...c, secs: (c.secs ?? 0) + 240 } : c));
    expect(releaseTrackAt(long, 1, release)).toBeNull();
    expect(releaseTrackAt(copy, -1, release)).toBeNull();
    expect(releaseTrackAt(copy, 18, release)).toBeNull();
    expect(releaseTrackAt(copy.slice(1), 1, release)).toBeNull();
  });

  it("takes the title where a length isn't known", () => {
    const untimed = copy.map((c) => ({ ...c, secs: null }));
    expect(releaseTrackAt(untimed, 1, release)?.title).toBe("Song 2");
    const renamed = untimed.map((c, i) => (i === 1 ? { ...c, title: "Song 3" } : c));
    expect(releaseTrackAt(renamed, 1, release)).toBeNull();
  });
});

describe("what to ask, strongest first", () => {
  it("asks the release the tags name, then ISRCs, the barcode, the catalog number, the group", () => {
    const asks = asksFor([
      tags({ releaseId: release.id, isrcs: ["GBAYE1200348"], barcode: "724352986828" }),
      tags({ releaseId: release.id, isrcs: ["GBAYE9600015"], catalogNumber: "7243 5 29871 2 2" }),
    ]);
    expect(asks).toEqual([
      { kind: "release", id: release.id },
      { kind: "isrc", isrc: "GBAYE1200348" },
      { kind: "isrc", isrc: "GBAYE9600015" },
      { kind: "barcode", barcode: "724352986828" },
      { kind: "catalog", catalog: "7243 5 29871 2 2" },
      { kind: "group" },
    ]);
  });

  it("asks no release when the tags name two, and only the group with no tags", () => {
    const asks = asksFor([
      tags({ releaseId: release.id }),
      tags({ releaseId: "00000000-0000-4000-8000-000000000000" }),
    ]);
    expect(asks).toEqual([{ kind: "group" }]);
    expect(asksFor([null, null])).toEqual([{ kind: "group" }]);
  });
});

describe("which listed releases to ask in full", () => {
  it("only the copy's count, its own title first, official, earliest; an unknown count last", () => {
    const listed = [
      { id: "other-count", title: "Blur: The Best Of", status: "Official", "track-count": 17 },
      {
        id: "late",
        title: "Blur: The Best Of",
        status: "Official",
        date: "2009",
        "track-count": 18,
      },
      {
        id: "early",
        title: "Blur: The Best Of",
        status: "Official",
        date: "2000-10-30",
        "track-count": 18,
      },
      {
        id: "promo",
        title: "Blur: The Best Of",
        status: "Promotion",
        date: "2000",
        "track-count": 18,
      },
      { id: "renamed", title: "The Best Of", status: "Official", date: "1999", "track-count": 18 },
      { id: "unknown", title: "Blur: The Best Of", status: "Official", date: "1998" },
    ];
    expect(candidatesOf(listed, 18, "Blur: The Best Of", 6)).toEqual([
      "early",
      "late",
      "promo",
      "renamed",
      "unknown",
    ]);
  });
});
