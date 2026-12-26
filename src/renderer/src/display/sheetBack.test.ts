import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import type { NavEntry } from "@/store";
import type { MediaRef } from "@/lib/mediaRef";
import { backLabel, peekWords } from "./sheetBack";

const album = (id: string, title: string) => ({ id, title }) as MediaNode;
const liner = (hold: NavEntry["liner"]): NavEntry => ({ screen: "liner-notes", liner: hold });

describe("the way back, named", () => {
  it("names another screen, and nothing where back closes the screens", () => {
    const here = { screen: "liner-notes", linerHold: { album: album("a", "Disintegration") } };
    expect(backLabel({ screen: "library" }, here)).toBe("Library");
    expect(backLabel({ screen: "radio" }, here)).toBe("Radio");
    expect(backLabel({ screen: "search" }, here)).toBe("Search");
    expect(backLabel({ screen: "now-playing" }, here)).toBeNull();
    expect(backLabel(undefined, here)).toBeNull();
  });

  it("names the album or the artist Liner Notes held before, and a tab of the same one by the tab", () => {
    const here = { screen: "liner-notes", linerHold: { artist: "The Cure" } };
    expect(
      backLabel(liner({ tab: "album", hold: { album: album("a", "Disintegration") } }), here),
    ).toBe("Disintegration");
    expect(backLabel(liner({ tab: "track", hold: null }), here)).toBe("Now playing");
    const track = { title: "Low Water", artist: "Saltmarsh", album: null } as MediaRef;
    expect(backLabel(liner({ tab: "track", hold: { track } }), here)).toBe("Low Water");
    expect(backLabel(liner({ tab: "gallery", hold: { artist: "The Cure" } }), here)).toBe(
      "Gallery",
    );
  });
});

describe("what a swipe shows of a Liner Notes step", () => {
  it("names the album or the artist, the music followed, and the tab beneath", () => {
    expect(
      peekWords(liner({ tab: "album", hold: { album: album("a", "Disintegration") } })),
    ).toEqual({ name: "Disintegration", tab: "Album", person: false });
    expect(peekWords(liner({ tab: "artist", hold: { artist: "The Cure" } }))).toEqual({
      name: "The Cure",
      tab: "Artist",
      person: true,
    });
    expect(peekWords(liner({ tab: "track", hold: null }))).toEqual({
      name: "Now playing",
      tab: "Track",
      person: false,
    });
  });
});
