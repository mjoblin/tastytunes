import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, type MediaIndexPools, type MediaNode } from "@shared/model";
import type { Fetched } from "./mb";
import {
  albumSingles,
  artistAlbums,
  groupRows,
  libraryArtistIs,
  libraryCopies,
  libraryKinds,
  libraryNameOf,
} from "./artistAlbums";
import { albumKind } from "./releaseAnswers";

// An artist's albums and which the library has: the listing read in order, a copy known by its
// matched release's group (so a title MusicBrainz spells otherwise is still the one you have), a
// copy not matched yet by its title, one request per artist kept, and an unanswered ask not kept.

const node = (over: Partial<MediaNode>): MediaNode => ({
  id: "x",
  parentId: null,
  title: "x",
  upnpClass: "object.container.album.musicAlbum",
  isContainer: true,
  artUrl: null,
  artist: "Blur",
  album: null,
  year: null,
  trackNumber: null,
  durationSecs: null,
  serverUdn: "uuid:nas",
  ...over,
});

const album = (id: string, title: string, artist = "Blur"): MediaNode => {
  const a = node({ id, title, artist });
  return { ...a, copy: albumCopyOf(a, [{ durationSecs: 200 }]) };
};

const id = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const listing = (...rows: Array<[string, string, string?]>): Fetched => ({
  kind: "ok",
  body: {
    "release-groups": rows.map(([gid, title, date]) => ({
      id: gid,
      title,
      "first-release-date": date,
    })),
  },
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("artistAlbums", () => {
  it("orders the listing oldest first, an undated album last", () => {
    const rows = groupRows(
      (
        listing(
          [id(1), "Parklife", "1994-04-25"],
          [id(2), "Leisure", "1991"],
          [id(3), "Later"],
        ) as {
          body: unknown;
        }
      ).body,
    );
    expect(rows.map((r) => r.title)).toEqual(["Leisure", "Parklife", "Later"]);
  });

  it("knows a copy by its matched release's group, and one not matched by its title", () => {
    const own = album("a1", "13 (Special Edition)");
    const plain = album("a2", "Parklife");
    const other = album("a3", "Parklife", "Someone Else");
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [own, plain, other] },
    ];
    const { byGroup, byTitle } = libraryCopies("Blur", pools, (copy: { key: string }) =>
      copy.key === own.copy?.key ? id(13) : null,
    );
    expect(byGroup.get(id(13))?.id).toBe("a1");
    expect(byTitle.get("parklife")?.[0]?.id).toBe("a2");
    expect([...byGroup.values(), ...[...byTitle.values()].flat()].some((a) => a.id === "a3")).toBe(
      false,
    );
  });

  it("marks the albums the library has, by identity where MusicBrainz's title differs", async () => {
    const own = album("a1", "Thirteen");
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [own] },
    ];
    let asked = 0;
    const deps = {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(100)}`),
      pools: () => pools,
      groupOf: (copy: { key: string }) => (copy.key === own.copy?.key ? id(13) : null),
      ask: (url: string) => {
        asked++;
        expect(url).toContain(`artist=${id(100)}`);
        expect(url).toContain("type=album");
        expect(url).toContain("release-group-status=website-default");
        return Promise.resolve(
          listing([id(12), "Blur", "1997-02-10"], [id(13), "13", "1999-03-15"]),
        );
      },
    };
    const albums = await artistAlbums("Blur", deps);
    expect(albums?.map((a) => [a.title, a.year, a.copy?.id ?? null])).toEqual([
      ["Blur", 1997, null],
      ["13", 1999, "a1"],
    ]);
    // kept: a second look asks nothing
    await artistAlbums("Blur", deps);
    expect(asked).toBe(1);
  });

  it("says when an album comes out while that is to come, and never of one the library has", async () => {
    const own = album("a1", "Early Copy");
    const next = new Date().getFullYear() + 1;
    const albums = await artistAlbums("Blur", {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(101)}`),
      pools: () => [{ udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [own] }],
      groupOf: (copy: { key: string }) => (copy.key === own.copy?.key ? id(23) : null),
      ask: () =>
        Promise.resolve(
          listing(
            [id(21), "Out Long Ago", "1997-02-10"],
            [id(22), "On Its Way", `${next}-03-05`],
            [id(23), "Early Copy", `${next}-04`],
            [id(24), "Some Year", `${next}`],
          ),
        ),
    });
    expect(albums?.map((a) => [a.title, a.coming ?? null])).toEqual([
      ["Out Long Ago", null],
      ["Some Year", `${next}`],
      ["On Its Way", `${next}-03-05`],
      ["Early Copy", null],
    ]);
  });

  it("files each album by its kind, live first, and keeps MusicBrainz's note for a same-named one", () => {
    expect(albumKind([])).toBe("studio");
    expect(albumKind(undefined)).toBe("studio");
    expect(albumKind(["Live"])).toBe("live");
    expect(albumKind(["Compilation", "Live"])).toBe("live");
    expect(albumKind(["Compilation", "Demo"])).toBe("compilation");
    expect(albumKind(["Demo"])).toBe("demo");
    expect(albumKind(["Soundtrack"])).toBe("other");
    // Weezer's, as MusicBrainz answered them (2026-11-30)
    const rows = groupRows({
      "release-groups": [
        {
          id: id(1),
          title: "Weezer",
          "first-release-date": "1994-05-10",
          "secondary-types": [],
          disambiguation: "Blue Album",
        },
        {
          id: id(2),
          title: "Live in Camden, New Jersey",
          "first-release-date": "2009",
          "secondary-types": ["Live"],
          disambiguation: "",
        },
        { id: id(3), title: "Deliverance at Hand!", "secondary-types": ["Compilation", "Demo"] },
      ],
    });
    expect(rows.map((r) => [r.title, r.kind, r.note])).toEqual([
      ["Weezer", "studio", "Blue Album"],
      ["Live in Camden, New Jersey", "live", null],
      ["Deliverance at Hand!", "compilation", null],
    ]);
  });

  it("lets an unmatched copy stand for one album at most, saying which where several share its title", async () => {
    // a library with two self-titled Weezer copies, neither matched yet; Weezer's albums named
    // "Weezer" (and a "Weezer (Coloring Book)") as MusicBrainz lists them
    const deluxe = { ...album("w1", "Weezer (Deluxe)", "Weezer"), year: "1994" };
    const white = { ...album("w2", "Weezer (White Album)", "Weezer"), year: "2016" };
    const pinkerton = album("w3", "Pinkerton", "Weezer");
    const pools: MediaIndexPools[] = [
      {
        udn: "uuid:nas",
        serverName: "NAS",
        artists: [],
        tracks: [],
        albums: [deluxe, white, pinkerton],
      },
    ];
    const row = (n: number, title: string, date: string, note = "", types: string[] = []) => ({
      id: id(n),
      title,
      "first-release-date": date,
      "secondary-types": types,
      disambiguation: note,
    });
    const albums = await artistAlbums("Weezer", {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(500)}`),
      pools: () => pools,
      groupOf: () => null,
      ask: () =>
        Promise.resolve({
          kind: "ok",
          body: {
            "release-groups": [
              row(51, "Weezer", "1994-05-10", "Blue Album"),
              row(52, "Pinkerton", "1996-08-24"),
              row(53, "Weezer", "2001-05-07", "Green Album"),
              row(54, "Weezer", "2016-04-01", "White Album"),
              row(55, "Weezer", "2019-01-24", "Teal Album"),
              row(56, "Weezer (Coloring Book)", "2026-04-10", "", ["Compilation"]),
            ],
          },
        } as Fetched),
    });
    expect(albums?.map((a) => [a.note ?? a.title, a.copy?.id ?? null])).toEqual([
      ["Blue Album", "w1"], // its year
      ["Pinkerton", "w3"], // the only album of that title
      ["Green Album", null],
      ["White Album", "w2"], // its note, in the copy's title
      ["Teal Album", null],
      ["Weezer (Coloring Book)", null],
    ]);
  });

  it("shows the library's cover for an album it has, the Cover Art Archive's only with covers on", async () => {
    const own = album("a1", "Parklife");
    const withArt = { ...own, artUrl: "http://nas/art/a1.jpg" };
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [withArt] },
    ];
    const deps = (covers: boolean, artist: number) => ({
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(artist)}`),
      pools: () => pools,
      groupOf: () => null,
      covers,
      ask: () =>
        Promise.resolve(listing([id(31), "Leisure", "1991"], [id(32), "Parklife", "1994"])),
    });
    const on = await artistAlbums("Blur", deps(true, 400));
    expect(on?.map((a) => a.cover)).toEqual([
      `https://coverartarchive.org/release-group/${id(31)}/front-250`,
      "http://nas/art/a1.jpg",
    ]);
    const off = await artistAlbums("Blur", deps(false, 401));
    expect(off?.map((a) => a.cover)).toEqual([null, "http://nas/art/a1.jpg"]);
  });

  it("keeps nothing when MusicBrainz didn't answer, and asks again the next time", async () => {
    let asked = 0;
    const deps = {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(200)}`),
      pools: () => [],
      ask: (): Promise<Fetched> =>
        Promise.resolve(++asked === 1 ? { kind: "error" } : listing([id(1), "One", "2001"])),
    };
    expect(await artistAlbums("Someone", deps)).toBeUndefined();
    expect((await artistAlbums("Someone", deps))?.map((a) => a.title)).toEqual(["One"]);
    expect(asked).toBe(2);
    // the artist's own notes unanswered: whose albums to ask for isn't known, so nothing is asked
    const unknown = { ...deps, artistUrl: () => Promise.resolve(undefined) };
    expect(await artistAlbums("Someone Else", unknown)).toBeUndefined();
    expect(asked).toBe(2);
  });

  it("reads every page of a long listing, and asks again once a listing is 30 days old", async () => {
    const urls: string[] = [];
    const deps = {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(300)}`),
      pools: () => [],
      ask: (url: string): Promise<Fetched> => {
        urls.push(url);
        const second = url.includes("offset=100");
        return Promise.resolve({
          kind: "ok",
          body: {
            "release-group-count": 101,
            "release-groups": second
              ? [{ id: id(2), title: "Later", "first-release-date": "2020" }]
              : [{ id: id(1), title: "Early", "first-release-date": "1990" }],
          },
        });
      },
    };
    expect((await artistAlbums("Prolific", deps))?.map((a) => a.title)).toEqual(["Early", "Later"]);
    expect(urls).toHaveLength(2);
    await artistAlbums("Prolific", deps);
    expect(urls).toHaveLength(2);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 864e5);
    await artistAlbums("Prolific", deps);
    expect(urls).toHaveLength(4);
  });

  it("asks no more than the first page when it says there are more than three pages", async () => {
    let asked = 0;
    const deps = {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(77)}`),
      pools: () => [],
      ask: (): Promise<Fetched> => {
        asked++;
        return Promise.resolve({
          kind: "ok",
          body: { "release-group-count": 301, "release-groups": [] },
        });
      },
    };
    // none to show, told from an artist with none (null), now and from what is kept
    expect(await artistAlbums("Most Prolific", deps)).toEqual([]);
    expect(await artistAlbums("Most Prolific", deps)).toEqual([]);
    expect(asked).toBe(1);
    const none = {
      ...deps,
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(78)}`),
      ask: (): Promise<Fetched> => Promise.resolve(listing()),
    };
    expect(await artistAlbums("Nothing Out", none)).toBeNull();
  });

  it("is nothing for an artist MusicBrainz doesn't know", async () => {
    const deps = {
      artistUrl: () => Promise.resolve(null),
      pools: () => [],
      ask: () => Promise.resolve(listing()),
    };
    expect(await artistAlbums("Nobody", deps)).toBe(null);
  });
});

describe("the singles from an album", () => {
  // Weezer's singles as MusicBrainz lists them (asked 2026-11-30): "Say It Ain’t So" with a curved
  // apostrophe, "Undone – The Sweater Song" with an en dash, and demos and live sides decades on
  const weezer = "6fe07aa5-fec0-4eca-a456-f29bff451b04";
  const singlesAnswer: Fetched = {
    kind: "ok",
    body: JSON.parse(
      readFileSync(
        join(__dirname, "__fixtures__", "musicbrainz-artist-weezer-singles.json"),
        "utf8",
      ),
    ) as unknown,
  };
  // the Blue Album as a library's tags usually spell it: straight apostrophes, a hyphen
  const blue = [
    "My Name Is Jonas",
    "No One Else",
    "The World Has Turned and Left Me Here",
    "Buddy Holly",
    "Undone - The Sweater Song",
    "Surf Wax America",
    "Say It Ain't So",
    "In the Garage",
    "Holiday",
    "Only in Dreams",
  ];

  it("are the artist's singles that are the album's tracks, however the tags spell them, near its first year, in date order", async () => {
    const singles = await albumSingles(
      "Weezer",
      { year: 1994, tracks: blue.map((t) => [t]) },
      {
        artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${weezer}`),
        ask: (url: string) => {
          expect(url).toContain("type=single");
          return Promise.resolve(singlesAnswer);
        },
      },
    );
    expect(singles?.map((s) => [s.title, s.date, s.track])).toEqual([
      ["Undone – The Sweater Song", "1994-06-24", 4],
      ["Buddy Holly", "1994-09-07", 3],
      ["Say It Ain’t So", "1995-07-13", 6],
    ]);
  });

  it("are unanswered when MusicBrainz didn't answer, and none for an artist it doesn't know", async () => {
    const query = { year: 1994, tracks: blue.map((t) => [t]) };
    const url = (u: string | null | undefined) => () => Promise.resolve(u);
    const ask = (): Promise<Fetched> => Promise.resolve({ kind: "error", status: 503 });
    const someone = `https://musicbrainz.org/artist/${id(250)}`;
    expect(await albumSingles("Busy", query, { artistUrl: url(someone), ask })).toBeUndefined();
    expect(await albumSingles("Busy", query, { artistUrl: url(undefined), ask })).toBeUndefined();
    expect(await albumSingles("Nobody", query, { artistUrl: url(null), ask })).toBeNull();
  });
});

describe("the library's artist of a name, measured against a person held by id", () => {
  const theirs = listing([id(601), "Echoes", "2001-05-01"], [id(602), "Night", "2004-09-01"]);
  const rows = groupRows(theirs.kind === "ok" ? theirs.body : null);

  it("is theirs when an album under the name is matched to theirs, another when the name's matched albums are all someone else's, unknown with none matched", () => {
    const echoes = album("e1", "Echoes", "John Doe");
    const pools = (...albums: MediaNode[]): MediaIndexPools[] => [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums },
    ];
    const by = (group: string | null) => () => group;
    expect(libraryNameOf(rows, libraryCopies("John Doe", pools(echoes), by(id(601))).byGroup)).toBe(
      "theirs",
    );
    expect(libraryNameOf(rows, libraryCopies("John Doe", pools(echoes), by(id(699))).byGroup)).toBe(
      "another",
    );
    expect(libraryNameOf(rows, libraryCopies("John Doe", pools(echoes), by(null)).byGroup)).toBe(
      null,
    );
  });

  it("never takes a namesake's unmatched album for theirs by its title", async () => {
    // the library's John Doe: an unmatched "Echoes", and an album matched to someone else's record
    const echoes = album("n1", "Echoes", "John Doe");
    const elsewhere = album("n2", "Other", "John Doe");
    const pools: MediaIndexPools[] = [
      { udn: "uuid:nas", serverName: "NAS", artists: [], tracks: [], albums: [echoes, elsewhere] },
    ];
    const deps = {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(600)}`),
      pools: () => pools,
      groupOf: (copy: { key: string }) => (copy.key === elsewhere.copy?.key ? id(699) : null),
      ask: () => Promise.resolve(theirs),
    };
    const albums = await artistAlbums("John Doe", deps);
    expect(albums?.map((a) => [a.title, a.copy?.id ?? null])).toEqual([
      ["Echoes", null],
      ["Night", null],
    ]);
    expect(await libraryArtistIs("John Doe", id(600), deps)).toBe("another");
    // with nothing matched to say otherwise, the title stands for the album as before
    const unsaid = { ...deps, groupOf: () => null };
    expect((await artistAlbums("John Doe", unsaid))?.[0].copy?.id).toBe("n1");
    expect(await libraryArtistIs("John Doe", id(600), unsaid)).toBeNull();
  });
});

describe("what kind each of an artist's albums in the library is", () => {
  const copied = (title: string, key: string): MediaNode =>
    node({ id: key, title, copy: { key, tracks: 10, secs: 2400 } });
  const pool = (...albums: MediaNode[]): MediaIndexPools => ({
    udn: "u",
    serverName: "S",
    albums,
    artists: [],
    tracks: [],
  });
  const row = (n: number, title: string, kind: "studio" | "live" | "compilation") => ({
    id: `g${n}`,
    title,
    date: null,
    kind,
    note: null,
  });
  it("is its matched release's, else its title's in the kept listing, else not said", () => {
    const pools = [
      pool(
        copied("Parklife", "a"),
        copied("Live at Wembley", "b"),
        copied("The Best Of", "c"),
        copied("Home Tapes", "d"),
        copied("Midlife", "z"),
      ),
    ];
    const rows = [row(1, "The Best Of", "compilation"), row(2, "Live at Wembley", "studio")];
    const matched = (c: { key: string }) =>
      c.key === "a" ? "studio" : c.key === "b" ? "live" : null;
    expect(libraryKinds(new Set(["a", "b", "c", "d"]), pools, rows, matched)).toEqual({
      a: "studio",
      // its release's word stands over a same-named album in the listing
      b: "live",
      c: "compilation",
    });
  });
  it("is not said by a title two kinds of album share", () => {
    const rows = [row(1, "Blur", "studio"), row(2, "Blur", "live")];
    expect(libraryKinds(new Set(["a"]), [pool(copied("Blur", "a"))], rows, () => null)).toEqual({});
  });
});
