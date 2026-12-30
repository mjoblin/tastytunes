import { describe, expect, it } from "vitest";
import { apart, pinched } from "./pinch";

describe("pinched", () => {
  it("is out once the fingers are a fifth further apart, in once as much closer", () => {
    expect(pinched(100, 120)).toBe("out");
    expect(pinched(120, 100)).toBe("in");
  });

  it("is nothing while two fingers rest or scroll together", () => {
    expect(pinched(100, 100)).toBeNull();
    expect(pinched(100, 115)).toBeNull();
    expect(pinched(100, 90)).toBeNull();
  });

  it("is nothing for fingers with no space between them to measure by", () => {
    expect(pinched(0, 50)).toBeNull();
  });
});

describe("apart", () => {
  it("is the straight line between two fingers", () => {
    expect(apart({ clientX: 0, clientY: 0 }, { clientX: 30, clientY: 40 })).toBe(50);
  });
});
