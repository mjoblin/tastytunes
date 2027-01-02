/**
 * The trail of an album opened from a view: the view's crumb returns to that view, whatever was
 * opened since and however the album was come back to.
 */
import { describe, expect, it, vi } from "vitest";
import type { MediaNode } from "@shared/model";
import type { Crumb } from "./libraryPlaces";
import type { Lens } from "./lensNavigation";

const genres = vi.hoisted(() => [] as string[]);
vi.mock("@/components/library/LibraryLenses", () => ({
  focusArtistsLens: () => {},
  focusAlbumsGenre: (genre: string) => void genres.push(genre),
}));
const { lensNavigation } = await import("./lensNavigation");

const wish = { id: "a1", title: "Wish", artist: "The Cure", serverUdn: "nas" } as MediaNode;

/** The Library's place, moved by its lens navigation, with the spots Back retraces. */
function library() {
  type Spot = { udn: string | null; path: Crumb[]; lens: Lens | null; page: string | null };
  const at: Spot = { udn: null, path: [], lens: null, page: null };
  const spots: Spot[] = [];
  const kinds: string[] = [];
  const nav = () =>
    lensNavigation({
      lens: at.lens,
      setLens: (lens) => void (at.lens = lens),
      artistPage: at.page,
      setArtistPage: (page) => void (at.page = page),
      atRoot: at.udn == null,
      searchMode: false,
      serverUdn: at.udn,
      lensPools: [],
      restoring: { current: false },
      pendingTrack: { current: null },
      pushSpot: () => void spots.push({ ...at }),
      moveTo: (udn, path) => {
        spots.push({ ...at });
        Object.assign(at, { udn, path, lens: null, page: null });
      },
      setPath: (update) => void (at.path = update(at.path)),
      showNotice: () => {},
      showEveryKind: () => void kinds.push("all"),
    });
  return { at, nav, kinds, back: () => void Object.assign(at, spots.pop()) };
}

describe("a view's crumb over an album", () => {
  it("returns to the view the album was opened from", () => {
    for (const lens of ["albums", "tracks", "artists"] as const) {
      const { at, nav } = library();
      nav().openLens(lens);
      nav().openAlbumFromLens(wish);
      nav().returnToLens(at.path);
      expect([at.udn, at.lens, at.path]).toEqual([null, lens, []]);
    }
  });

  it("still does after a step to the album's artist and Back", () => {
    const { at, nav, back } = library();
    nav().openLens("albums");
    nav().openAlbumFromLens(wish);
    nav().goToArtistFromLens(wish);
    expect([at.lens, at.page]).toEqual(["artists", "The Cure"]);
    back();
    expect(at.path.map((c) => c.title)).toEqual(["Albums", "Wish"]);
    nav().returnToLens(at.path);
    expect([at.lens, at.page]).toEqual(["albums", null]);
  });

  it("over an artist's page, returns to the Artists view", () => {
    const { at, nav } = library();
    nav().openAlbumFromArtistPage(wish, "The Cure");
    expect(at.path.map((c) => c.title)).toEqual(["Artists", "The Cure", "Wish"]);
    nav().returnToLens(at.path);
    expect(at.lens).toBe("artists");
  });
});

describe("a genre from another screen", () => {
  it("lands on the Albums view narrowed to it, albums and compilations both", () => {
    const { at, nav, kinds } = library();
    nav().landOn({ genre: "artrock" });
    expect([at.udn, at.lens, at.page, at.path]).toEqual([null, "albums", null, []]);
    expect(genres).toEqual(["artrock"]);
    expect(kinds).toEqual(["all"]);
  });
});
