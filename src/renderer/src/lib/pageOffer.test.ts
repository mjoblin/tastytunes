import { describe, expect, it } from "vitest";
import { pageOffer } from "./pageOffer";

describe("pageOffer", () => {
  it("offers nothing until the page offers, and nothing once it takes the offer back", () => {
    const o = pageOffer<(n: number) => number>();
    expect(o.current()).toBeNull();
    const double = (n: number): number => n * 2;
    o.offer(double);
    expect(o.current()).toBe(double);
    o.offer(null);
    expect(o.current()).toBeNull();
  });

  it("keeps each offer its own", () => {
    const play = pageOffer<string>();
    const seek = pageOffer<string>();
    play.offer("play");
    expect(seek.current()).toBeNull();
    seek.offer("seek");
    expect(play.current()).toBe("play");
    expect(seek.current()).toBe("seek");
  });
});
