import { describe, expect, it } from "vitest";
import type { Presets } from "@shared/smoip";
import { type PresetBank, reorderPresets, reorderSteps } from "./presetReorder";
import { slotsAfterMove } from "./presetSlots";

const FILLED = { 1: "A", 2: "B", 3: "C", 5: "D", 9: "E" };

/** A streamer whose move erases whatever is in the slot it goes to. `fails` refuses the nth request,
 *  or makes it and loses the answer. */
function streamer(
  names: Record<number, string>,
  { max = 12, fails }: { max?: number; fails?: { at: number; landed: boolean } } = {},
): PresetBank & { slots: Map<number, string>; asked: string[]; erased: string[] } {
  const slots = new Map(Object.entries(names).map(([id, name]) => [Number(id), name]));
  const asked: string[] = [];
  const erased: string[] = [];
  return {
    slots,
    asked,
    erased,
    list: () =>
      Promise.resolve({
        max_presets: max,
        presets: [...slots].map(([id, name]) => ({ id, name })).toSorted((a, b) => a.id - b.id),
      } as Presets),
    move: (from, to) => {
      asked.push(`${from}>${to}`);
      const failing = fails?.at === asked.length;
      if (!failing || fails.landed) {
        if (!slots.has(from)) throw new Error(`nothing in ${from}`);
        if (slots.has(to)) erased.push(slots.get(to)!);
        slots.set(to, slots.get(from)!);
        slots.delete(from);
      }
      return failing ? Promise.reject(new Error("no answer")) : Promise.resolve();
    },
  };
}
const stands = (s: { slots: Map<number, string> }): string[] =>
  [...s.slots].map(([id, name]) => `${id}${name}`).toSorted();
const ids = Object.keys(FILLED).map(Number);
const pairs = ids.flatMap((from) => ids.filter((to) => to !== from).map((to) => [from, to]));

describe("a preset moved to another's place", () => {
  it("erases none, whichever two they are, and leaves each where the list shows it", async () => {
    for (const [from, to] of pairs) {
      const s = streamer(FILLED);
      const before = (await s.list())!.presets!;
      await reorderPresets(s, from, to, before);
      const seats = slotsAfterMove(before, from, to);
      const want = before.map((p) => `${seats.get(p.id!) ?? p.id}${p.name}`).toSorted();
      expect([s.erased, stands(s)], `${from} to ${to}`).toEqual([[], want]);
    }
  });

  it("goes by the spare slot, each step into the one just emptied", () => {
    const presets = ids.map((id) => ({ id, name: "" }));
    const steps = (from: number, to: number): string =>
      reorderSteps(presets, from, to, 12)
        .map((s) => s.join(">"))
        .join(" ");
    expect(steps(1, 5)).toBe("1>12 2>1 3>2 5>3 12>5");
    expect(steps(9, 5)).toBe("9>12 5>9 12>5");
    expect(steps(1, 4)).toBe("");
  });

  it("never by a slot the app has just filled and the streamer doesn't list yet", async () => {
    const s = streamer(FILLED);
    await reorderPresets(s, 1, 2, [...(await s.list())!.presets!, { id: 12, name: "New" }]);
    expect(s.asked).toEqual(["1>11", "2>1", "11>2"]);
  });

  it("asks nothing with every slot filled, or with nothing in either slot", async () => {
    const full = streamer({ 1: "A", 2: "B", 3: "C" }, { max: 3 });
    await expect(reorderPresets(full, 1, 3, [])).rejects.toThrow("Every preset slot is filled");
    const gone = streamer(FILLED);
    await expect(reorderPresets(gone, 1, 4, [])).rejects.toThrow("have changed");
    await expect(reorderPresets(gone, 4, 1, [])).rejects.toThrow("have changed");
    expect([full.asked, gone.asked]).toEqual([[], []]);
  });

  it("is put back as it was when any step fails, landed or not", async () => {
    for (const landed of [false, true])
      for (let at = 1; at <= 5; at++) {
        const s = streamer(FILLED, { fails: { at, landed } });
        await expect(reorderPresets(s, 1, 5, [])).rejects.toThrow("no answer");
        const want = stands(streamer(FILLED));
        expect([s.erased, stands(s)], `step ${at}, landed ${landed}`).toEqual([[], want]);
      }
  });
});
