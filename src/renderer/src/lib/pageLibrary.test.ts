import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import type { PageLibraryApi, TitleTracks } from "@shared/pageLibrary";
import { PageShelves } from "./pageLibrary";

const track = (album: string, build: number): MediaNode =>
  ({ id: `${album}-${build}`, title: "One", album }) as MediaNode;

/** An app that answers by hand: each ask waits until it is let through. */
function rig() {
  const asks: Array<{ what: string; go(): void; fail(): void }> = [];
  let build = 1;
  const wait = <T>(what: string, value: () => T): Promise<T> =>
    new Promise((ok, no) => {
      const answer = value();
      asks.push({ what, go: () => ok(answer), fail: () => no(new Error("gone")) });
    });
  const reads: PageLibraryApi = {
    libraryShelf: () =>
      wait("shelf", () => [
        { udn: "u", serverName: "Shelf", albums: [{ id: `a${build}` } as MediaNode], artists: [] },
      ]),
    libraryTitleTracks: (titles) =>
      wait(`tracks ${titles.join(", ")}`, (): TitleTracks[] => [
        { udn: "u", tracks: titles.map((t) => track(t, build)) },
      ]),
    libraryTracks: () => Promise.reject(new Error("not asked")),
    libraryTrackPlace: () => Promise.reject(new Error("not asked")),
    libraryFind: () => Promise.reject(new Error("not asked")),
  };
  const shelves = new PageShelves(reads);
  const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
  return {
    shelves,
    rebuild: () => void (build += 1),
    asked: () => asks.map((a) => a.what),
    /** Lets everything waiting through, and whatever that asks. */
    async go() {
      await settle();
      for (; asks.length > 0; await settle()) for (const a of asks.splice(0)) a.go();
    },
    async fail() {
      for (const a of asks.splice(0)) a.fail();
      await settle();
    },
    settle,
  };
}
const ids = (s: PageShelves): string[] =>
  (s.now()?.pools ?? []).flatMap((p) => p.tracks.map((t) => t.id));

describe("what a second screen holds of the library", () => {
  it("is the albums and artists, then each title's tracks as they are asked for", async () => {
    const { shelves, go, asked } = rig();
    const all = Promise.all([
      shelves.want("one"),
      shelves.want("one", ["Wish", "WISH "]),
      shelves.want("one", ["Wish"]),
    ]);
    expect(asked()).toEqual(["shelf"]);
    await go();
    await all;
    expect(shelves.now()?.shelf[0].albums).toHaveLength(1);
    expect(ids(shelves)).toEqual(["wish-1"]);
    const shelf = shelves.now()?.shelf;
    const more = shelves.want("one", ["Wish", "Ege"]);
    await go();
    await more;
    expect(ids(shelves)).toEqual(["wish-1", "ege-1"]);
    // the albums and artists are the same object, so nothing made from them is made again
    expect(shelves.now()?.shelf).toBe(shelf);
  });

  it("stands through a rebuild until the new build is in with the tracks being read", async () => {
    const { shelves, go, rebuild, asked, settle } = rig();
    void shelves.want("one", ["Wish"]);
    await go();
    rebuild();
    const turned = shelves.want("two", ["Wish"]);
    await settle();
    expect(asked()).toEqual(["shelf", "tracks wish"]);
    expect(ids(shelves)).toEqual(["wish-1"]);
    await go();
    await turned;
    expect(shelves.now()?.sig).toBe("two");
    expect(ids(shelves)).toEqual(["wish-2"]);
  });

  it("keeps the newest build asked for, whichever answers first", async () => {
    const { shelves, go, rebuild } = rig();
    const first = shelves.want("one", ["Wish"]);
    rebuild();
    const second = shelves.want("two", ["Wish"]);
    await go();
    await Promise.all([first, second]);
    expect(shelves.now()?.sig).toBe("two");
    expect(ids(shelves)).toEqual(["wish-2"]);
  });

  it("says a read that failed, and asks it again when wanted again", async () => {
    const { shelves, go, fail } = rig();
    const lost = expect(shelves.want("one", ["Wish"])).rejects.toThrow("gone");
    await fail();
    await lost;
    expect(shelves.now()).toBeNull();
    const again = shelves.want("one", ["Wish"]);
    await go();
    await again;
    expect(ids(shelves)).toEqual(["wish-1"]);
  });
});
