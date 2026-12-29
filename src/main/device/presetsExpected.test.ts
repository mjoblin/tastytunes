import { describe, expect, it } from "vitest";
import type { PresetItem, Presets } from "@shared/smoip";
import { EDIT_STANDS_MS, PresetsExpected } from "./presetsExpected";

const preset = (id: number, name: string): PresetItem => ({
  id,
  name,
  type: "UPnP",
  class: "stream.media.upnp",
  state: "OK",
  is_playing: false,
  art_url: `http://nas/${name}.jpg`,
  airable_radio_id: null,
});
const list = (...names: Array<string | null>): Presets => ({
  start: 1,
  end: 99,
  max_presets: 99,
  presettable: true,
  presets: names.flatMap((n, i) => (n == null ? [] : [preset(i + 1, n)])),
});
const read = (p: Presets): string[] => (p.presets ?? []).map((x) => `${x.id}:${x.name}`);

describe("the app's preset edits over the streamer's late list", () => {
  it("re-seats a moved preset, and those between, until the list shows it", () => {
    const e = new PresetsExpected();
    const before = list("A", "B", "C", "D");
    e.moved(before.presets!, 1, 3);
    const after = e.over(before);
    expect(read(after)).toEqual(["1:B", "2:C", "3:A", "4:D"]);
    // its picture goes with it
    expect(after.presets![2].art_url).toBe("http://nas/A.jpg");
    expect(e.waiting).toBe(true);
    expect(read(e.over(list("B", "C", "A", "D")))).toEqual(["1:B", "2:C", "3:A", "4:D"]);
    expect(e.waiting).toBe(false);
  });

  it("holds a second edit on top of the first, whichever of them the list shows", () => {
    const start = list("A", "B", "C");
    const both = (): PresetsExpected => {
      const e = new PresetsExpected();
      e.moved(start.presets!, 1, 3);
      e.moved(e.over(start).presets!, 1, 2);
      return e;
    };
    const want = ["1:C", "2:B", "3:A"];
    for (const now of [start, list("B", "C", "A"), list("C", "B", "A")])
      expect(read(both().over(now))).toEqual(want);
    // a move and its undo: the list as it was, at either moment
    const undone = new PresetsExpected();
    undone.moved(start.presets!, 1, 3);
    undone.moved(undone.over(start).presets!, 3, 1);
    expect(read(undone.over(list("B", "C", "A")))).toEqual(["1:A", "2:B", "3:C"]);
    expect(read(undone.over(start))).toEqual(["1:A", "2:B", "3:C"]);
  });

  it("keeps a slot just saved to from reading as free, and its name out of the list till it is known", () => {
    const e = new PresetsExpected();
    e.saved(list("A").presets!, 2);
    expect(e.over(list("A")).taken).toEqual([2]);
    expect(read(e.over(list("A")))).toEqual(["1:A"]);
    expect(e.over(list("A", "New")).taken).toBeUndefined();
    expect(e.waiting).toBe(false);
  });

  it("shows a rename and a delete at once, and lets a refused one go", () => {
    const e = new PresetsExpected();
    e.renamed(list("A", "B").presets!, 1, "Evening");
    const back = e.deleted(list("A", "B").presets!, 2);
    expect(read(e.over(list("A", "B")))).toEqual(["1:Evening"]);
    back();
    expect(read(e.over(list("A", "B")))).toEqual(["1:Evening", "2:B"]);
  });

  it("gives way to another app's change, and to a list still unchanged after its time", () => {
    const e = new PresetsExpected();
    e.renamed(list("A").presets!, 1, "Evening");
    expect(read(e.over(list("Theirs")))).toEqual(["1:Theirs"]);
    e.renamed(list("A").presets!, 1, "Evening");
    expect(read(e.over(list("A"), Date.now() + EDIT_STANDS_MS + 1))).toEqual(["1:A"]);
    expect(e.waiting).toBe(false);
  });
});
