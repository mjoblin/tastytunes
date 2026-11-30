import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaNode } from "@shared/model";
import type { Fetched } from "./mb";
import type { FileTags } from "./fileTags";
import type { MbReleaseAnswer } from "./releaseMatch";

// A copy matched to its release by each signal in turn, with MusicBrainz and the files stood in
// for: the requests made are counted, and what is kept is read back from a fresh store each test.
const release = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-blur-the-best-of.json"),
    "utf8",
  ),
) as MbReleaseAnswer;
const RG = release["release-group"]?.id ?? "";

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
const tracks: MediaNode[] = (release.media ?? []).flatMap((m) =>
  (m.tracks ?? []).map((t, i) =>
    node({
      id: `t${i}`,
      title: t.title ?? "",
      durationSecs: Math.round((t.length ?? 0) / 1000),
      trackNumber: i + 1,
    }),
  ),
);
const album = node({
  id: "al",
  title: "Blur: The Best Of",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
});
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
const ok = (body: unknown): Fetched => ({ kind: "ok", body });

let asked: string[] = [];
/** MusicBrainz as this test answers it: the release by id, the ISRC's and the group's listings,
 *  the group search; `down` answers every request with an error. */
function mb(down = false) {
  return (url: string): Promise<Fetched> => {
    asked.push(url);
    if (down) return Promise.resolve({ kind: "error" });
    if (url.includes(`/release/${release.id}?`)) return Promise.resolve(ok(release));
    // an ISRC's answer names its recordings and no releases (MusicBrainz's shape, asked live
    // 2026-11-30); the releases that hold the recording are a browse by it
    if (url.includes("/isrc/"))
      return Promise.resolve(
        ok({
          isrc: "GBAYE1200348",
          recordings: [{ id: "rec-song-2", title: "Song 2", length: 121000 }],
        }),
      );
    if (url.includes("/release?recording=rec-song-2"))
      return Promise.resolve(
        ok({
          "release-count": 2,
          releases: [
            { id: "single", title: "Song 2", media: [{ "track-count": 2 }] },
            {
              id: release.id,
              title: release.title,
              status: "Official",
              media: [{ "track-count": 18 }],
            },
          ],
        }),
      );
    if (url.includes("/release-group?"))
      return Promise.resolve(
        ok({ "release-groups": [{ id: RG, title: "Blur: The Best Of", score: 100 }] }),
      );
    if (url.includes(`/release?release-group=${RG}`))
      return Promise.resolve(
        ok({
          releases: [
            {
              id: release.id,
              title: release.title,
              status: "Official",
              media: [{ "track-count": 18 }],
            },
          ],
        }),
      );
    return Promise.resolve({ kind: "missing" });
  };
}

type Mod = typeof import("./albumMatch");
type Store = typeof import("../data/albumMatches");
let matchAlbum: Mod["matchAlbum"];
let store: Store;

beforeEach(async () => {
  const data = app.getPath("userData");
  rmSync(join(data, "album-matches.json"), { force: true });
  rmSync(join(data, "cache", "releases"), { recursive: true, force: true });
  rmSync(join(data, "cache", "releases.json"), { force: true });
  asked = [];
  vi.resetModules();
  ({ matchAlbum } = await import("./albumMatch"));
  store = await import("../data/albumMatches");
});

const deps = (fileTags: FileTags | null, down = false) => ({
  ask: mb(down),
  readTags: () => Promise.resolve(fileTags),
});

describe("matching a copy to its release", () => {
  it("takes the release its tags name, in one request, and asks nothing the next time", async () => {
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: true },
      deps(tags({ releaseId: release.id })),
    );
    expect(m).toMatchObject({ release: release.id, how: "tags" });
    expect(asked).toHaveLength(1);
    asked = [];
    const again = await matchAlbum(album, tracks, { urgent: true }, deps(null));
    expect(again).toMatchObject({ release: release.id, how: "tags" });
    expect(asked).toHaveLength(0);
  });

  it("finds it by an ISRC's releases, the copy's count and title first", async () => {
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      deps(tags({ isrcs: ["GBAYE1200348"] })),
    );
    expect(m).toMatchObject({ release: release.id, how: "isrc" });
    // the ISRC's recording, the releases holding it, then the one release in full; the 2-track
    // single never asked
    expect(asked).toHaveLength(3);
    expect(asked[1]).toContain("/release?recording=rec-song-2&inc=media");
    expect(asked.some((u) => u.includes("/release/single"))).toBe(false);
  });

  it("stops a share when it is spent, the group still asked, and keeps nothing", async () => {
    // every tag names releases of the copy's count that are never it
    const many = (url: string): Promise<Fetched> => {
      asked.push(url);
      if (url.includes("/isrc/"))
        return Promise.resolve(ok({ recordings: [{ id: `rec-${asked.length}` }] }));
      if (url.includes("/release?recording="))
        return Promise.resolve(
          ok({
            "release-count": 3,
            releases: [1, 2, 3].map((n) => ({
              id: `other-${asked.length}-${n}`,
              title: "Other",
              media: [{ "track-count": 18 }],
            })),
          }),
        );
      if (url.includes("/release/other-"))
        return Promise.resolve(
          ok({ ...release, id: url.split("/release/")[1].split("?")[0], media: [] }),
        );
      return Promise.resolve({ kind: "missing" });
    };
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      {
        ask: many,
        readTags: () => Promise.resolve(tags({ isrcs: ["A", "B"], barcode: "123" })),
      },
    );
    expect(m).toMatchObject({ release: null, how: "none", unfinished: true });
    // the tags' share (six) spent; the group's search still made
    expect(asked.length).toBeLessThanOrEqual(10);
    expect(asked.some((u) => u.includes("/release-group?"))).toBe(true);
    // of each tag listing, one release titled otherwise is asked at most
    expect(asked.filter((u) => u.includes("/release/other-")).length).toBeLessThanOrEqual(2);
    expect(store.allMatches()).toEqual({});
    asked = [];
    await matchAlbum(
      album,
      tracks,
      { urgent: false },
      { ask: many, readTags: () => Promise.resolve(null) },
    );
    expect(asked).toHaveLength(0);
  });

  it("finds a release on a later page of an ISRC's releases", async () => {
    const paged = (url: string): Promise<Fetched> => {
      asked.push(url);
      if (url.includes(`/release/${release.id}?`)) return Promise.resolve(ok(release));
      if (url.includes("/isrc/")) return Promise.resolve(ok({ recordings: [{ id: "rec-x" }] }));
      if (url.includes("/release?recording=rec-x") && url.includes("offset=0"))
        return Promise.resolve(
          ok({
            "release-count": 150,
            releases: Array.from({ length: 100 }, (_, n) => ({
              id: `early-${n}`,
              title: "Song 2",
              media: [{ "track-count": 2 }],
            })),
          }),
        );
      if (url.includes("/release?recording=rec-x") && url.includes("offset=100"))
        return Promise.resolve(
          ok({
            "release-count": 150,
            releases: [
              {
                id: release.id,
                title: release.title,
                status: "Official",
                media: [{ "track-count": 18 }],
              },
            ],
          }),
        );
      return Promise.resolve({ kind: "missing" });
    };
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      { ask: paged, readTags: () => Promise.resolve(tags({ isrcs: ["GBAYE1200348"] })) },
    );
    expect(m).toMatchObject({ release: release.id, how: "isrc", v: 2 });
    expect(asked.some((u) => u.includes("offset=100"))).toBe(true);
  });

  it("asks the album's group even after a noisy ISRC, and matches by its track list", async () => {
    const noisy = (url: string): Promise<Fetched> => {
      if (url.includes("/isrc/")) {
        asked.push(url);
        return Promise.resolve(ok({ recordings: [{ id: "rec-n" }] }));
      }
      if (url.includes("/release?recording=rec-n")) {
        asked.push(url);
        return Promise.resolve(
          ok({
            "release-count": 3,
            releases: [1, 2, 3].map((n) => ({
              id: `noise-${n}`,
              title: release.title,
              media: [{ "track-count": 18 }],
            })),
          }),
        );
      }
      if (url.includes("/release/noise-")) {
        asked.push(url);
        return Promise.resolve(
          ok({ ...release, id: url.split("/release/")[1].split("?")[0], media: [] }),
        );
      }
      return mb()(url);
    };
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      { ask: noisy, readTags: () => Promise.resolve(tags({ isrcs: ["A", "B"] })) },
    );
    expect(m).toMatchObject({ release: release.id, how: "tracklist" });
  });

  it("asks again about a none an earlier matcher made or that has stood 30 days, never a chosen one", () => {
    const key = "the artist|the album|18|flac|44100|16";
    store.setMatch(key, { release: null, how: "none", at: Date.now() });
    expect(store.matchOf(key)).toBeUndefined();
    store.setMatch(key, { release: null, how: "none", at: Date.now() - 31 * 864e5, v: 2 });
    expect(store.matchOf(key)).toBeUndefined();
    store.setMatch(key, { release: null, how: "none", at: Date.now(), v: 2 });
    expect(store.matchOf(key)).toMatchObject({ how: "none" });
    store.setMatch(key, { release: null, how: "none", at: 1, chosen: true });
    expect(store.matchOf(key)).toMatchObject({ chosen: true });
  });

  it("finds it by its release group's track lists with no tags at all", async () => {
    const m = await matchAlbum(album, tracks, { urgent: false }, deps(null));
    expect(m).toMatchObject({ release: release.id, how: "tracklist" });
  });

  it("keeps a copy no release agrees with as none, and never guesses", async () => {
    const short = tracks.slice(1);
    const m = await matchAlbum(
      album,
      short,
      { urgent: false },
      deps(tags({ releaseId: release.id })),
    );
    expect(m).toMatchObject({ release: null, how: "none" });
    expect(Object.values(store.allMatches())).toEqual([expect.objectContaining({ how: "none" })]);
  });

  it("keeps nothing when MusicBrainz doesn't answer, so the copy is asked again", async () => {
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      deps(tags({ releaseId: release.id }), true),
    );
    expect(m).toBeNull();
    expect(store.allMatches()).toEqual({});
  });

  it("lets a person's choice stand: asked nothing, and not replaced by a match that isn't one", async () => {
    const m0 = await matchAlbum(
      album,
      tracks,
      { urgent: true },
      deps(tags({ releaseId: release.id })),
    );
    const key = Object.keys(store.allMatches())[0];
    const chosen = {
      release: "11111111-1111-4111-8111-111111111111",
      how: "chosen" as const,
      at: 1,
      chosen: true as const,
    };
    expect(store.setMatch(key, chosen)).toBe(true);
    expect(store.setMatch(key, { ...m0!, at: 2 })).toBe(false);
    asked = [];
    expect(
      await matchAlbum(album, tracks, { urgent: true }, deps(tags({ releaseId: release.id }))),
    ).toEqual(chosen);
    expect(asked).toHaveLength(0);
  });

  it("tells who listens of each match kept, and of no none", async () => {
    const heard: string[] = [];
    const { onMatchKept } = await import("./albumMatch");
    onMatchKept((a, t) => heard.push(`${a.title}:${t.length}`));
    await matchAlbum(
      album,
      tracks.slice(1),
      { urgent: false },
      deps(tags({ releaseId: release.id })),
    );
    expect(heard).toEqual([]);
    await matchAlbum(album, tracks, { urgent: true }, deps(tags({ releaseId: release.id })));
    expect(heard).toEqual([`${album.title}:${tracks.length}`]);
  });

  it("keeps two copies of one album as two entries", async () => {
    await matchAlbum(album, tracks, { urgent: true }, deps(tags({ releaseId: release.id })));
    const hires = tracks.map((t) => ({ ...t, format: { codec: "FLAC", rate: 96000, bits: 24 } }));
    await matchAlbum(album, hires, { urgent: true }, deps(tags({ releaseId: release.id })));
    expect(Object.keys(store.allMatches())).toHaveLength(2);
  });
});
