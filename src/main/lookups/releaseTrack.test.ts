import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, copiesOfTrack, type MediaIndexPools, type MediaNode } from "@shared/model";
import type { Fetched } from "./mb";
import type { MbReleaseAnswer } from "./releaseMatch";

// A library track read from its album copy's matched release: the index and MusicBrainz stood in
// for, the requests counted, and what is kept read back from a fresh store each test.
const release = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-blur-the-best-of.json"),
    "utf8",
  ),
) as MbReleaseAnswer;
/** An id MusicBrainz had for the release before it was joined into it: answered with the release. */
const JOINED = "0a0b0c0d-0000-4000-8000-000000000001";
const RG = release["release-group"]?.id ?? "";
const SONG_2 = "b39b7227-c271-4ab8-912b-cb1fe2fc0e5e";

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.item.audioItem.musicTrack",
  isContainer: false,
  artUrl: null,
  artist: "Blur",
  album: "Blur: The Best Of",
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:server",
  ...over,
});
const tracksOf = (secs: (i: number, ms: number) => number = (_i, ms) => Math.round(ms / 1000)) =>
  (release.media ?? []).flatMap((m) =>
    (m.tracks ?? []).map((t, i) =>
      node({
        id: `t${i}`,
        title: t.title ?? "",
        durationSecs: secs(i, t.length ?? 0),
        trackNumber: i + 1,
      }),
    ),
  );
const albumOf = (tracks: MediaNode[], over: Partial<MediaNode> = {}): MediaNode => {
  const a = node({
    id: "al",
    title: "Blur: The Best Of",
    upnpClass: "object.container.album.musicAlbum",
    isContainer: true,
    ...over,
  });
  return { ...a, copy: albumCopyOf(a, tracks) };
};
const poolOf = (
  albums: MediaNode[],
  tracks: MediaNode[],
  udn = "uuid:server",
): MediaIndexPools => ({
  udn,
  serverName: "Server",
  albums,
  artists: [],
  tracks,
});

const tracks = tracksOf();
const album = albumOf(tracks);
let pools: MediaIndexPools[] = [poolOf([album], tracks)];
vi.mock("../media/mediaIndex", () => ({ pools: () => pools }));

let asked: string[] = [];
/** MusicBrainz as this test answers it: the release by id, the group search and its listing,
 *  and an error for anything else (the recording search). */
const answer = (url: string): Promise<Fetched> => {
  asked.push(url);
  const ok = (body: unknown): Promise<Fetched> => Promise.resolve({ kind: "ok", body });
  if (url.includes(`/release/${release.id}?`) || url.includes(`/release/${JOINED}?`))
    return ok(release);
  if (url.includes("/release-group?"))
    return ok({ "release-groups": [{ id: RG, title: "Blur: The Best Of", score: 100 }] });
  if (url.includes(`/release?release-group=${RG}`))
    return ok({
      releases: [
        {
          id: release.id,
          title: release.title,
          status: "Official",
          media: [{ "track-count": 18 }],
        },
      ],
    });
  return Promise.resolve({ kind: "error" });
};
vi.mock("./mb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mb")>()),
  mbFetch: (url: string) => answer(url),
  // the song's Wikipedia summary, read from the links the release's answer holds
  wikipediaFromRels: (rels: Array<{ url?: { resource?: string } }>) =>
    Promise.resolve({
      summary: rels.some((r) => r.url?.resource?.includes("wikidata")) ? "A song by Blur." : null,
      wikipediaUrl: null,
      image: null,
      definitive: true,
      wikidata: null,
      entity: null,
    }),
}));

type Track = typeof import("./releaseTrack");
type Info = typeof import("./trackInfo");
type Matches = typeof import("../data/albumMatches");
type Answers = typeof import("./releaseAnswers");
let rt: Track;
let info: Info;
let matches: Matches;
let answers: Answers;

beforeEach(async () => {
  const data = app.getPath("userData");
  rmSync(join(data, "album-matches.json"), { force: true });
  rmSync(join(data, "cache", "releases"), { recursive: true, force: true });
  for (const f of ["releases.json", "track.json", "album.json"])
    rmSync(join(data, "cache", f), { force: true });
  asked = [];
  pools = [poolOf([album], tracks)];
  vi.resetModules();
  rt = await import("./releaseTrack");
  info = await import("./trackInfo");
  matches = await import("../data/albumMatches");
  answers = await import("./releaseAnswers");
});

const song2 = { artist: "Blur", title: "Song 2", album: "Blur: The Best Of", duration: 122 };
/** The copy matched to the fixture's release, its answer kept. */
const matched = (copy = album.copy!) => {
  answers.keepRelease(release);
  matches.setMatch(copy, { release: release.id, how: "tags", at: 1 });
};

describe("finding a track on its album's copy", () => {
  it("finds it by its names and its length, at its place in the running order", () => {
    const found = copiesOfTrack(song2, pools);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ album: { id: "al" }, at: 1 });
  });

  it("finds nothing for another length, another album, or a stream with no album", () => {
    expect(copiesOfTrack({ ...song2, duration: 200 }, pools)).toEqual([]);
    expect(copiesOfTrack({ ...song2, album: "Parklife" }, pools)).toEqual([]);
    expect(copiesOfTrack({ ...song2, album: null }, pools)).toEqual([]);
  });
});

describe("a track read from its copy's release", () => {
  const deps = () => ({
    pools: () => pools,
    match: (a: MediaNode) => Promise.resolve(matches.matchOf(a.copy!) ?? null),
    ask: answer,
  });

  it("reads a matched copy's track from the kept release, asking nothing", async () => {
    matched();
    const got = await rt.matchedTrackOf(song2, false, null, deps());
    expect(got?.track.recording?.id).toBe(SONG_2);
    expect(asked).toEqual([]);
  });

  it("asks for the release again on a refresh, and keeps the new answer", async () => {
    matched();
    expect(await rt.matchedTrackOf(song2, true, null, deps())).not.toBeNull();
    expect(asked).toEqual([expect.stringContaining(`/release/${release.id}?`)]);
  });

  it("asks once for a release joined into another on MusicBrainz, its copy the other's from then on", async () => {
    matches.setMatch(album.copy!, { release: JOINED, how: "chosen", at: 1, chosen: true });
    const got = await rt.matchedTrackOf(song2, false, null, deps());
    expect(got?.track.recording?.id).toBe(SONG_2);
    expect(matches.matchOf(album.copy!)).toMatchObject({ release: release.id, chosen: true });
    expect(answers.matchedGroupOf(album.copy!)).toBe(RG);
    await rt.matchedTrackOf(song2, false, null, deps());
    expect(asked).toHaveLength(1);
  });

  it("reads the copy the play says is playing, of two that hold the track", async () => {
    const hiresTracks = tracks.map((t) => ({
      ...t,
      id: `h${t.id}`,
      serverUdn: "uuid:other",
      format: { codec: "FLAC", rate: 96000, bits: 24 },
    }));
    const hires = albumOf(hiresTracks, { id: "hi", serverUdn: "uuid:other" });
    const cdTracks = tracks.map((t) => ({
      ...t,
      format: { codec: "FLAC", rate: 44100, bits: 16 },
    }));
    const cd = albumOf(cdTracks);
    pools = [poolOf([cd], cdTracks), poolOf([hires], hiresTracks, "uuid:other")];
    matched(hires.copy);
    // the hi-res copy playing: its match read
    const hi = await rt.matchedTrackOf(
      { ...song2, facts: { rate: 96000, bits: 24 } },
      false,
      null,
      deps(),
    );
    expect(hi?.track.recording?.id).toBe(SONG_2);
    // the CD rip playing: its own copy, never the other's match (it has none yet)
    const fromCd = await rt.matchedTrackOf(
      { ...song2, facts: { rate: 44100, bits: 16 } },
      false,
      null,
      deps(),
    );
    expect(fromCd).toBeNull();
  });

  it("reads nothing for a copy no release agreed with, or a place the release disagrees with", async () => {
    matches.setMatch(album.copy!, { release: null, how: "none", at: 1 });
    expect(await rt.matchedTrackOf(song2, false, null, deps())).toBeNull();
    // a choice the copy's lengths don't bear out: its second track four minutes longer
    const long = tracksOf((i, ms) => (i === 1 ? 362 : Math.round(ms / 1000)));
    const longAlbum = albumOf(long);
    pools = [poolOf([longAlbum], long)];
    answers.keepRelease(release);
    matches.setMatch(longAlbum.copy!, {
      release: release.id,
      how: "chosen",
      at: 1,
      chosen: true,
    });
    expect(await rt.matchedTrackOf({ ...song2, duration: 362 }, false, null, deps())).toBeNull();
    expect(asked).toEqual([]);
  });
});

describe("the Track tab's answer for a library track", () => {
  it("reads a matched copy's track whole from its release: credits, writers, dates, no request", async () => {
    matched();
    const got = await info.fetchTrackInfo(song2, false, null);
    expect(asked).toEqual([]);
    expect(got).toMatchObject({
      title: "Song 2",
      musicbrainzUrl: `https://musicbrainz.org/recording/${SONG_2}`,
      firstReleased: "1997-01-29",
      albumYear: 2000,
      summary: "A song by Blur.",
    });
    expect(got?.performers).toContainEqual(
      expect.objectContaining({ role: "Lead vocals", name: "Damon Albarn" }),
    );
    expect(got?.production).toContainEqual(
      expect.objectContaining({ role: "Producer", name: "Stephen Street" }),
    );
    expect(got?.writing).toContainEqual(
      expect.objectContaining({ role: "Composer", name: "Graham Coxon" }),
    );
    expect(got?.writing).toContainEqual(
      expect.objectContaining({ role: "Lyricist", name: "Damon Albarn" }),
    );
    // each credit carries its person's MusicBrainz id, so a name leads to them, not a namesake
    expect(got?.performers.find((c) => c.name === "Damon Albarn")?.id).toBe(
      "7d7a5fdd-0d04-4c36-8bee-906feeae239c",
    );
  });

  it("matches a copy on its first track's look, and asks nothing for its next track", async () => {
    const first = await info.fetchTrackInfo(song2, false, null);
    expect(first?.musicbrainzUrl).toContain(SONG_2);
    // the group's search, its listing, the release in full: no recording search
    expect(asked).toHaveLength(3);
    expect(asked.some((u) => u.includes("/recording?"))).toBe(false);
    asked = [];
    const next = await info.fetchTrackInfo(
      { artist: "Blur", title: "Beetlebum", album: "Blur: The Best Of", duration: 306 },
      false,
      null,
    );
    expect(next?.firstReleased).toBe("1997-01-16");
    expect(asked).toEqual([]);
  });

  it("looks up a track no library holds by its names, as before", async () => {
    pools = [];
    // this stand-in answers the search with an error: unanswered, never nothing on record
    expect(await info.fetchTrackInfo(song2, false, null)).toBeUndefined();
    expect(asked).toEqual([expect.stringContaining("/ws/2/recording?query=")]);
  });
});
