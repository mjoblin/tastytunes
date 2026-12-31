import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { app } from "electron";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  albumCopyOf,
  type MediaIndexPools,
  type MediaNode,
  type ReleaseChoice,
} from "@shared/model";
import type { Fetched } from "./mb";
import type { MbReleaseAnswer } from "./releaseMatch";

// Choosing a copy's release: the listing it offers, a pick kept as a choice that stands, none,
// and matching again; the index and MusicBrainz stood in for, the requests counted, and what is
// kept read back from a fresh store each test.
const release = JSON.parse(
  readFileSync(
    join(__dirname, "__fixtures__", "musicbrainz-release-blur-the-best-of.json"),
    "utf8",
  ),
) as MbReleaseAnswer;
const RG = release["release-group"]?.id ?? "";
const OTHER = "11111111-1111-4111-8111-111111111111";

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
const tracks = (release.media ?? []).flatMap((m) =>
  (m.tracks ?? []).map((t, i) =>
    node({
      id: `t${i}`,
      title: t.title ?? "",
      durationSecs: Math.round((t.length ?? 0) / 1000),
      trackNumber: i + 1,
    }),
  ),
);
const bare = node({
  id: "al",
  title: "Blur: The Best Of",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
});
const album = { ...bare, copy: albumCopyOf(bare, tracks) };
const pools: MediaIndexPools[] = [
  { udn: "uuid:server", serverName: "Server", albums: [album], artists: [], tracks },
];
vi.mock("../media/mediaIndex", () => ({ pools: () => pools }));

const row = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: "Blur: The Best Of",
  status: "Official",
  date: "2000-10-30",
  country: "GB",
  media: [{ format: "CD", "track-count": 18 }],
  "label-info": [{ "catalog-number": "7243 5 29871 2 2", label: { name: "Food" } }],
  ...over,
});
let asked: string[] = [];
let down = false;
const answer = (url: string): Promise<Fetched> => {
  asked.push(url);
  const ok = (body: unknown): Promise<Fetched> => Promise.resolve({ kind: "ok", body });
  if (down) return Promise.resolve({ kind: "error" });
  if (url.includes(`/release/${release.id}?`)) return ok(release);
  if (url.includes(`/release/${OTHER}?`))
    return ok({ ...release, id: OTHER, media: [{ position: 1, tracks: [] }] });
  if (url.includes(`/release?release-group=${RG}`))
    return ok({
      releases: [
        row("late", { date: "2009" }),
        row(release.id),
        row("short", { media: [{ format: "CD", "track-count": 17 }] }),
      ],
    });
  if (url.includes("/release?query="))
    return ok({
      releases: [
        row("vinyl", { media: [{ format: '12" Vinyl', "track-count": 18 }] }),
        row("parklife", { title: "Parklife" }),
      ],
    });
  if (url.includes("/release-group?"))
    return ok({ "release-groups": [{ id: RG, title: "Blur: The Best Of", score: 100 }] });
  return Promise.resolve({ kind: "missing" });
};
vi.mock("./mb", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./mb")>()),
  mbFetch: (url: string) => answer(url),
  // the song's summary isn't what this tests: no request to Wikipedia
  wikipediaFromRels: () =>
    Promise.resolve({
      summary: null,
      wikipediaUrl: null,
      image: null,
      definitive: true,
      wikidata: null,
      entity: null,
    }),
}));

type Choices = typeof import("./releaseChoices");
let rc: Choices;
let matches: typeof import("../data/albumMatches");
let answers: typeof import("./releaseAnswers");
let info: typeof import("./trackInfo");

beforeEach(async () => {
  const data = app.getPath("userData");
  rmSync(join(data, "album-matches.json"), { force: true });
  rmSync(join(data, "cache", "releases"), { recursive: true, force: true });
  for (const f of [
    "releases.json",
    "track.json",
    "album.json",
    "albumVersions.json",
    "albumsNamed.json",
    "albumGroupNamed.json",
  ])
    rmSync(join(data, "cache", f), { force: true });
  asked = [];
  down = false;
  vi.resetModules();
  rc = await import("./releaseChoices");
  matches = await import("../data/albumMatches");
  answers = await import("./releaseAnswers");
  info = await import("./trackInfo");
});

const deps = () => ({ ask: answer, host: () => null });
const ref = { album: { serverUdn: "uuid:server", id: "al" } };
const copy = () => rc.copyOfRef(ref, pools)!;
const matched = () => {
  answers.keepRelease(release);
  matches.setMatch(album.copy, { release: release.id, how: "tracklist", at: 1 });
};

describe("a release's link", () => {
  it("reads the id from a release link or the id itself, and nothing else", () => {
    expect(rc.releaseIdIn(`https://musicbrainz.org/release/${release.id}`)).toBe(release.id);
    expect(rc.releaseIdIn(` ${release.id.toUpperCase()} `)).toBe(release.id);
    expect(rc.releaseIdIn(`https://musicbrainz.org/release-group/${RG}`)).toBeNull();
    expect(rc.releaseIdIn("Blur: The Best Of")).toBeNull();
  });
});

describe("the releases a copy could be", () => {
  it("finds the copy by its server and id, or by the playing track", () => {
    expect(copy().tracks).toHaveLength(18);
    const playing = rc.copyOfRef(
      { playing: { artist: "Blur", title: "Song 2", album: "Blur: The Best Of", duration: 122 } },
      pools,
    );
    expect(playing?.key).toBe(album.copy.key);
    expect(rc.copyOfRef({ album: { serverUdn: "uuid:server", id: "gone" } }, pools)).toBeNull();
  });

  it("finds an album come to through a server's folders, its id another there, by its names", () => {
    const by = (over: { title: string; artist?: string | null; year?: string }, of = pools) =>
      rc.copyOfRef({ album: { serverUdn: "uuid:server", id: "folder-id", ...over } }, of)?.album.id;
    expect(by({ title: "Blur: The Best Of", artist: "Blur" })).toBe("al");
    // a server whose folders give an album no artist
    expect(by({ title: "blur: the best of", artist: null })).toBe("al");
    expect(by({ title: "Blur: The Best Of", artist: "Oasis" })).toBeUndefined();
    // two albums of one name: the year tells them apart, and without it neither is guessed at
    const twice = pools.map((p) => ({
      ...p,
      albums: [...p.albums, { ...p.albums[0], id: "al-2", year: "2016" }],
    }));
    expect(by({ title: "Blur: The Best Of", artist: "Blur" }, twice)).toBeUndefined();
    expect(by({ title: "Blur: The Best Of", artist: "Blur", year: "2016" }, twice)).toBe("al-2");
  });

  it("lists the matched group's pressings and the search's of this title, the copy's count first", async () => {
    matched();
    const { choices: got, whole } = (await rc.choicesFor(copy(), deps()))!;
    expect(whole).toBe(true);
    const ids = got.map((c: ReleaseChoice) => c.id);
    // Parklife, another album the search named, left out; 17 tracks after every 18
    expect(ids).toEqual([release.id, "vinyl", "late", "short"]);
    expect(got.find((c) => c.id === "short")).toMatchObject({ fits: false, tracks: 17 });
    expect(got[0]).toMatchObject({ label: "Food", catalog: "7243 5 29871 2 2", country: "GB" });
    // the group from the kept answer: no group search
    expect(asked.some((u) => u.includes("/release-group?"))).toBe(false);
  });

  it("reads every version page by page, as many as MusicBrainz says there are", async () => {
    matched();
    const pages: string[] = [];
    const paged = (url: string): Promise<Fetched> => {
      pages.push(url);
      const offset = Number(/offset=(\d+)/.exec(url)?.[1] ?? 0);
      const n = offset === 0 ? 100 : 50;
      return Promise.resolve({
        kind: "ok",
        body: {
          "release-count": 150,
          releases: Array.from({ length: n }, (_, i) => ({
            id: `v${offset + i}`,
            title: "Blur: The Best Of",
            media: [{ "track-count": 18 }],
          })),
        },
      });
    };
    const got = await rc.versionsFor(copy(), { ask: paged, host: () => null }, pools);
    expect(got?.versions).toHaveLength(150);
    expect(pages).toHaveLength(2);
  });

  it("shows a list MusicBrainz cut short and never keeps it as the whole", async () => {
    matched();
    let answers = 1;
    const cut = (url: string): Promise<Fetched> => {
      const offset = Number(/offset=(\d+)/.exec(url)?.[1] ?? 0);
      if (answers-- <= 0) return Promise.resolve({ kind: "error" });
      return Promise.resolve({
        kind: "ok",
        body: {
          "release-count": 150,
          releases: Array.from({ length: offset === 0 ? 100 : 50 }, (_, i) => ({
            id: `v${offset + i}`,
            title: "Blur: The Best Of",
            media: [{ "track-count": 18 }],
          })),
        },
      });
    };
    const versions = async (): Promise<number | undefined> =>
      (await rc.versionsFor(copy(), { ask: cut, host: () => null }, pools))?.versions.length;
    expect(await versions()).toBe(100);
    // the next look asks again and has them all, which are then kept
    answers = 2;
    expect(await versions()).toBe(150);
    answers = 0;
    expect(await versions()).toBe(150);
  });

  it("says MusicBrainz didn't answer, as null", async () => {
    down = true;
    expect(await rc.choicesFor(copy(), deps())).toBeNull();
  });

  it("asks once and opens on what was kept after, for an album with no match or notes too", async () => {
    const first = await rc.choicesFor(copy(), deps());
    // the group by the album's names, its releases, and the releases of that name
    expect(asked).toHaveLength(3);
    down = true;
    expect(await rc.choicesFor(copy(), deps())).toEqual(first);
    expect(asked).toHaveLength(3);
  });

  it("asks for all of it again on a refresh, past the gate's last minute, and keeps the answer", async () => {
    await rc.choicesFor(copy(), deps());
    const fresh: Array<boolean | undefined> = [];
    const more = async (url: string, _urgent: boolean, f?: boolean): Promise<Fetched> => {
      fresh.push(f);
      const got = await answer(url);
      if (got.kind === "ok" && url.includes(`/release?release-group=${RG}`))
        (got.body as { releases: unknown[] }).releases.push(row("added", { date: "2026" }));
      return got;
    };
    const again = await rc.choicesFor(copy(), { ask: more, host: () => null }, true);
    expect(fresh).toEqual([true, true, true]);
    expect(again?.choices.map((c) => c.id)).toContain("added");
    const asks = asked.length;
    const next = await rc.choicesFor(copy(), deps());
    expect(next?.choices.map((c) => c.id)).toContain("added");
    expect(asked).toHaveLength(asks);
  });

  it("shows what was kept when a refresh goes unanswered, says it may not be whole, and keeps it", async () => {
    const first = await rc.choicesFor(copy(), deps());
    down = true;
    expect(await rc.choicesFor(copy(), deps(), true)).toEqual({ ...first, whole: false });
    expect(await rc.choicesFor(copy(), deps())).toEqual(first);
  });

  it("keeps only what was answered, and asks for the rest on the next look", async () => {
    matched();
    const unsearched = (url: string): Promise<Fetched> =>
      url.includes("/release?query=") ? Promise.resolve({ kind: "error" }) : answer(url);
    const part = await rc.choicesFor(copy(), { ask: unsearched, host: () => null });
    expect(part?.whole).toBe(false);
    expect(part?.choices.map((c) => c.id)).toEqual([release.id, "late", "short"]);
    asked = [];
    const rest = await rc.choicesFor(copy(), deps());
    expect(rest?.whole).toBe(true);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toContain("/release?query=");
  });

  it("asks again once what was kept is past thirty days", async () => {
    await rc.choicesFor(copy(), deps());
    const later = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 24 * 60 * 60 * 1000);
    await rc.choicesFor(copy(), deps());
    later.mockRestore();
    expect(asked).toHaveLength(6);
  });

  it("marks the rows with this copy's track count, whichever copy the list was asked for first", async () => {
    matched();
    // a look at the album with no copy in hand keeps the group's list first
    await rc.albumOfGroupFor(RG, deps());
    const got = await rc.choicesFor(copy(), deps());
    expect(got?.choices.find((c) => c.id === "late")?.fits).toBe(true);
    expect(got?.choices.find((c) => c.id === "short")?.fits).toBe(false);
  });
});

describe("two albums whose titles differ by a bracket or a year", () => {
  // MusicBrainz's groups for each, a pressing of its own under each group
  const STUDIO = "33333333-3333-4333-8333-333333333331";
  const LIVE = "33333333-3333-4333-8333-333333333332";
  const FIRST = "33333333-3333-4333-8333-333333333333";
  const SECOND = "33333333-3333-4333-8333-333333333334";
  const group = (id: string, title: string, date: string) => ({
    id,
    title,
    score: 100,
    "primary-type": "Album",
    "first-release-date": date,
  });
  const listed = (u: string): Promise<Fetched> => {
    const url = decodeURIComponent(u);
    const ok = (body: unknown): Promise<Fetched> => Promise.resolve({ kind: "ok", body });
    if (url.includes("/release-group?"))
      return ok({
        "release-groups": url.includes("Harbor")
          ? [group(STUDIO, "Harbor", "1990"), group(LIVE, "Harbor (Live)", "1999")]
          : [group(FIRST, "The Quills", "1994"), group(SECOND, "The Quills", "2001")],
      });
    const of = /release-group=([0-9a-f-]{36})/.exec(url)?.[1];
    return ok({ releases: of ? [row(`of ${of}`)] : [] });
  };
  const own = (id: string, title: string, year: string) => {
    const songs = Array.from({ length: 10 }, (_, i) =>
      node({ id: `${id}${i}`, title: `${id} ${i}`, album: title, artist: "The Quills", year }),
    );
    const bare = node({ id, title, artist: "The Quills", year, isContainer: true });
    const on = { ...bare, copy: albumCopyOf(bare, songs) };
    return { album: on, tracks: songs, key: on.copy.key, copy: on.copy };
  };
  const first = async (on: ReturnType<typeof own>): Promise<string | undefined> =>
    (await rc.choicesFor(on, { ask: listed, host: () => null }))?.choices[0]?.id;

  it("keeps the group each one's search found apart from the other's", async () => {
    expect(await first(own("h", "Harbor", "1990"))).toBe(`of ${STUDIO}`);
    expect(await first(own("l", "Harbor (Live)", "1999"))).toBe(`of ${LIVE}`);
    expect(await first(own("a", "The Quills", "1994"))).toBe(`of ${FIRST}`);
    expect(await first(own("b", "The Quills", "2001"))).toBe(`of ${SECOND}`);
  });
});

describe("a copy that is one disc of a set", () => {
  it("counts that disc's tracks, the ones its own are read from", () => {
    const set: MbReleaseAnswer = {
      ...release,
      media: [
        ...(release.media ?? []),
        { position: 2, tracks: (release.media?.[0]?.tracks ?? []).slice(0, 4) },
      ],
    };
    answers.keepRelease(set);
    const songs = tracks.slice(0, 4);
    const bonus = { ...bare, copy: albumCopyOf(bare, songs) };
    const on = { album: bonus, tracks: songs, key: bonus.copy.key, copy: bonus.copy };
    const at = { release: release.id, how: "tracklist" as const, at: 1 };
    matches.setMatch(bonus.copy, at);
    expect(rc.stateOf(on).release).toMatchObject({ tracks: tracks.length + 4, fits: false });
    matches.setMatch(bonus.copy, { ...at, medium: 2 });
    expect(rc.stateOf(on).release).toMatchObject({ tracks: 4, fits: true });
  });
});

describe("a person's pick", () => {
  it("keeps a release as a choice that stands, and forgets the album's Track answers", async () => {
    matched();
    const song2 = { artist: "Blur", title: "Song 2", album: "Blur: The Best Of", duration: 122 };
    await info.fetchTrackInfo(song2, false, null);
    expect(info.cachedTrackInfo(song2)).toBeTruthy();
    const r = await rc.pickFor(
      copy(),
      { release: `https://musicbrainz.org/release/${OTHER}` },
      deps(),
    );
    expect(r).toMatchObject({
      ok: true,
      state: { match: { release: OTHER, how: "chosen", chosen: true } },
    });
    expect(info.cachedTrackInfo(song2)).toBeUndefined();
    // the matcher's verdict no longer replaces it
    expect(matches.setMatch(album.copy, { release: release.id, how: "tags", at: 2 })).toBe(false);
  });

  it("says why a pick couldn't be kept", async () => {
    expect(await rc.pickFor(copy(), { release: "not a link" }, deps())).toMatchObject({
      ok: false,
    });
    expect(
      await rc.pickFor(copy(), { release: "22222222-2222-4222-8222-222222222222" }, deps()),
    ).toEqual({ ok: false, why: "MusicBrainz has no release at that link." });
    down = true;
    expect(await rc.pickFor(copy(), { release: release.id }, deps())).toEqual({
      ok: false,
      why: "MusicBrainz didn't answer.",
    });
  });

  it("keeps none of these as a choice, and matches again on asking", async () => {
    const none = await rc.pickFor(copy(), { none: true }, deps());
    expect(none).toMatchObject({ ok: true, state: { match: { release: null, chosen: true } } });
    const again = await rc.pickFor(copy(), { again: true }, deps());
    expect(again).toMatchObject({
      ok: true,
      state: { match: { release: release.id, how: "tracklist", chosen: false } },
    });
  });
});

describe("an album the library doesn't have", () => {
  it("lists its versions oldest first and the tracks of its earliest official one", async () => {
    const group = "0e9f1b52-3d5a-4c55-9a1f-2b1c3d4e5f60";
    const urls: string[] = [];
    const ask = (url: string): Promise<Fetched> => {
      urls.push(url);
      if (url.includes("/release?release-group="))
        return Promise.resolve({
          kind: "ok",
          body: {
            "release-count": 3,
            releases: [
              {
                id: "promo",
                title: "Modern Life",
                date: "1993-01-01",
                status: "Promotion",
                media: [{ "track-count": 2 }],
              },
              {
                id: "first",
                title: "Modern Life",
                date: "1993-05-10",
                status: "Official",
                media: [{ "track-count": 2 }],
              },
              {
                id: "later",
                title: "Modern Life",
                date: "2012-07-30",
                status: "Official",
                media: [{ "track-count": 2 }],
              },
            ],
          },
        });
      if (url.includes("/release/first?"))
        return Promise.resolve({
          kind: "ok",
          body: {
            id: "first",
            "artist-credit": [{ name: "Blur" }],
            media: [
              {
                position: 1,
                format: "CD",
                tracks: [
                  {
                    position: 2,
                    number: "2",
                    title: "Popscene",
                    length: 194_000,
                    // a guest beside them: whose the track is, as the release writes it
                    "artist-credit": [
                      { name: "Blur", joinphrase: " feat. " },
                      { artist: { name: "Someone" } },
                    ],
                  },
                  {
                    position: 1,
                    number: "1",
                    title: "For Tomorrow",
                    length: 259_600,
                    "artist-credit": [{ name: "Blur" }],
                  },
                ],
              },
            ],
          },
        });
      return Promise.resolve({ kind: "missing" });
    };
    const got = await rc.albumOfGroupFor(group, { ask, host: () => null });
    expect(got?.versions.map((v) => v.id)).toEqual(["promo", "first", "later"]);
    expect(got?.versions.every((v) => v.yours.length === 0 && !v.current)).toBe(true);
    // the version read: the earliest official one that lists tracks, its line's facts with it
    expect(got?.release?.id).toBe("first");
    expect(got?.scans).toBeNull();
    expect(got?.tracks).toEqual([
      { disc: 1, number: "1", title: "For Tomorrow", seconds: 260 },
      { disc: 1, number: "2", title: "Popscene", seconds: 194, artist: "Blur feat. Someone" },
    ]);
    // the page kept in its own cache: asked again, no release read; and the release store, the
    // library's own matched releases, holds nothing of it
    urls.length = 0;
    await rc.albumOfGroupFor(group, { ask, host: () => null });
    expect(urls.some((u) => u.includes("/release/first?"))).toBe(false);
    expect(answers.keptRelease("first")).toBeNull();
  });

  it("is null when MusicBrainz lists nothing for the group, unanswered when it doesn't answer", async () => {
    const page = (got: Fetched): Promise<unknown> =>
      rc.albumOfGroupFor("1e9f1b52-3d5a-4c55-9a1f-2b1c3d4e5f61", {
        ask: () => Promise.resolve(got),
        host: () => null,
      });
    expect(await page({ kind: "missing" })).toBeNull();
    expect(await page({ kind: "error", status: 503 })).toBeUndefined();
  });
});

describe("a missing album's kept page", () => {
  const day = 24 * 60 * 60 * 1000;
  const now = 1_800_000_000_000;
  const page = { release: { id: "first" }, at: now - 2 * day, read: 2 };
  it("stands while it is of the version chosen, read at this build's level, within thirty days", () => {
    expect(rc.groupPageStands(page, "first", now)).toBe(true);
  });

  it("is read again past thirty days, behind the level, kept before either was kept, or for another version", () => {
    expect(rc.groupPageStands({ ...page, at: now - 31 * day }, "first", now)).toBe(false);
    expect(rc.groupPageStands({ ...page, read: 1 }, "first", now)).toBe(false);
    expect(rc.groupPageStands({ release: { id: "first" } }, "first", now)).toBe(false);
    expect(rc.groupPageStands(page, "later", now)).toBe(false);
    expect(rc.groupPageStands(undefined, "first", now)).toBe(false);
  });
});
