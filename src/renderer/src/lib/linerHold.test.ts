import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaNode } from "@shared/model";
import { sameHold } from "./linerHold";

vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { useStore } = await import("@/store");

const album = (id: string) => ({ album: { id, title: id } as MediaNode });
const at = () => useStore.getState();
const steps = () => at().navBackStack.map((e) => [e.screen, e.liner?.tab ?? null]);

describe("two holds of Liner Notes", () => {
  it("are one subject for the same album or artist, and for the music followed", () => {
    expect(sameHold(null, null)).toBe(true);
    expect(sameHold(album("a"), album("a"))).toBe(true);
    expect(sameHold({ artist: "Isola" }, { artist: "Isola" })).toBe(true);
    expect(sameHold(album("a"), album("b"))).toBe(false);
    expect(sameHold(album("a"), null)).toBe(false);
    expect(sameHold({ artist: "Isola" }, { artist: "Isola", mbid: "1" })).toBe(false);
  });
});

describe("opening Liner Notes, and Back", () => {
  beforeEach(() =>
    useStore.setState({
      screen: "library",
      linerHold: null,
      linerTab: "track",
      navBackStack: [],
      navForwardStack: [],
    }),
  );

  it("steps from another screen, and Back returns there", () => {
    at().openLinerNotes(null, "album");
    expect([at().screen, at().linerTab, at().linerHold]).toEqual(["liner-notes", "album", null]);
    expect(steps()).toEqual([["library", null]]);
  });

  it("steps from what it shows to another album or tab, so Back returns to it", () => {
    at().openLinerNotes(album("a"));
    at().openLinerNotes(null, "album");
    at().openLinerNotes(null, "artist");
    expect(steps()).toEqual([
      ["library", null],
      ["liner-notes", "album"],
      ["liner-notes", "album"],
    ]);
    expect(at().navBackStack[1].liner?.hold).toEqual(album("a"));
  });

  it("takes no step to what it already shows", () => {
    at().openLinerNotes(album("a"));
    at().openLinerNotes(album("a"));
    expect(steps()).toEqual([["library", null]]);
  });
});
