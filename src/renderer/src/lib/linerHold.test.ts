import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS, type MediaNode } from "@shared/model";
import type { ZonePlayState } from "@shared/smoip";
import { heldUnlessPlaying, sameHold } from "./linerHold";
import type { MediaRef } from "./mediaRef";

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

  it("are one track by its names, whichever row it was opened from", () => {
    const track = (title: string, over = {}) => ({
      track: { title, artist: "Isola", album: "Slow", serverUdn: null, ...over } as MediaRef,
    });
    expect(sameHold(track("One"), track("one", { serverUdn: "u" }))).toBe(true);
    expect(sameHold(track("One"), track("Two"))).toBe(false);
    expect(sameHold(track("One"), track("One", { album: "Live" }))).toBe(false);
    expect(sameHold(track("One"), { artist: "Isola" })).toBe(false);
    expect(sameHold(album("a"), track("One"))).toBe(false);
  });
});

const plays = (metadata: object): ZonePlayState =>
  ({ state: "play", queue_id: 1, metadata: { duration: 100, ...metadata } }) as ZonePlayState;
const isola = plays({ title: "One", artist: "Isola", album: "Slow" });

describe("an artist opened", () => {
  it("is followed when they are who is playing, however their name is written", () => {
    expect(heldUnlessPlaying({ artist: "isola" }, [isola, null])).toBeNull();
    expect(heldUnlessPlaying(null, [isola, null])).toBeNull();
  });

  it("is held when it is another, when nothing plays, on a station, and by their id", () => {
    const held = { artist: "Isola" };
    const other = plays({ title: "One", artist: "Saltmarsh" });
    const station = plays({ title: "Isola - One", artist: "Isola", station: "Harbour FM" });
    for (const now of [other, station, null])
      expect(heldUnlessPlaying(held, [now, null])).toBe(held);
    const byId = { artist: "Isola", mbid: "1" };
    expect(heldUnlessPlaying(byId, [isola, null])).toBe(byId);
    // an album and a track are weighed with their copies, on the screen itself
    expect(heldUnlessPlaying(album("a"), [isola, null])).toEqual(album("a"));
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
      playState: null,
    }),
  );

  it("follows the artist playing, on their tab, and a song by them later moves no page", () => {
    at().openLinerNotes({ artist: "Isola" });
    expect([at().linerTab, at().linerHold]).toEqual(["artist", { artist: "Isola" }]);
    useStore.setState({ playState: isola });
    expect(at().linerHold).toEqual({ artist: "Isola" });
    at().setScreen("library");
    at().openLinerNotes({ artist: "Isola" });
    expect([at().linerTab, at().linerHold]).toEqual(["artist", null]);
  });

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

  it("goes to what's playing on the tab being read, Back returning to what was held", () => {
    at().openLinerNotes(null);
    for (const [hold, tab] of [
      [{ artist: "Saltmarsh" }, "artist"],
      [album("a"), "album"],
    ] as const) {
      at().setLinerHold(hold);
      expect([at().linerTab, at().linerHold]).toEqual([tab, hold]);
      at().setLinerHold(null);
      expect([at().linerTab, at().linerHold]).toEqual([tab, null]);
      expect(at().navBackStack.at(-1)?.liner).toEqual({ tab, hold });
    }
    at().setLinerHold({ artist: "Saltmarsh" });
    at().setLinerTab("gallery");
    at().setLinerHold(null);
    expect(at().linerTab).toBe("gallery");
  });

  it("opens where it was left when opened for nothing in particular, and keeps the tab being read", () => {
    useStore.setState({ settings: { ...DEFAULT_SETTINGS, linerTab: "album" } });
    at().setScreen("liner-notes");
    expect([at().linerTab, at().linerHold]).toEqual(["album", null]);
    at().openLinerNotes({ artist: "Saltmarsh" });
    at().setScreen("liner-notes");
    expect([at().linerTab, at().linerHold]).toEqual(["artist", null]);
    expect(at().navBackStack.at(-1)?.liner).toEqual({
      tab: "artist",
      hold: { artist: "Saltmarsh" },
    });
    const before = steps();
    at().setScreen("liner-notes");
    expect(steps()).toEqual(before);
  });

  it("opens on what was looked up when it was left there, until asked for while it shows", () => {
    for (const [hold, tab] of [
      [{ artist: "Saltmarsh" }, "artist"],
      [album("a"), "album"],
    ] as const) {
      at().openLinerNotes(hold);
      at().setScreen("queue");
      at().setScreen("liner-notes");
      expect([at().linerTab, at().linerHold]).toEqual([tab, hold]);
    }
    // on the tab turned to there, and left by Back as by a screen's letter
    at().setLinerTab("gallery");
    at().setScreen("queue");
    at().setScreen("liner-notes");
    expect([at().linerTab, at().linerHold]).toEqual(["gallery", album("a")]);
    at().goBack();
    at().setScreen("liner-notes");
    expect(at().linerHold).toEqual(album("a"));
    at().setScreen("liner-notes");
    expect(at().linerHold).toBeNull();
    at().setScreen("queue");
    at().setScreen("liner-notes");
    expect(at().linerHold).toBeNull();
  });

  it("follows an artist it was left on who has begun to play, on the tab it was left on", () => {
    at().openLinerNotes({ artist: "Isola" });
    at().setScreen("queue");
    useStore.setState({ playState: isola });
    at().setScreen("liner-notes");
    expect([at().linerTab, at().linerHold]).toEqual(["artist", null]);
  });

  it("opens on what plays once the streamer has slept and woken, one being read left alone", () => {
    const power = (on: string): void => useStore.setState({ systemPower: { power: on } });
    power("ON");
    at().openLinerNotes({ artist: "Saltmarsh" });
    power("NETWORK");
    power("ON");
    expect(at().linerHold).toEqual({ artist: "Saltmarsh" });
    at().setScreen("queue");
    power("NETWORK");
    expect(at().linerHold).toEqual({ artist: "Saltmarsh" });
    power("ON");
    expect(at().linerHold).toBeNull();
  });

  it("opens on the thing's own tab when opened for one, and on Track beside the playing track", () => {
    useStore.setState({ settings: { ...DEFAULT_SETTINGS, linerTab: "album" } });
    at().openLinerNotes({ artist: "Saltmarsh" });
    expect(at().linerTab).toBe("artist");
    at().setScreen("library");
    at().openLinerNotes(null);
    expect(at().linerTab).toBe("track");
  });

  it("takes no step to what it already shows", () => {
    at().openLinerNotes(album("a"));
    at().openLinerNotes(album("a"));
    expect(steps()).toEqual([["library", null]]);
  });
});
