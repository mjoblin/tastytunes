import { expect, it } from "vitest";
import { seenDelivery } from "./menuDelivery";

it("applies each menu click once, two sent while the window loaded included", () => {
  // a click in a window that is up carries no mark, and is always new
  expect([undefined, undefined].map(seenDelivery)).toEqual([false, false]);
  // the two that waited come one after the other, then both again
  expect([4, 5, 4, 5].map(seenDelivery)).toEqual([false, false, true, true]);
  expect(seenDelivery(6)).toBe(false);
});
