import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, type MediaNode } from "@shared/model";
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
let rankGroups: Mod["rankGroups"];
let namedQuery: Mod["namedQuery"];
let store: Store;

beforeEach(async () => {
  const data = app.getPath("userData");
  rmSync(join(data, "album-matches.json"), { force: true });
  rmSync(join(data, "cache", "releases"), { recursive: true, force: true });
  rmSync(join(data, "cache", "releases.json"), { force: true });
  asked = [];
  vi.resetModules();
  ({ matchAlbum, rankGroups, namedQuery } = await import("./albumMatch"));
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

  // MusicBrainz's own answers (asked 2026-11-30): Song 2's ISRC names its one recording, whose
  // releases' first page lists a dozen 18-track pressings of the Best Of; its barcode is on seven
  // of them (Europe, Australia, Canada, Taiwan), told apart by their catalog numbers
  const real = (name: string): unknown =>
    JSON.parse(readFileSync(join(__dirname, "__fixtures__", name), "utf8")) as unknown;
  const realMb = (url: string): Promise<Fetched> => {
    asked.push(url);
    if (url.includes(`/release/${release.id}?`)) return Promise.resolve(ok(release));
    if (url.includes("/isrc/GBAYE1200348"))
      return Promise.resolve(ok(real("musicbrainz-isrc-GBAYE1200348.json")));
    if (url.includes("/release?recording=b39b7227-c271-4ab8-912b-cb1fe2fc0e5e"))
      return Promise.resolve(ok(real("musicbrainz-releases-of-recording-song-2-page-1.json")));
    if (url.includes("query=barcode"))
      return Promise.resolve(ok(real("musicbrainz-search-barcode-724352986828.json")));
    return Promise.resolve({ kind: "missing" });
  };

  it("asks the barcode before an ISRC, so a copy's own barcode names its pressing", async () => {
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      {
        ask: realMb,
        readTags: () =>
          Promise.resolve(
            tags({
              isrcs: ["GBAYE1200348"],
              barcode: "724352986828",
              catalogNumber: "7243 5 29871 2 2",
            }),
          ),
      },
    );
    expect(m).toMatchObject({ release: release.id, how: "barcode" });
    expect(asked[0]).toContain("query=barcode");
    expect(asked.some((u) => u.includes("/isrc/"))).toBe(false);
  });

  it("finds it by the real ISRC's listing when the tags name nothing stronger", async () => {
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      { ask: realMb, readTags: () => Promise.resolve(tags({ isrcs: ["GBAYE1200348"] })) },
    );
    expect(m).toMatchObject({ release: release.id, how: "isrc" });
  });

  it("stops a share when it is spent, the group still asked, and keeps a dated none", async () => {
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
    expect(m).toMatchObject({ release: null, how: "none" });
    expect(m?.unfinished).toBeUndefined();
    // the tags' share (six) spent; the group's search still made
    expect(asked.length).toBeLessThanOrEqual(10);
    expect(asked.some((u) => u.includes("/release-group?"))).toBe(true);
    // of each tag listing, one release titled otherwise is asked at most
    expect(asked.filter((u) => u.includes("/release/other-")).length).toBeLessThanOrEqual(2);
    // the group was compared in full, so the none is kept, dated, to stand its 30 days: the same
    // tags would spend the same asks at every launch
    expect(store.allMatches()).toEqual([
      expect.objectContaining({ release: null, how: "none", v: store.MATCHER_VERSION }),
    ]);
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
    expect(m).toMatchObject({ release: release.id, how: "isrc", v: store.MATCHER_VERSION });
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
    const key = { key: "the artist|the album|18|flac|44100|16", secs: 3600, tracks: 18 };
    store.setMatch(key, { release: null, how: "none", at: Date.now() });
    expect(store.matchOf(key)).toBeUndefined();
    store.setMatch(key, {
      release: null,
      how: "none",
      at: Date.now() - 31 * 864e5,
      v: store.MATCHER_VERSION,
    });
    expect(store.matchOf(key)).toBeUndefined();
    store.setMatch(key, { release: null, how: "none", at: Date.now(), v: store.MATCHER_VERSION });
    expect(store.matchOf(key)).toMatchObject({ how: "none" });
    store.setMatch(key, { release: null, how: "none", at: 1, chosen: true });
    expect(store.matchOf(key)).toMatchObject({ chosen: true });
  });

  it("leaves an aged none to the quiet pass: a look shows it, asking nothing; the pass asks again", async () => {
    const copy = albumCopyOf(album, tracks);
    store.setMatch(copy, {
      release: null,
      how: "none",
      at: Date.now() - 31 * 864e5,
      v: store.MATCHER_VERSION,
    });
    asked = [];
    expect(await matchAlbum(album, tracks, { urgent: true }, deps(null))).toMatchObject({
      how: "none",
    });
    expect(asked).toHaveLength(0);
    const again = await matchAlbum(album, tracks, { urgent: false }, deps(null));
    expect(again).toMatchObject({ release: release.id, how: "tracklist" });
  });

  it("finds it by its release group's track lists with no tags at all", async () => {
    const m = await matchAlbum(album, tracks, { urgent: false }, deps(null));
    expect(m).toMatchObject({ release: release.id, how: "tracklist" });
  });

  // a title track's single is often MusicBrainz's first hit for its album's name, both at 100
  const single = {
    id: "rg-single",
    title: "Blur: The Best Of",
    score: 100,
    "primary-type": "Single",
    "first-release-date": "1999",
  };
  const byName = (groups: unknown[], listings: Record<string, unknown[]>) => {
    return (url: string): Promise<Fetched> => {
      asked.push(url);
      if (url.includes(`/release/${release.id}?`)) return Promise.resolve(ok(release));
      if (url.includes("/release-group?")) return Promise.resolve(ok({ "release-groups": groups }));
      const of = /release\?release-group=([^&]+)/.exec(url)?.[1];
      return Promise.resolve(of ? ok({ releases: listings[of] ?? [] }) : { kind: "missing" });
    };
  };
  const pressing = {
    id: release.id,
    title: release.title,
    status: "Official",
    media: [{ "track-count": 18 }],
  };

  it("takes the album before the single of its name, whichever MusicBrainz lists first", async () => {
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      {
        ask: byName(
          [single, { ...single, id: RG, "primary-type": "Album", "first-release-date": "2000" }],
          { [RG]: [pressing], "rg-single": [{ id: "cd-single", media: [{ "track-count": 2 }] }] },
        ),
        readTags: () => Promise.resolve(null),
      },
    );
    expect(m).toMatchObject({ release: release.id, how: "tracklist" });
    // the search, the album's releases, the one release in full: the single's never listed
    expect(asked).toHaveLength(3);
    expect(asked.some((u) => u.includes("release-group=rg-single"))).toBe(false);
  });

  it("goes on to the next album of the name when none of the first one's releases fit", async () => {
    const plain = { ...single, "primary-type": "Album" };
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      {
        ask: byName(
          [
            { ...plain, id: "rg-first", "first-release-date": "1991" },
            { ...plain, id: RG, "first-release-date": "2000" },
          ],
          { [RG]: [pressing], "rg-first": [{ id: "other", media: [{ "track-count": 11 }] }] },
        ),
        readTags: () => Promise.resolve(null),
      },
    );
    expect(m).toMatchObject({ release: release.id, how: "tracklist" });
  });

  it("stops at three groups of one name and never past its share, the none kept", async () => {
    const groups = [1, 2, 3, 4, 5].map((n) => ({
      ...single,
      id: `rg-${n}`,
      "primary-type": "Album",
      "first-release-date": `199${n}`,
    }));
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      { ask: byName(groups, {}), readTags: () => Promise.resolve(null) },
    );
    expect(m).toMatchObject({ release: null, how: "none" });
    expect(m?.unfinished).toBeUndefined();
    // the search, three listings, and last the search by the copy's own name
    expect(asked).toHaveLength(5);
  });

  // MusicBrainz files an album under one name and its release under another ("One All" under "One
  // Nil"), so a search of its album titles names nothing; the releases carry the copy's name
  const named = (rows: unknown[], full: MbReleaseAnswer) => {
    return (url: string): Promise<Fetched> => {
      asked.push(url);
      if (url.includes(`/release/${full.id}?`)) return Promise.resolve(ok(full));
      if (url.includes("/release?query=")) return Promise.resolve(ok({ releases: rows }));
      return Promise.resolve(ok({ "release-groups": [] }));
    };
  };

  it("finds a release by its own name when no album title is the copy's", async () => {
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      {
        ask: named([{ id: "other", media: [{ "track-count": 11 }] }, pressing], release),
        readTags: () => Promise.resolve(null),
      },
    );
    expect(m).toMatchObject({ release: release.id, how: "tracklist" });
    // the album search, the release search, the one release in full: another count never asked
    expect(asked).toHaveLength(3);
  });

  it("finds a set's disc kept as its own album by the set's name", async () => {
    const legacy = JSON.parse(
      readFileSync(
        join(__dirname, "__fixtures__", "musicbrainz-release-jeff-buckley-grace-legacy.json"),
        "utf8",
      ),
    ) as MbReleaseAnswer;
    const disc = (legacy.media ?? []).find((x) => x.position === 2)?.tracks ?? [];
    const own = disc.map((t, i) =>
      node({
        id: `d${i}`,
        title: t.title ?? "",
        durationSecs: Math.round((t.length ?? 0) / 1000),
        trackNumber: i + 1,
      }),
    );
    const m = await matchAlbum(
      { ...album, title: "Grace, Disc Two", artist: "Jeff Buckley" },
      own,
      { urgent: false },
      {
        ask: named(
          [
            {
              id: legacy.id,
              title: legacy.title,
              media: (legacy.media ?? []).map((x) => ({ "track-count": x.tracks?.length ?? 0 })),
            },
          ],
          legacy,
        ),
        readTags: () => Promise.resolve(null),
      },
    );
    expect(m).toMatchObject({ release: legacy.id, how: "tracklist", medium: 2 });
  });

  it("never takes a release of the copy's name whose tracks aren't the copy's", async () => {
    const other = {
      ...release,
      media: release.media?.map((x) => ({
        ...x,
        tracks: x.tracks?.map((t) => ({ ...t, length: (t.length ?? 0) + 60_000 })),
      })),
    };
    const m = await matchAlbum(
      album,
      tracks,
      { urgent: false },
      { ask: named([pressing], other), readTags: () => Promise.resolve(null) },
    );
    expect(m).toMatchObject({ release: null, how: "none" });
  });

  it("asks for a release by the title whole and without its subtitle, by the first artist too", () => {
    const of = (title: string, artist: string | null, n: number) =>
      namedQuery({ title, artist }, n);
    expect(of("One All", "Neil Finn", 12)).toBe(
      '(release:"One All") AND (artist:"Neil Finn") AND (tracks:12 OR tracksmedium:12)',
    );
    expect(of("Spellbound: The Very Best of", "Split Enz", 39)).toContain(
      '(release:"Spellbound: The Very Best of" OR release:"Spellbound")',
    );
    expect(of("Scaring the Hoes", "JPEGMAFIA x Danny Brown", 14)).toContain(
      '(artist:"JPEGMAFIA x Danny Brown" OR artist:"JPEGMAFIA")',
    );
    expect(of("Untitled", null, 9)).toBeNull();
  });

  it("ranks the groups of an album's name, however their titles are spelled", () => {
    const g = (
      id: string,
      title: string,
      type: string,
      date: string,
      secondary: string[] = [],
    ) => ({
      id,
      title,
      "primary-type": type,
      "first-release-date": date,
      "secondary-types": secondary,
    });
    const of = (title: string, year: string | null = null) => ({ title, artist: "Blur", year });
    // MusicBrainz's curly quotes and brackets, a file's straight ones or none
    expect(
      rankGroups(of("Heroes"), [
        g("s", "\u201CHeroes\u201D", "Single", "1977-09-23"),
        g("a", "\u201CHeroes\u201D", "Album", "1977-10-14"),
        g("x", "Heroes in Concert", "Album", "2021", ["Live"]),
      ]),
    ).toEqual(["a", "s"]);
    expect(rankGroups(of("Blur IV"), [g("a", "[Blur IV]", "Album", "1971")])).toEqual(["a"]);
    expect(
      rankGroups(of("What's Going On"), [g("a", "What\u2019s Going On", "Album", "1971")]),
    ).toEqual(["a"]);
    // an edition's words are the copy's, not the group's
    expect(rankGroups(of("Blur (Special Edition)"), [g("a", "Blur", "Album", "1997")])).toEqual([
      "a",
    ]);
    // a live album whose title says so before the album it is a tour of
    expect(
      rankGroups(of("Alive (Live)"), [
        g("studio", "Alive", "Album", "1990"),
        g("live", "Alive (Live)", "Album", "1992", ["Live"]),
      ]),
    ).toEqual(["live", "studio"]);
    // albums of one name: the copy's year says which, else the earliest first
    const selfTitled = [
      g("2001", "Blur", "Album", "2001-05-15"),
      g("1994", "Blur", "Album", "1994"),
    ];
    expect(rankGroups(of("Blur", "2001"), selfTitled)).toEqual(["2001", "1994"]);
    expect(rankGroups(of("Blur"), selfTitled)).toEqual(["1994", "2001"]);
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
    expect(store.allMatches()).toEqual([]);
  });

  it("lets a person's choice stand: asked nothing, and not replaced by a match that isn't one", async () => {
    const m0 = await matchAlbum(
      album,
      tracks,
      { urgent: true },
      deps(tags({ releaseId: release.id })),
    );
    const key = albumCopyOf(album, tracks);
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
    ).toMatchObject(chosen);
    expect(asked).toHaveLength(0);
  });

  it("matches one disc of a set kept as its own album to that medium of the release its tags name", async () => {
    // Grace's legacy edition as MusicBrainz answers it (asked 2026-11-30): its second CD alone
    const legacy = real("musicbrainz-release-jeff-buckley-grace-legacy.json") as MbReleaseAnswer;
    const disc2 = (legacy.media ?? [])
      .filter((m) => m.position === 2)
      .flatMap((m) => m.tracks ?? [])
      .map((t, i) =>
        node({
          id: `d2-${i}`,
          title: t.title ?? "",
          durationSecs: Math.round((t.length ?? 0) / 1000),
          trackNumber: i + 1,
        }),
      );
    const disc2Album = node({
      id: "d2",
      title: "Grace (Legacy Edition) Disc 2",
      upnpClass: "object.container.album.musicAlbum",
      isContainer: true,
    });
    const m = await matchAlbum(
      disc2Album,
      disc2,
      { urgent: true },
      {
        ask: (url) =>
          Promise.resolve(
            url.includes(`/release/${legacy.id}?`) ? ok(legacy) : { kind: "missing" as const },
          ),
        readTags: () => Promise.resolve(tags({ releaseId: legacy.id })),
      },
    );
    expect(m).toMatchObject({ release: legacy.id, how: "tags", medium: 2 });
  });

  it("marks a match made while a file couldn't be read, keeps no none then, and the pass makes it again", async () => {
    // the first track's file unread (a server slow to answer), the other's read and untagged
    let n = 0;
    const flaky = { ask: mb(), readTags: () => Promise.resolve(n++ === 0 ? undefined : null) };
    const m = await matchAlbum(album, tracks, { urgent: true }, flaky);
    expect(m).toMatchObject({ release: release.id, how: "tracklist", untagged: true });
    // a look shows it as it is, asking nothing
    asked = [];
    expect(await matchAlbum(album, tracks, { urgent: true }, deps(null))).toMatchObject({
      untagged: true,
    });
    expect(asked).toHaveLength(0);
    // the library's pass reads the tags and makes it again, outright now
    const again = await matchAlbum(
      album,
      tracks,
      { urgent: false, retag: true },
      deps(tags({ releaseId: release.id })),
    );
    expect(again).toMatchObject({ release: release.id, how: "tags" });
    expect(again?.untagged).toBeUndefined();
    // and no release agreeing, with a file unread, keeps nothing: asked again later
    store.clearMatch(albumCopyOf(album, tracks));
    n = 0;
    const nothing = await matchAlbum(
      album,
      tracks,
      { urgent: true },
      { ask: mb(true), readTags: () => Promise.resolve(n++ === 0 ? undefined : null) },
    );
    expect(nothing).toBeNull();
    expect(store.allMatches()).toEqual([]);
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
