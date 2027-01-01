import { describe, expect, it } from "vitest";
import { isPageSheet, layerAfter, staysOpen } from "./layers";

describe("what is open over the page", () => {
  it("is one layer at a time: opening one closes another, a close leaves another alone", () => {
    expect(layerAfter(null, "list", true)).toBe("list");
    expect(layerAfter("list", "sleep", true)).toBe("sleep");
    expect(layerAfter("panel", "volume", true)).toBe("volume");
    expect(layerAfter("list", "list", false)).toBeNull();
    expect(layerAfter("sleep", "list", false)).toBe("sleep");
    expect(layerAfter(null, "panel", false)).toBeNull();
  });

  it("leaves the list open with nobody there, and lets the small ones go", () => {
    expect(staysOpen("list")).toBe(true);
    expect((["panel", "sleep", "volume", null] as const).some(staysOpen)).toBe(false);
  });

  it("knows the screens over the page from the store's", () => {
    expect(["liner-notes", "library", "radio", "search"].every(isPageSheet)).toBe(true);
    expect(isPageSheet("now-playing")).toBe(false);
    expect(isPageSheet("settings")).toBe(false);
  });
});
