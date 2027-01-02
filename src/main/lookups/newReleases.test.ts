import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListeningEvent, MediaIndexPools, MediaNode } from "@shared/model";
import type { Fetched } from "./mb";

const dir = mkdtempSync(join(tmpdir(), "tt-releases-"));
vi.mock("electron", () => ({
  app: { getPath: () => dir, getVersion: () => "0", isPackaged: true },
}));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const id = (n: number): string => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const VARIOUS = "89ad4ac3-39f7-470e-963a-56509c546377";
// noon, so no time zone the tests run in moves the day
const NOW = new Date(2026, 11, 24, 12).getTime();
const DAY = 24 * 60 * 60 * 1000;

/** A row as ListenBrainz sends it. */
const row = (n: number, artist: string, date: string, more: Record<string, unknown> = {}) => ({
  artist_credit_name: artist,
  artist_mbids: [id(1000 + n)],
  caa_id: 100 + n,
  caa_release_mbid: id(2000 + n),
  listen_count: 0,
  release_date: date,
  release_group_mbid: id(n),
  release_group_primary_type: "Album",
  release_mbid: id(2000 + n),
  release_name: `Record ${n}`,
  release_tags: [],
  ...more,
});
const lists = {
  past: [
    row(1, "The Neon Collective", "2026-12-04"),
    row(2, "Ivy Lane", "2026-12-18", { release_group_primary_type: "EP" }),
    row(3, "Paper Harbor", "2026-12-20"),
    row(4, "Ivy Lane", "2026-12-01", { caa_id: null, caa_release_mbid: null }),
    // what a list of everything holds and the view leaves out
    row(5, "Ivy Lane", "2026-12-10", { release_group_primary_type: "Single" }),
    row(6, "Ivy Lane", "2026-12-11", { release_group_secondary_type: "Live" }),
    row(7, "Various Artists", "2026-12-12", { artist_mbids: [VARIOUS] }),
    // out more than 30 days ago, by an answer kept a while
    row(8, "Ivy Lane", "2026-11-20"),
  ],
  future: [
    row(9, "The Neon Collective", "2027-01-15"),
    row(10, "Ivy Lane & Paper Harbor", "2027-01-08", { artist_mbids: [id(1002), id(1003)] }),
  ],
};
const sitewide = [{ artist_mbid: id(1003) }, { artist_mbid: id(1001) }];

/** One older month's list: an album by Ivy Lane on its tenth, one by Paper Harbor on its last day. */
const monthOf = (url: string): string => /release_date=(\d{4}-\d{2})/.exec(url)![1];
const older = (url: string) => {
  const month = monthOf(url);
  const n = Number(month.replace("-", ""));
  return [
    row(n, "Ivy Lane", `${month}-10`, { release_name: `Ivy ${month}` }),
    row(n + 1_000_000, "Paper Harbor", /release_date=([\d-]+)/.exec(url)![1], {
      release_name: `Paper ${month}`,
    }),
  ];
};

let asked: string[] = [];
const answer = (body: unknown): Fetched => ({ kind: "ok", body });
const service = (url: string): Promise<Fetched> => {
  asked.push(url);
  return Promise.resolve(
    url.includes("/stats/")
      ? answer({ payload: { artists: sitewide } })
      : url.includes("release_date=")
        ? answer({ payload: { releases: older(url) } })
        : answer({ payload: { releases: url.includes("past=true") ? lists.past : lists.future } }),
  );
};
const down = (url: string): Promise<Fetched> => {
  asked.push(url);
  return Promise.resolve({ kind: "error" });
};

const plays = (artist: string, n: number, kind = "play"): ListeningEvent[] =>
  Array.from({ length: n }, (_, i) => ({ kind, artist, at: i }) as unknown as ListeningEvent);
const heard = [
  ...plays("Ivy Lane", 12),
  ...plays("the neon collective", 30),
  ...plays("Paper Harbor", 2),
];
const album = (title: string, artist: string, year: string): MediaNode =>
  ({
    id: title,
    title,
    artist,
    year,
    artUrl: `http://nas/${title}.jpg`,
    serverUdn: "uuid:nas",
  }) as MediaNode;
const pool = (albums: MediaNode[], artists: string[] = []): MediaIndexPools =>
  ({
    udn: "uuid:nas",
    albums,
    artists: artists.map((title) => ({ title })),
    tracks: [],
  }) as unknown as MediaIndexPools;

async function load() {
  vi.resetModules();
  asked = [];
  return import("./newReleases");
}
const deps = (over: Record<string, unknown> = {}) => ({
  events: () => Promise.resolve(heard),
  pools: () => [],
  knownId: () => null,
  nameOf: () => null,
  covers: true,
  ask: service,
  now: NOW,
  ...over,
});
const titles = (rs: ReadonlyArray<{ title: string }>): string[] => rs.map((r) => r.title);

describe("new releases", () => {
  beforeEach(() => {
    rmSync(join(dir, "cache"), { recursive: true, force: true });
    vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  });

  it("are the albums and EPs by artists played ten times, the newest out first and the soonest coming first", async () => {
    const { newReleases } = await load();
    const got = await newReleases("most", deps());
    expect(got?.by).toBe("most");
    // the EP by the artist played 12 times is newer than the album by the one played 30
    expect(titles(got!.out)).toEqual(["Record 2", "Record 1", "Record 4"]);
    expect(got!.out.map((r) => r.ep)).toEqual([true, false, false]);
    // two artists' album is both of theirs, and says no one id; soonest first
    expect(titles(got!.coming)).toEqual(["Record 10", "Record 9"]);
    expect(got!.coming.map((r) => r.artistId)).toEqual([null, id(1009)]);
    // their places by their artist, the ones out and the ones coming counted together
    const together = [...got!.out, ...got!.coming].sort((a, b) => a.place - b.place);
    expect(titles(together)).toEqual(["Record 1", "Record 9", "Record 2", "Record 4", "Record 10"]);
  });

  it("are the artists' the library has albums by, played or not, no guest's and no one's merely played", async () => {
    const { newReleases } = await load();
    const shelf = pool([album("Harbor Lights", "Paper Harbor", "2011")], ["Ivy Lane"]);
    const own = (await newReleases("library", deps({ pools: () => [shelf] })))!;
    expect(own.by).toBe("library");
    // Ivy Lane, played twelve times, is only named in the library: a guest on a compilation
    expect(titles(own.out)).toEqual(["Record 3"]);
    // two artists' album is in by the one the library has
    expect(titles(own.coming)).toEqual(["Record 10"]);
    const unplayed = deps({ events: () => Promise.resolve([]), pools: () => [shelf] });
    expect(titles((await newReleases("library", unplayed))!.out)).toEqual(["Record 3"]);
    expect((await newReleases("library", deps()))!.out).toEqual([]);
  });

  it("count a play by any way but the radio", async () => {
    const { newReleases } = await load();
    const cast = deps({ events: () => Promise.resolve(plays("Paper Harbor", 10, "external")) });
    expect(titles((await newReleases("most", cast))!.out)).toEqual(["Record 3"]);
    const radio = deps({ events: () => Promise.resolve(plays("Paper Harbor", 10, "radio-track")) });
    expect((await newReleases("most", radio))!.out).toEqual([]);
  });

  it("leave a namesake out where the app knows which artist the name is", async () => {
    const { newReleases } = await load();
    const knownId = (name: string) => (name === "Paper Harbor" ? id(9999) : null);
    const shelf = pool([album("Harbor Lights", "Paper Harbor", "2011")]);
    const own = await newReleases("library", deps({ knownId, pools: () => [shelf] }));
    expect(own!.out).toEqual([]);
  });

  it("are the library's artist's by their id, under whatever name they came out", async () => {
    const { newReleases } = await load();
    const shelf = pool([album("Record 2", "Harbor Kid", "2026")]);
    const nameOf = (mbid: string) => (mbid === id(1002) ? "Harbor Kid" : null);
    const without = await newReleases("library", deps({ pools: () => [shelf] }));
    expect(without!.out).toEqual([]);
    const own = await newReleases("library", deps({ pools: () => [shelf], nameOf }));
    // and the library's copy of it is known for one
    expect(own!.out.map((r) => [r.title, r.copy != null])).toEqual([["Record 2", true]]);
  });

  it("are the popular artists' by their place, and ask for those only then", async () => {
    const { newReleases } = await load();
    await newReleases("most", deps());
    expect(asked.some((u) => u.includes("/stats/"))).toBe(false);
    const got = await newReleases(
      "popular",
      deps({ events: () => Promise.reject(new Error("read")) }),
    );
    expect(titles(got!.out)).toEqual(["Record 3", "Record 1"]);
  });

  it("pick for an ask that leaves it open: the most played with a few to show, else the popular", async () => {
    const { newReleases } = await load();
    expect((await newReleases(null, deps()))?.by).toBe("most");
    const newcomer = deps({ events: () => Promise.resolve(plays("Paper Harbor", 3)) });
    expect((await newReleases(null, newcomer))?.by).toBe("popular");
    // the plays not to be read: the library's artists where they have a few
    const shelf = deps({
      events: () => Promise.resolve([]),
      pools: () => [
        pool([album("One", "Ivy Lane", "2011"), album("Two", "The Neon Collective", "2012")]),
      ],
    });
    expect((await newReleases(null, shelf))?.by).toBe("library");
  });

  it("show the library's copy and its cover, a same-named older album no copy of it", async () => {
    const { newReleases } = await load();
    const own = pool([
      album("Record 1", "The Neon Collective", "2026"),
      album("Record 2", "Ivy Lane", "1998"),
    ]);
    const got = await newReleases("most", deps({ pools: () => [own] }));
    expect(got!.out[1]).toMatchObject({
      copy: { id: "Record 1" },
      cover: "http://nas/Record 1.jpg",
    });
    expect(got!.out[0]).toMatchObject({
      copy: null,
      cover: `https://coverartarchive.org/release/${id(2002)}/102-250.jpg`,
    });
    // none in the archive, and none asked with Missing album art off
    expect(got!.out[2].cover).toBeNull();
    expect((await newReleases("most", deps({ covers: false })))!.out[0].cover).toBeNull();
  });

  it("ask once a day, a kept answer shown while it is asked again, and standing when it isn't answered", async () => {
    const { newReleases } = await load();
    await Promise.all([newReleases("most", deps()), newReleases("library", deps())]);
    expect(asked).toHaveLength(2);
    // nothing about the listener is in what is asked
    expect(asked.join(" ")).not.toMatch(/ivy|neon|paper/i);
    vi.setSystemTime(NOW + 2 * DAY);
    const later = await newReleases("most", deps({ ask: down, now: NOW + 2 * DAY }));
    expect(asked).toHaveLength(4);
    expect(titles(later!.out)).toContain("Record 1");
    // and one kept so long that it is waited for still stands, each album moving across on its day
    vi.setSystemTime(NOW + 20 * DAY);
    const long = await newReleases("most", deps({ ask: down, now: NOW + 20 * DAY }));
    expect(titles(long!.out)).toEqual(["Record 10", "Record 2"]);
    expect(titles(long!.coming)).toEqual(["Record 9"]);
  });

  it("reach back as far as asked, by whole months asked once each, the last 30 days' own list the newest", async () => {
    const { newReleases, monthsOf, spanStart } = await load();
    expect(monthsOf("month", NOW)).toEqual([]);
    expect(monthsOf("quarter", NOW)).toEqual(["2026-11", "2026-10", "2026-09"]);
    expect(monthsOf("year", NOW)).toHaveLength(12);
    expect(monthsOf("year", NOW).at(-1)).toBe("2025-12");
    // the last 30 days begin with a month: the one before is the first older one
    expect(monthsOf("quarter", new Date(2026, 11, 31, 12).getTime())[0]).toBe("2026-11");
    // three months before the end of May is the end of February
    expect(spanStart("quarter", new Date(2026, 4, 31, 12).getTime())).toBe("2026-02-28");

    const quarter = await newReleases("most", deps({ span: "quarter" }));
    // September's album came out on the 10th, before the three months began; the 30 days' list has
    // one from November 20 and the month's own list the one from the 10th
    expect(titles(quarter!.out)).toEqual([
      "Record 2",
      "Record 1",
      "Record 4",
      "Record 8",
      "Ivy 2026-11",
      "Ivy 2026-10",
    ]);
    expect(titles(quarter!.coming)).toEqual(["Record 10", "Record 9"]);
    const months = () => asked.filter((u) => u.includes("release_date=")).map(monthOf);
    expect(months().sort()).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(asked.find((u) => u.includes("2026-11"))).toContain("release_date=2026-11-30&days=29&");
    // a year asks for the months it lacks, and the whole of it is kept for the next look
    const shelf = pool([album("Harbor Lights", "Paper Harbor", "2011")]);
    const year = await newReleases("library", deps({ span: "year", pools: () => [shelf] }));
    expect(titles(year!.out)).toContain("Paper 2025-12");
    expect(titles(year!.out)).not.toContain("Ivy 2025-12");
    expect(months()).toHaveLength(12);
    expect(new Set(months()).size).toBe(12);
    await newReleases("popular", deps({ span: "year", ask: down }));
    expect(months()).toHaveLength(12);
    // the last 30 days are what they were
    expect(titles((await newReleases("most", deps()))!.out)).toHaveLength(3);
  });

  it("say nothing answered with a month missing, keep the months that came, and pick whose by the last 30 days", async () => {
    const { newReleases } = await load();
    const patchy = (url: string) => (url.includes("2026-10") ? down(url) : service(url));
    expect(await newReleases("most", deps({ span: "quarter", ask: patchy }))).toBeUndefined();
    asked = [];
    expect((await newReleases("most", deps({ span: "quarter" })))!.out).toHaveLength(6);
    expect(asked.map(monthOf)).toEqual(["2026-10"]);
    // a few older ones by the artist played most don't turn a newcomer's popular ones into theirs
    const newcomer = deps({ events: () => Promise.resolve(plays("Paper Harbor", 10)) });
    expect((await newReleases(null, newcomer))?.by).toBe("popular");
    expect((await newReleases(null, { ...newcomer, span: "quarter" as const }))?.by).toBe(
      "popular",
    );
  });

  it("say nothing answered, and keep neither that nor an empty list", async () => {
    const { newReleases } = await load();
    expect(await newReleases(null, deps({ ask: down }))).toBeUndefined();
    const empty = () => Promise.resolve(answer({ payload: { releases: [] } }));
    expect(await newReleases("most", deps({ ask: empty }))).toBeUndefined();
    expect((await newReleases("most", deps()))!.out).toHaveLength(3);
  });
});

describe("one artist's own new releases", () => {
  beforeEach(() => {
    rmSync(join(dir, "cache"), { recursive: true, force: true });
  });

  it("are theirs alone, out in the last 30 days then coming, by their id where it is known", async () => {
    const { releasesOfArtist } = await load();
    const byId = await releasesOfArtist("Ivy Lane", id(1002), deps());
    // record 2 is by the id and record 10 a credit it shares; record 4, the name by another id, isn't
    expect(byId?.map((r) => [r.title, r.out, r.ep])).toEqual([
      ["Record 2", true, true],
      ["Record 10", false, false],
    ]);
    const byName = await releasesOfArtist("The Neon Collective", null, deps());
    expect(byName?.map((r) => r.date)).toEqual(["2026-12-04", "2027-01-15"]);
    expect(await releasesOfArtist("Nobody New", null, deps())).toEqual([]);
    // the Library's two lists, asked once each, and nothing about the artist
    expect(asked).toHaveLength(2);
  });

  it("leave out one the library has, and are undefined with nothing answered", async () => {
    const { releasesOfArtist } = await load();
    expect(
      await releasesOfArtist("The Neon Collective", null, deps({ ask: down })),
    ).toBeUndefined();
    const own = pool([album("Record 1", "The Neon Collective", "2026")]);
    const got = await releasesOfArtist("The Neon Collective", null, deps({ pools: () => [own] }));
    expect(got?.map((r) => r.title)).toEqual(["Record 9"]);
  });
});
