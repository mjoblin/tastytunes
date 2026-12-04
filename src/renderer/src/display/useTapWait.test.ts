import { describe, expect, it } from "vitest";
import { waitingAfter } from "./useTapWait";

describe("a tap's wait once its answer comes", () => {
  it("ends on its own refusal, never a later tap's, and stands on a done", () => {
    expect(waitingAfter(3, 3, false)).toBeNull();
    // the first preset refused while the second is on its way: the second waits on
    expect(waitingAfter(4, 3, false)).toBe(4);
    expect(waitingAfter(3, 3, true)).toBe(3);
    expect(waitingAfter(null, 3, false)).toBeNull();
    // a station's tap is its own object, told apart by itself
    const first = { id: "a", name: "Harbour FM" };
    const second = { id: "b", name: "Night Signal" };
    expect(waitingAfter(second, first, false)).toBe(second);
  });
});
