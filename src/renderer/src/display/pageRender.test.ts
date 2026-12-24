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

  it("name what plays in the controls bar, the dot with the app's usual room on both sides", async () => {
    const { useStore } = await import("@/store");
    const { FACT_SEP } = await import("@/lib/mediaFacts");
    const { PageSheetBar } = await import("./PageSheetBar");
    const first = useStore.getInitialState();
    const { playState } = first;
    Object.assign(first, {
      playState: { state: "play", metadata: { title: "Alone", artist: "The Mock Artists" } },
    });
    const html = renderToString(createElement(PageSheetBar));
    Object.assign(first, { playState });
    expect(html).toContain(`Alone</span>${FACT_SEP}The Mock Artists`);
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
});
