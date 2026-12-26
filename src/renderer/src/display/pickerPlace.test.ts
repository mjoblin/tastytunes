import { describe, expect, it } from "vitest";
import { LIST_PX, listShift } from "./pickerPlace";

describe("a picker's list on a second screen", () => {
  it("hangs from its pill's edge where there is the room", () => {
    expect(listShift("left", { left: 420, right: 510 }, 1180)).toBe(0);
    expect(listShift("right", { left: 300, right: 374 }, 390)).toBe(0);
  });

  it("stays whole on a phone held upright, from a pill far along its row", () => {
    // Radio's Decade, third in its row
    for (const width of [360, 390, 430]) {
      const pill = { left: 234, right: 330 };
      const left = pill.left + listShift("left", pill, width);
      expect(left).toBeGreaterThanOrEqual(12);
      expect(left + LIST_PX).toBeLessThanOrEqual(width - 12);
    }
  });

  it("stays whole from a pill at the left whose list hangs from its right", () => {
    expect(60 - LIST_PX + listShift("right", { left: 16, right: 60 }, 390)).toBe(12);
  });
});
