import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("./control", async (orig) => ({
  ...(await orig<typeof import("./control")>()),
  useControl: () => ({
    state: "allowed",
    volume: { percent: 42, step: null, limit: null, muted: true },
    next: null,
    queue: null,
    presets: null,
    playlists: null,
    wake: null,
    resume: null,
    standby: false,
    sleep: null,
  }),
  // the volume on a line of its own (display/control)
  useVolume: () => ({ percent: 42, step: null, limit: null, muted: true }),
  useVolumeHere: () => true,
}));
const store: Record<string, string> = {};
vi.stubGlobal("window", globalThis);
vi.stubGlobal("document", {
  documentElement: { classList: { contains: () => true, add: () => {}, remove: () => {} } },
  addEventListener: () => {},
  removeEventListener: () => {},
  visibilityState: "visible",
});
vi.stubGlobal("localStorage", {
  getItem: (k: string) => store[k] ?? null,
  setItem: (k: string, v: string) => void (store[k] = v),
  removeItem: (k: string) => void delete store[k],
});
vi.stubGlobal("matchMedia", () => ({
  matches: true,
  addEventListener() {},
  removeEventListener() {},
}));
vi.stubGlobal("addEventListener", () => {});
vi.stubGlobal("screen", { width: 1180, height: 820 });
vi.stubGlobal("innerWidth", 1180);
vi.stubGlobal("innerHeight", 820);
vi.stubGlobal("removeEventListener", () => {});
vi.stubGlobal("location", { href: "http://x/", search: "", hash: "", pathname: "/" });

// THE SCREENS OVER THE PAGE, DRAWN ONCE (0.18.0): the checks and the pins never draw the page. A
// string render of the sheet host (no DOM here: a window stood in, the store's first state set to the
// case, the control line stubbed, since a string render has no server snapshot for it) throws where
// a component would on its first draw. A store selector that loops only on a live page is the lint
// rule store-selector-identity's to hold.
describe("the screens over the page", () => {
  // the first test pays the cold import of the store and the sheet's whole module graph, about 3 s
  // on a CI runner, so the default 5 s left a slow runner no room
  it(
    "draw Liner Notes in front, the Library kept under it, the way back and the controls bar",
    { timeout: 20_000 },
    async () => {
      const { useStore } = await import("@/store");
      const { PageLiner } = await import("./PageLiner");
      const { PageSheetBar } = await import("./PageSheetBar");
      useStore.setState({ screen: "liner-notes", navBackStack: [{ screen: "library" }] } as never);
      // a string render reads the store's first state: this one
      Object.assign(useStore.getInitialState(), {
        screen: "liner-notes",
        navBackStack: [{ screen: "library" }],
      });
      const html = renderToString(
        createElement(PageLiner, { onClose: () => {}, onFail: () => {} }),
      );
      expect(html).toContain("data-page-liner");
      expect(html).toContain('data-sheet-slot="front"');
      expect(html).toContain('data-sheet-slot="hidden"');
      expect(html).toContain("data-page-sheet-back");
      // the controls bar at the foot, the speaker lit for the muted volume
      expect(html).toContain("data-page-sheet-bar");
      expect(html).toContain('data-page-mute="on"');
      expect(renderToString(createElement(PageSheetBar))).toContain("data-page-sheet-bar-volume");
    },
  );

  it("draw what plays at the controls bar's start, its cover, title and artist one way to its album", async () => {
    const { useStore } = await import("@/store");
    const { PageSheetBar } = await import("./PageSheetBar");
    const first = useStore.getInitialState();
    const was = { ...first };
    const drawn = (at: object): string => {
      Object.assign(first, { screen: "library", linerHold: null, linerTab: "track" }, at);
      const html = renderToString(createElement(PageSheetBar));
      Object.assign(first, was);
      return /<button[^>]*data-page-sheet-bar-now.*?<\/button>/.exec(html)?.[0] ?? "";
    };
    const playing = (metadata: object): object => ({ playState: { state: "play", metadata } });
    const track = playing({ title: "Alone", artist: "The Mock Artists", album: "Slow Weather" });
    const off = / disabled=""/;

    const over = drawn(track);
    expect(over).toContain('aria-label="Open Alone in Liner Notes"');
    expect(over).toMatch(/data-media-art.*>Alone<.*>The Mock Artists</);
    expect(over).not.toMatch(off);
    // Liner Notes on another album, or on the playing one's other tab: still a way to it
    const notes = { ...track, screen: "liner-notes" };
    expect(drawn({ ...notes, linerHold: { artist: "Glass Orchard" } })).not.toMatch(off);
    expect(drawn(notes)).not.toMatch(off);
    // there already, or a wired input, which has no notes: nowhere to go, drawn all the same
    expect(drawn({ ...notes, linerTab: "album" })).toMatch(off);
    const tv = drawn(playing({ class: "md.input", title: "TV" }));
    expect(tv).toMatch(off);
    expect(tv).toContain(">TV<");
    // nothing playing, nothing there
    expect(drawn({ playState: null, nowPlaying: null })).toBe("");
  });

  it("draw the phone remote top to bottom: its head, its tiles, the volume's dial and the transport", async () => {
    const { PageTransport } = await import("./PageTransport");
    const layers = {
      layer: null,
      sheet: null,
      any: false,
      arrowsFree: true,
      setLayer: () => {},
      closeLayers: () => {},
      openSheet: () => {},
      closeSheet: () => {},
      closeAll: () => {},
    };
    const html = renderToString(
      createElement(PageTransport, { shown: true, layers, remote: true }),
    );
    expect(html).toContain("data-page-remote-head");
    expect(html).toContain("data-page-remote-tiles");
    expect(html).toContain("data-page-remote-row");
    // the volume a dial to turn in the open space, minus and plus beside it, mute in its gap; no
    // volume row under the buttons while it is drawn
    expect(html).toContain("data-page-remote-dial");
    expect(html).toMatch(/<svg[^>]*role="slider"[^>]*aria-valuenow="42"/);
    expect(html).toContain('data-page-dial-step="down"');
    expect(html).toContain('data-page-dial-step="up"');
    expect(html).toContain('data-page-mute="on"');
    expect(html).not.toContain("data-page-remote-volume");
    // the list's own disc is the tiles' in the remote
    expect(html).not.toContain("data-page-queue-button");
  });

  it("have the remote's tiles in one order, those a screen lacks left out, Search at the end of its row", async () => {
    const { lastSpan, remoteTiles } = await import("./PageRemote");
    const all = { queue: [], presets: [], playlists: [], favorites: [], sources: [], radio: true };
    const tiles = (has: object): string[] => remoteTiles({ ...all, ...has });
    expect(tiles({})).toEqual([
      ...["queue", "library", "liner-notes"],
      ...["presets", "playlists", "favorites"],
      ...["radio", "sources", "search"],
    ]);
    expect(tiles({ sources: null, radio: false })).toEqual([
      ...["queue", "library", "liner-notes"],
      ...["presets", "playlists", "favorites"],
      "search",
    ]);
    // a screen that may only control what plays
    const few = { presets: null, playlists: null, favorites: null, sources: null, radio: false };
    expect(tiles(few)).toEqual(["queue", "library", "liner-notes", "search"]);
    // one left over takes its whole row, two share it, three fill it
    expect([4, 7, 8, 9].map(lastSpan)).toEqual([3, 3, 2, 1]);
  });

  it("have a line for a press the app didn't do, with the controls bar under them or without it", async () => {
    const { useStore } = await import("@/store");
    const { PageLiner } = await import("./PageLiner");
    const first = useStore.getInitialState();
    const was = { ...first };
    const drawn = (screen: string): string => {
      Object.assign(first, { screen, navBackStack: [{ screen: "library" }] });
      const html = renderToString(
        createElement(PageLiner, { onClose: () => {}, onFail: () => {} }),
      );
      Object.assign(first, was);
      return html;
    };
    // one, the front screen's: the Library kept under it has none
    const line = /data-page-sheet-line/g;
    expect(drawn("search").match(line)).toHaveLength(1);
    expect(drawn("liner-notes").match(line)).toHaveLength(1);
    // a phone, with no room for the bar
    const media = globalThis.matchMedia;
    vi.stubGlobal("matchMedia", () => ({ ...media(""), matches: false }));
    const phone = drawn("search");
    vi.stubGlobal("matchMedia", media);
    expect(phone).not.toContain('data-page-sheet-bar="');
    expect(phone.match(line)).toHaveLength(1);
  });

  it("have the queue a tap away: in the bar, else beside the close, dimmed while there is none", async () => {
    const { useStore } = await import("@/store");
    const { PageLiner } = await import("./PageLiner");
    const first = useStore.getInitialState();
    const was = { ...first };
    const drawn = (queue: { open: boolean; has: boolean } | null): string => {
      Object.assign(first, { screen: "search", navBackStack: [] });
      const html = renderToString(
        createElement(PageLiner, {
          queue: queue && { ...queue, onOpen: () => {} },
          onClose: () => {},
          onFail: () => {},
        }),
      );
      Object.assign(first, was);
      return html;
    };
    const button = (html: string): string =>
      /<button[^>]*data-page-sheet-queue-button[^>]*>/.exec(html)?.[0] ?? "";
    const inBar = drawn({ open: false, has: true });
    expect(button(inBar)).toContain('aria-label="Queue"');
    expect(button(inBar)).not.toContain("disabled");
    expect(inBar).not.toContain("data-page-sheet-queue-corner");
    expect(button(drawn({ open: false, has: false }))).toContain("disabled");
    // open, it closes the list, one emptied since too, and the screen under it is out of reach
    const open = drawn({ open: true, has: false });
    expect(button(open)).toContain('aria-label="Close the list"');
    expect(button(open)).not.toContain("disabled");
    expect(open).toMatch(/inert[^>]*>.*data-page-search-field/);
    // none on a screen that may not steer
    expect(button(drawn(null))).toBe("");
    const media = globalThis.matchMedia;
    vi.stubGlobal("matchMedia", () => ({ ...media(""), matches: false }));
    const phone = drawn({ open: false, has: true });
    vi.stubGlobal("matchMedia", media);
    expect(button(phone)).toContain("data-page-sheet-queue-corner");
  });

  it("draw the sleeping screen with its own line for one", async () => {
    const { SleepControls } = await import("./PageTransport");
    const html = renderToString(
      createElement(SleepControls, { heard: true, shown: true, listOpen: false, onList: () => {} }),
    );
    expect(html).toContain("data-page-sleep-line");
  });
});
