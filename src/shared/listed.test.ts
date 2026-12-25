import { describe, expect, it } from "vitest";
import { listed } from "./listed";

describe("names as a list in words", () => {
  it("joins two with and, more with commas and no serial one", () => {
    expect(listed([])).toBe("");
    expect(listed(["A"])).toBe("A");
    expect(listed(["A", "B"])).toBe("A and B");
    expect(listed(["A", "B", "C"])).toBe("A, B and C");
    expect(listed(["A", "B", "C"], { and: "&" })).toBe("A, B & C");
  });

  it("counts the ones past its most", () => {
    expect(listed(["A", "B", "C"], { max: 3 })).toBe("A, B and C");
    expect(listed(["A", "B", "C", "D"], { max: 3 })).toBe("A, B, C and 1 more");
    expect(listed(["A", "B", "C", "D"], { max: 2 })).toBe("A, B and 2 more");
  });
});
