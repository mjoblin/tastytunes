import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FileTags } from "./fileTags";
import {
  asksFor,
  candidatesOf,
  mediumAgrees,
  namedCandidates,
  releaseTrackAt,
  releaseTracks,
  trackListAgrees,
  type CopyTrack,
  type MbReleaseAnswer,
  type MbReleaseListed,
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
  it("asks the release the tags name, the barcode, the catalog number, then ISRCs, the group, the name", () => {
    // an ISRC finds the album but never names the pressing (the real listing for Song 2's names
    // a dozen 18-track pressings of the Best Of): it comes after what does
    const asks = asksFor([
      tags({ releaseId: release.id, isrcs: ["GBAYE1200348"], barcode: "724352986828" }),
      tags({ releaseId: release.id, isrcs: ["GBAYE9600015"], catalogNumber: "7243 5 29871 2 2" }),
    ]);
    expect(asks).toEqual([
      { kind: "release", id: release.id },
      { kind: "barcode", barcode: "724352986828" },
      { kind: "catalog", catalog: "7243 5 29871 2 2" },
      { kind: "isrc", isrc: "GBAYE1200348" },
      { kind: "isrc", isrc: "GBAYE9600015" },
      { kind: "group" },
      { kind: "named" },
    ]);
  });

  it("asks no release when the tags name two, and only the group and the name with no tags", () => {
    const asks = asksFor([
      tags({ releaseId: release.id }),
      tags({ releaseId: "00000000-0000-4000-8000-000000000000" }),
    ]);
    expect(asks).toEqual([{ kind: "group" }, { kind: "named" }]);
    expect(asksFor([null, null])).toEqual([{ kind: "group" }, { kind: "named" }]);
  });
});

describe("a copy that is part of a release", () => {
  // MusicBrainz's answer for Grace's legacy edition (asked 2026-11-30): two CDs of 10 and 12
  // tracks and a DVD of seven videos
  const legacy = JSON.parse(
    readFileSync(
      join(__dirname, "__fixtures__", "musicbrainz-release-jeff-buckley-grace-legacy.json"),
      "utf8",
    ),
  ) as MbReleaseAnswer;
  const disc = (n: number): CopyTrack[] =>
    (legacy.media ?? [])
      .filter((m) => m.position === n)
      .flatMap((m) => m.tracks ?? [])
      .map((t) => ({ title: t.title ?? "", secs: Math.round((t.length ?? 0) / 1000) }));

  it("is compared with the release's music, its videos left out", () => {
    expect(releaseTracks(legacy)).toHaveLength(22);
    expect(trackListAgrees([...disc(1), ...disc(2)], legacy)).toBe(true);
  });

  it("is one disc of the set, kept as its own album: that medium, and its tracks read there", () => {
    expect(trackListAgrees(disc(2), legacy)).toBe(false);
    expect(mediumAgrees(disc(2), legacy)).toBe(2);
    expect(releaseTrackAt(disc(2), 0, legacy, 2)?.title).toBe("Forget Her");
    // the whole release's music is not one medium of it
    expect(mediumAgrees([...disc(1), ...disc(2)], legacy)).toBeNull();
  });
});

describe("which of a barcode's pressings to ask first", () => {
  // MusicBrainz's search for the Best Of's barcode (asked 2026-11-30): seven 18-track pressings,
  // the European 7243 5 29871 2 2 among those numbered 7243 5 29868 2 8
  const listing = (
    JSON.parse(
      readFileSync(
        join(__dirname, "__fixtures__", "musicbrainz-search-barcode-724352986828.json"),
        "utf8",
      ),
    ) as { releases: MbReleaseListed[] }
  ).releases;

  it("is the one with the catalog number the copy's tags name", () => {
    const first = (catalog: string | null): string | undefined =>
      candidatesOf(listing, 18, "Blur: The Best Of", 3, 1, catalog)[0];
    expect(first("7243 5 29871 2 2")).toBe("74286052-ba85-4b70-950c-d9ab013ad329");
    const other = listing.find((r) => r.id === first("7243 5 29868 2 8"));
    expect(other?.["label-info"]?.some((l) => l["catalog-number"] === "7243 5 29868 2 8")).toBe(
      true,
    );
  });
});

describe("which listed releases to ask in full", () => {
  it("takes the second from another kind of pressing, whose times are read otherwise", () => {
    const listed = (id: string, date: string, format: string, status = "Official") => ({
      id,
      title: "Blur",
      status,
      date,
      media: [{ "track-count": 9, format }],
    });
    const lps = [listed("lp-1", "1971", '12" Vinyl'), listed("lp-2", "1975", '12" Vinyl')];
    const all = [...lps, listed("cd-1", "1986", "CD"), listed("cd-2", "1990", "CD")];
    expect(candidatesOf(all, 9, "Blur", 2)).toEqual(["lp-1", "cd-1"]);
    expect(candidatesOf(all, 9, "Blur", 4)).toEqual(["lp-1", "cd-1", "lp-2", "cd-2"]);
    // one no better placed only: a bootleg CD never comes before an official LP
    expect(candidatesOf([...lps, listed("boot", "1980", "CD", "Bootleg")], 9, "Blur", 2)).toEqual([
      "lp-1",
      "lp-2",
    ]);
    expect(candidatesOf(lps, 9, "Blur", 2)).toEqual(["lp-1", "lp-2"]);
  });

  it("by name: those of the copy's count, then the sets with a disc of it, never another", () => {
    const of = (id: string, ...counts: number[]) => ({
      id,
      title: "Grace",
      media: counts.map((n) => ({ "track-count": n })),
    });
    const rows = [of("set", 10, 12), of("longer", 13), of("whole", 12), of("set-two", 12, 12, 13)];
    expect(namedCandidates(rows, 12, "Grace", 3)).toEqual(["whole", "set", "set-two"]);
    expect(namedCandidates(rows, 12, "Grace", 2)).toEqual(["whole", "set"]);
    // an album's own pressings of the count never keep the set out
    const pressings = ["a", "b", "c", "d"].map((id) => of(id, 12));
    expect(namedCandidates([...pressings, of("set", 10, 12)], 12, "Grace", 3)).toEqual([
      "a",
      "b",
      "set",
    ]);
  });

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
