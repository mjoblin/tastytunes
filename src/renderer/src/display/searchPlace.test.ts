import { describe, expect, it } from "vitest";
import { SearchPlace } from "./searchPlace";

/** A list as a browser has it: its place held within what it holds, a screen of 600 at a time. */
function listOf(height: number): { height: number; scrollTop: number } {
  let top = 0;
  return {
    height,
    get scrollTop() {
      return top;
    },
    set scrollTop(v: number) {
      top = Math.max(0, Math.min(v, this.height - 600));
    },
  };
}

/** A Search with these words typed, scrolled to 2000 and closed. */
function left(): SearchPlace {
  const place = new SearchPlace();
  place.type("cure");
  place.setOpen("albums", true);
  place.scrolled(2_000);
  return place;
}

describe("where Search was left", () => {
  it("is gone back to as the list fills, what stood open open again", () => {
    const place = left();
    expect([place.query, place.isOpen("albums")]).toEqual(["cure", true]);
    const list = listOf(600);
    place.comeBack();
    for (const height of [600, 1_400, 3_000]) {
      list.height = height;
      place.put(list);
      place.scrolled(list.scrollTop);
    }
    expect(list.scrollTop).toBe(2_000);
    // there: what comes later moves nothing
    list.scrollTop = 1_000;
    place.scrolled(1_000);
    list.height = 4_000;
    place.put(list);
    expect(list.scrollTop).toBe(1_000);
  });

  it("is left for new words, which show what they find from the top, though it was never reached", () => {
    const place = left();
    const list = listOf(1_400);
    place.comeBack();
    place.put(list);
    expect(list.scrollTop).toBe(800);
    place.type("dylan");
    list.scrollTop = 0;
    list.height = 2_800;
    place.put(list);
    expect(list.scrollTop).toBe(0);
    expect(place.isOpen("albums")).toBe(false);
  });

  it("is wherever a finger has moved the list since", () => {
    const place = left();
    const list = listOf(1_400);
    place.comeBack();
    place.put(list);
    place.take();
    list.scrollTop = 300;
    place.scrolled(300);
    list.height = 3_000;
    place.put(list);
    expect(list.scrollTop).toBe(300);
    place.comeBack();
    place.put(list);
    expect(list.scrollTop).toBe(300);
  });

  it("keeps what is open for a space typed after the same words", () => {
    const place = left();
    place.type("cure ");
    expect(place.isOpen("albums")).toBe(true);
  });
});
