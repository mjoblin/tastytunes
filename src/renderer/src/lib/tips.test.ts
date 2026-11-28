import { describe, expect, it } from "vitest";
import { TIP_GROUPS, TIP_ROTATION, TIPS, tipAt } from "./tips";

describe("the tips", () => {
  it("are each listed once, under a heading the Tips window draws", () => {
    const ids = TIPS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const groups = new Set(TIP_GROUPS.map((g) => g.id));
    expect(TIPS.every((t) => groups.has(t.group))).toBe(true);
    expect(TIP_GROUPS.every((g) => TIPS.some((t) => t.group === g.id))).toBe(true);
  });

  it("rotate through every line but the one Now Playing's own note says, opening with the shortcuts and the palette", () => {
    expect(TIP_ROTATION.map((t) => t.id)).toEqual(
      TIPS.filter((t) => t.id !== "display-mode").map((t) => t.id),
    );
    expect(TIP_ROTATION.slice(0, 2).map((t) => t.id)).toEqual(["shortcuts", "palette"]);
  });

  it("take their place in the turn from any saved count", () => {
    const n = TIP_ROTATION.length;
    expect(tipAt(0)).toBe(0);
    expect(tipAt(1)).toBe(1);
    expect(tipAt(n)).toBe(0);
    expect(tipAt(n + 3)).toBe(3);
    expect(tipAt(-1)).toBe(n - 1);
    expect(tipAt(2.7)).toBe(2);
    expect(tipAt(Number.NaN)).toBe(0);
  });
});
