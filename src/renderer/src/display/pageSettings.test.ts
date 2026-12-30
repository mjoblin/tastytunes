import { afterEach, describe, expect, it, vi } from "vitest";
import type { AppSettings } from "@shared/model";
import { DEFAULT_SETTINGS } from "@shared/model";
import {
  ALL_SCENES_KEYS,
  drawsScenes,
  forgetOwn,
  forThisPage,
  keepLibraryView,
  keepListTab,
  keepSheetBar,
  keepVolumeSide,
  keepOwn,
  keptListTab,
  libraryView,
  listeningAllowedHere,
  ownSettings,
  sheetBarOn,
  volumeSide,
} from "./pageSettings";

const app: AppSettings = { ...DEFAULT_SETTINGS, displayScene: "tide", displayCathodeFlicker: true };

const store = (): Map<string, string> => {
  const m = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
  return m;
};

afterEach(() => {
  vi.unstubAllGlobals();
  drawsScenes(true);
});

describe("the Discography's kinds on a screen", () => {
  it("are the app's until a chip is tapped here, then this screen's, outlasting the app's pushes", () => {
    store();
    expect(forThisPage(app).linerAlbumKinds).toEqual(["studio"]);
    keepOwn({ linerAlbumKinds: ["studio", "live"] });
    // the app's next push carries its own choice; the screen's stands over it
    expect(forThisPage({ ...app, linerAlbumKinds: ["studio"] }).linerAlbumKinds).toEqual([
      "studio",
      "live",
    ]);
  });

  it("is not alone: how the Lineup is laid out here outlasts the app's pushes too", () => {
    store();
    keepOwn({ linerBandChartBy: "instrument" });
    expect(forThisPage({ ...app, linerBandChartBy: "member" }).linerBandChartBy).toBe("instrument");
  });

  it("keeps the tab its Liner Notes was left on, never the window's", () => {
    store();
    expect(forThisPage({ ...app, linerTab: "gallery" }).linerTab).toBe("track");
    keepOwn({ linerTab: "album" });
    expect(forThisPage({ ...app, linerTab: "artist" }).linerTab).toBe("album");
    // the Gallery is no tab here
    keepOwn({ linerTab: "gallery" });
    expect(ownSettings().linerTab).toBe("album");
  });

  it("keeps only real kinds, and isn't among the scenes' settings a screen lets go of", () => {
    store();
    keepOwn({
      linerAlbumKinds: ["studio", "bootleg"] as unknown as AppSettings["linerAlbumKinds"],
    });
    expect(ownSettings().linerAlbumKinds).toBeUndefined();
    keepOwn({ linerAlbumKinds: ["compilation"] });
    forgetOwn(ALL_SCENES_KEYS);
    expect(ownSettings().linerAlbumKinds).toEqual(["compilation"]);
    expect(ALL_SCENES_KEYS).not.toContain("linerAlbumKinds");
  });
});

describe("what a screen keeps for itself", () => {
  it("keeps the tab its list was left on, none until one is chosen, and never one there isn't", () => {
    const m = store();
    expect(keptListTab()).toBeNull();
    keepListTab("presets");
    expect(keptListTab()).toBe("presets");
    keepVolumeSide("left");
    keepOwn({ displayScene: "type" });
    expect(keptListTab()).toBe("presets");
    // read back from the browser: a tab this version doesn't have is dropped
    m.set("tastytunes.display", JSON.stringify({ listTab: "albums" }));
    expect(keptListTab()).toBeNull();
  });

  it("keeps the controls bar off, through a reload and through another setting's change", () => {
    store();
    expect(sheetBarOn()).toBe(true);
    keepSheetBar(false);
    expect(sheetBarOn()).toBe(false);
    keepVolumeSide("left");
    expect(sheetBarOn()).toBe(false);
    keepOwn({ displayScene: "type" });
    expect(sheetBarOn()).toBe(false);
  });

  it("shows the app's until the screen sets its own, and the app's again once let go", () => {
    store();
    expect(forThisPage(app).displayScene).toBe("tide");
    keepOwn({ displayScene: "type", displayCathodeFlicker: false });
    expect(forThisPage(app)).toMatchObject({ displayScene: "type", displayCathodeFlicker: false });
    forgetOwn(ALL_SCENES_KEYS);
    expect(forThisPage(app)).toMatchObject({ displayScene: "type", displayCathodeFlicker: true });
    forgetOwn(["displayScene"]);
    expect(forThisPage(app).displayScene).toBe("tide");
  });

  it("keeps the lyric line for itself, and lets it go with the scenes' settings", () => {
    store();
    keepOwn({ displayLyrics: false });
    expect(forThisPage(app).displayLyrics).toBe(false);
    expect(app.displayLyrics).toBe(true);
    expect(ALL_SCENES_KEYS).toContain("displayLyrics");
    forgetOwn(ALL_SCENES_KEYS);
    expect(forThisPage(app).displayLyrics).toBe(true);
  });

  it("keeps only the display settings, each a value it may have", () => {
    const m = store();
    keepOwn({ theme: "light", lyrics: false, displaySyncMs: 120 });
    expect(ownSettings()).toEqual({ displaySyncMs: 120 });
    m.set(
      "tastytunes.display",
      JSON.stringify({
        displayScene: "nonsense",
        displayFinish: "chrome",
        displaySyncMs: 5e9,
        displayLyrics: "off",
      }),
    );
    expect(ownSettings()).toEqual({});
  });

  it("draws the listening record only where the app allowed this screen, and never past its switches", () => {
    store();
    // not allowed (the first word, before the control line): the record's surfaces are absent
    expect(forThisPage(app).showListeningHistory).toBe(false);
    expect(forThisPage(app).listeningRecord).toBe(false);
    listeningAllowedHere(true);
    try {
      expect(forThisPage(app).showListeningHistory).toBe(true);
      // the owner's switch off stays off
      expect(forThisPage({ ...app, showListeningHistory: false }).showListeningHistory).toBe(false);
    } finally {
      listeningAllowedHere(false);
    }
  });

  it("draws the Sleeve where the browser can't draw a scene", () => {
    store();
    keepOwn({ displayScene: "type" });
    drawsScenes(false);
    expect(forThisPage(app).displayScene).toBe("sleeve");
  });

  it("keeps its choices for the page's life when the browser keeps nothing", () => {
    const deny = (): never => {
      throw new Error("denied");
    };
    vi.stubGlobal("localStorage", { getItem: deny, setItem: deny, removeItem: deny });
    keepOwn({ displayScene: "refrain" });
    expect(forThisPage(app).displayScene).toBe("refrain");
    forgetOwn(["displayScene"]);
    expect(forThisPage(app).displayScene).toBe("tide");
  });
});

describe("the Library on a screen", () => {
  it("shows each view as cards until the screen picks rows, each view its own", () => {
    store();
    expect(libraryView()).toMatchObject({ albumsView: "cards", artistsView: "cards" });
    keepLibraryView({ libraryAlbumsView: "rows" });
    expect(libraryView()).toMatchObject({ albumsView: "rows", artistsView: "cards" });
    // a value a view can't be is dropped, the view back to cards
    keepLibraryView({ libraryArtistsView: "list" as never });
    expect(libraryView().artistsView).toBe("cards");
  });
});

describe("the volume fader's side on a screen", () => {
  it("is the right until this screen picks, then its own pick, and never a side that isn't one", () => {
    const m = store();
    expect(volumeSide()).toBe("right");
    keepVolumeSide("left");
    expect(volumeSide()).toBe("left");
    // a value the screen never wrote stands for nothing
    const kept = [...m.entries()].find(([, v]) => v.includes('"volumeSide"'));
    expect(kept).toBeDefined();
    m.set(kept![0], kept![1].replace('"left"', '"middle"'));
    expect(volumeSide()).toBe("right");
  });

  it("keeps the bottom, the volume in the row as before the fader, as a choice of its own", () => {
    store();
    keepVolumeSide("bottom");
    expect(volumeSide()).toBe("bottom");
    keepVolumeSide("right");
    expect(volumeSide()).toBe("right");
  });
});
