import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import type { TracksAsk, TracksPage } from "@shared/pageLibrary";
import { PageTracks, STRETCH } from "./pageTracks";

const COUNT = 1_000;

/** A library of tracks named by their place, a rebuild naming them anew. */
function rig() {
  const asks: TracksAsk[] = [];
  let build = 1;
  let failing = false;
  let after: Promise<void> = Promise.resolve();
  const list = new PageTracks((ask) => {
    asks.push(ask);
    if (failing) return Promise.reject(new Error("gone"));
    const total = ask.find ? 150 : COUNT;
    const tracks = Array.from(
      { length: Math.max(0, Math.min(ask.count, total - ask.from)) },
      (_, i) => ({ id: `${build}:${ask.order}:${ask.find}:${ask.from + i}` }) as MediaNode,
    );
    const page: TracksPage = { all: COUNT, total, tracks, letters: [["A", 0]] };
    return after.then(() => page);
  });
  return {
    list,
    from: () => asks.splice(0).map((a) => a.from),
    rebuild: () => void (build += 1),
    failing: (on: boolean) => void (failing = on),
    /** What is asked from here on is answered only once `when` is. */
    answerAfter: (when: Promise<void>) => void (after = when),
  };
}

describe("the Library's tracks on a second screen", () => {
  it("says how long the list is from its first stretch, and has each other as it is needed", async () => {
    const { list, from } = rig();
    await list.show("one", "", "title");
    expect(list.now()).toMatchObject({ all: COUNT, total: COUNT, order: "title", find: "" });
    expect([...(list.now()?.letters ?? [])]).toEqual([["A", 0]]);
    expect(list.at(STRETCH - 1)?.id).toBe(`1:title::${STRETCH - 1}`);
    expect(list.at(540)).toBeNull();
    // a screen of rows each asking is one ask
    await Promise.all([list.need(540), list.need(541), list.need(599)]);
    expect(list.at(540)?.id).toBe("1:title::540");
    await list.need(560);
    expect(from()).toEqual([0, 500]);
  });

  it("stands as it is until new words or a new order are in", async () => {
    const { list } = rig();
    await list.show("one", "", "title");
    const turned = list.show("one", "cure", "title");
    expect(list.at(3)?.id).toBe("1:title::3");
    await turned;
    expect(list.at(3)?.id).toBe("1:title:cure:3");
    expect(list.now()?.total).toBe(150);
    // words typed on: the last asked for wins, however the answers come
    await Promise.all([list.show("one", "cur", "title"), list.show("one", "", "album")]);
    expect(list.now()).toMatchObject({ find: "", order: "album" });
  });

  it("reads again where the reader is when the library is rebuilt", async () => {
    const { list, from, rebuild } = rig();
    await list.show("one", "", "title");
    await list.need(710);
    from();
    rebuild();
    const turned = list.show("two", "", "title");
    expect(list.at(710)?.id).toBe("1:title::710");
    await turned;
    expect(from()).toEqual([0, 700]);
    expect(list.at(710)?.id).toBe("2:title::710");
  });

  it("asks a stretch that failed again when it is needed again", async () => {
    const { list, failing } = rig();
    await list.show("one", "", "title");
    failing(true);
    await expect(list.need(300)).rejects.toThrow("gone");
    failing(false);
    await list.need(300);
    expect(list.at(300)?.id).toBe("1:title::300");
  });

  it("tells every row waiting on a stretch that its read failed, so any still in view asks again", async () => {
    const { list, from, failing } = rig();
    await list.show("one", "", "title");
    from();
    failing(true);
    const rows = await Promise.allSettled([list.need(300), list.need(301), list.need(399)]);
    expect(rows.map((r) => r.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(from()).toEqual([300]);
  });

  it("has a stretch asked for while the library is rebuilt, though its answer comes after", async () => {
    const { list, rebuild, answerAfter } = rig();
    await list.show("one", "", "title");
    let turns = (): void => {};
    let comes = (): void => {};
    rebuild();
    answerAfter(new Promise((r) => (turns = r)));
    const turned = list.show("two", "", "title");
    answerAfter(new Promise((r) => (comes = r)));
    const row = list.need(300);
    answerAfter(Promise.resolve());
    turns();
    await turned;
    expect(list.at(300)).toBeNull();
    comes();
    await row;
    expect(list.at(300)?.id).toBe("2:title::300");
  });
});
