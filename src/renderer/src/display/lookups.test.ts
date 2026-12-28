import { afterEach, describe, expect, it, vi } from "vitest";
import { inTurn, LOOKUPS_AT_ONCE } from "./lookups";
import { pageRead } from "./webBridge";

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

afterEach(() => vi.unstubAllGlobals());

describe("a second screen's lookups", () => {
  it("are out a few at a time, the last asked first, one that fails giving up its place", async () => {
    const begun: number[] = [];
    const ends: Array<(ok: boolean) => void> = [];
    const all = Array.from({ length: LOOKUPS_AT_ONCE + 3 }, (_, i) =>
      inTurn(() => {
        begun.push(i);
        return new Promise<number>((yes, no) => {
          ends[i] = (ok) => (ok ? yes(i) : no(new Error("out of reach")));
        });
      }).catch(() => -1),
    );
    await settle();
    expect(begun).toEqual([0, 1, 2]);
    ends[1](false);
    await settle();
    expect(begun).toEqual([0, 1, 2, 5]);
    for (const i of [0, 2, 5]) ends[i](true);
    await settle();
    expect(begun).toEqual([0, 1, 2, 5, 4, 3]);
    for (const i of [4, 3]) ends[i](true);
    expect(await Promise.all(all)).toEqual([0, -1, 2, 3, 4, 5]);
    // every place is free again
    await Promise.all(Array.from({ length: 5 }, () => inTurn(() => Promise.resolve())));
  });

  it("never hold up what the app answers from what it holds", async () => {
    const asked: string[] = [];
    const ends: Array<() => void> = [];
    vi.stubGlobal("fetch", (_: string, init: { body: string }) => {
      const { m } = JSON.parse(init.body) as { m: string };
      asked.push(m);
      return m === "albumArt"
        ? new Promise((r) => ends.push(() => r(Response.json(null))))
        : Promise.resolve(Response.json([]));
    });
    const covers = Array.from({ length: 40 }, (_, i) => pageRead("albumArt", ["A", `${i}`, null]));
    await settle();
    expect(asked).toHaveLength(LOOKUPS_AT_ONCE);
    expect(await pageRead("libraryTitleTracks", [["Amber Nights"]])).toEqual([]);
    while (asked.filter((m) => m === "albumArt").length < 40 || ends.length > 0) {
      ends.splice(0).forEach((end) => end());
      await settle();
    }
    expect(await Promise.all(covers)).toHaveLength(40);
  });

  it("give up their place while they wait to ask again", async () => {
    let busy = LOOKUPS_AT_ONCE;
    vi.stubGlobal("fetch", () =>
      Promise.resolve(busy-- > 0 ? new Response("{}", { status: 429 }) : Response.json("in")),
    );
    const again: Array<() => void> = [];
    const wait = (): Promise<void> => new Promise((r) => again.push(r));
    const first = Array.from({ length: LOOKUPS_AT_ONCE }, () => pageRead("albumArt", [], wait));
    await settle();
    expect(again).toHaveLength(LOOKUPS_AT_ONCE);
    expect(await pageRead("artistLogo", ["A", null])).toBe("in");
    again.forEach((go) => go());
    expect(await Promise.all(first)).toEqual(Array(LOOKUPS_AT_ONCE).fill("in"));
  });
});
