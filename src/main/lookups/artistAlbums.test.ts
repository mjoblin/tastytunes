import { afterEach, describe, expect, it, vi } from "vitest";
import { albumCopyOf, type MediaIndexPools, type MediaNode } from "@shared/model";
import type { Fetched } from "./mb";
import { artistAlbums, artistIdIn, groupRows, libraryCopies } from "./artistAlbums";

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
  it("reads the artist's id from their MusicBrainz link", () => {
    expect(artistIdIn(`https://musicbrainz.org/artist/${id(1)}`)).toBe(id(1));
    expect(artistIdIn("https://musicbrainz.org/release-group/x")).toBe(null);
    expect(artistIdIn(null)).toBe(null);
  });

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
    const { byGroup, byTitle } = libraryCopies("Blur", pools, (key) =>
      key === own.copy?.key ? id(13) : null,
    );
    expect(byGroup.get(id(13))?.id).toBe("a1");
    expect(byTitle.get("parklife")?.id).toBe("a2");
    expect([...byGroup.values(), ...byTitle.values()].some((a) => a.id === "a3")).toBe(false);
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
      groupOf: (key: string) => (key === own.copy?.key ? id(13) : null),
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

  it("keeps nothing when MusicBrainz didn't answer, and asks again the next time", async () => {
    let asked = 0;
    const deps = {
      artistUrl: () => Promise.resolve(`https://musicbrainz.org/artist/${id(200)}`),
      pools: () => [],
      ask: (): Promise<Fetched> =>
        Promise.resolve(++asked === 1 ? { kind: "error" } : listing([id(1), "One", "2001"])),
    };
    expect(await artistAlbums("Someone", deps)).toBe(null);
    expect((await artistAlbums("Someone", deps))?.map((a) => a.title)).toEqual(["One"]);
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

  it("is nothing for an artist MusicBrainz doesn't know", async () => {
    const deps = {
      artistUrl: () => Promise.resolve(null),
      pools: () => [],
      ask: () => Promise.resolve(listing()),
    };
    expect(await artistAlbums("Nobody", deps)).toBe(null);
  });
});
