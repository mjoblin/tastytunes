import { describe, expect, it } from "vitest";
import type { AlbumInfo, MediaIndexPools, MediaNode } from "@shared/model";
import { relatedWithCopies, standingOf, type MbStandingRelation } from "./albumStanding";

// Where an album stands, out of its release group's own lookup (lookups/albumStanding).

const tied = (
  type: string,
  direction: string,
  id: string,
  title: string,
  date = "",
  by = [{ name: "The Tribute Band", artist: { id: "a1", name: "The Tribute Band" } }],
): MbStandingRelation => ({
  type,
  direction,
  release_group: { id, title, "first-release-date": date, "artist-credit": by },
});

describe("where an album stands", () => {
  it("reads its series with the number and note each is linked under", () => {
    const { series } = standingOf({
      relations: [
        {
          type: "part of",
          series: { name: "A List", disambiguation: "2005 edition" },
          "attribute-values": { number: " 685 " },
        },
        { type: "part of", series: { name: "Another", disambiguation: "" } },
        { type: "wikidata", url: { resource: "https://www.wikidata.org/wiki/Q1" } },
      ],
    });
    expect(series).toEqual([
      { name: "A List", note: "2005 edition", number: "685" },
      { name: "Another", note: null, number: null },
    ]);
  });

  it("reads the albums tied to it once each, by how, then by date, its singles left out", () => {
    const { related } = standingOf({
      relations: [
        tied("included in", "forward", "r5", "The Box", "2018"),
        tied("cover", "backward", "r3", "Later Tribute", "2017-06-16"),
        tied("cover", "backward", "r2", "Tribute", "2001-10-23"),
        tied("cover", "backward", "r2", "Tribute", "2001-10-23"),
        tied("single from", "backward", "r9", "A Single", "1997"),
        tied("remix", "backward", "r1", "In Dub", "2006", [
          { name: "One", joinphrase: " & ", artist: { id: "a2", name: "One" } },
          { name: "Two", artist: { id: "a3", name: "Two" } },
        ] as never),
        tied("constructor", "backward", "r8", "Nothing of the kind"),
      ],
    });
    expect(related?.map((r) => [r.title, r.how, r.year])).toEqual([
      ["In Dub", "remix", 2006],
      ["Tribute", "cover", 2001],
      ["Later Tribute", "cover", 2017],
      ["The Box", "collection", 2018],
    ]);
    // a shared credit is as written, and no one artist's id
    expect(related?.[0]).toMatchObject({ artist: "One & Two", artistId: null });
    expect(related?.[1]).toMatchObject({ artist: "The Tribute Band", artistId: "a1" });
  });

  it("has a rating only with votes, and says each is known where there is nothing", () => {
    expect(standingOf({ rating: { value: 4.45, "votes-count": 76 } }).rating).toEqual({
      stars: 4.45,
      votes: 76,
    });
    expect(standingOf({ rating: { value: null, "votes-count": 0 } })).toEqual({
      series: [],
      related: [],
      rating: null,
    });
  });
});

describe("the related albums the library has", () => {
  const node = (id: string, title: string, artist: string): MediaNode =>
    ({ id, title, artist, serverUdn: "udn", artUrl: `http://art/${id}` }) as never;
  const pools = [
    {
      albums: [
        node("1", "Tribute (Deluxe)", "The Tribute Band"),
        node("2", "Tribute", "Someone Else"),
      ],
    },
  ] as unknown as MediaIndexPools[];
  const info = {
    musicbrainzUrl: null,
    ...standingOf({
      relations: [
        tied("cover", "backward", "r2", "Tribute"),
        tied("cover", "backward", "r3", "Unheld"),
      ],
    }),
  } as unknown as AlbumInfo;

  it("are that artist's own, with the library's cover; the rest have the archive's, once allowed", () => {
    const [held, not] = relatedWithCopies(info, pools, true, () => null).related ?? [];
    expect(held).toMatchObject({ copy: { id: "1" }, cover: "http://art/1" });
    expect(not.copy).toBeNull();
    expect(not.cover).toMatch(/\/release-group\/r3\/front-250$/);
    expect(relatedWithCopies(info, pools, false, () => null).related?.[1].cover).toBeNull();
  });
});
