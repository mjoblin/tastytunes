import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The key handler itself: the hook's one effect run as it is called, over a window that only keeps
// its listeners.
const h = vi.hoisted(() => ({
  on: new Map<string, (e: unknown) => void>(),
  sent: [] as Record<string, unknown>[],
  mini: 0,
}));
class El {
  matches(): boolean {
    return false;
  }
}
vi.stubGlobal("Element", El);
vi.stubGlobal("HTMLElement", El);
vi.stubGlobal("window", {
  addEventListener: (type: string, fn: (e: unknown) => void) => h.on.set(type, fn),
  removeEventListener: (type: string) => h.on.delete(type),
});
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  useEffect: (run: () => void) => run(),
}));
vi.mock("@/api", () => ({
  tt: {
    command: (c: Record<string, unknown>) => {
      h.sent.push(c);
      return Promise.resolve();
    },
    toggleMini: () => {
      h.mini++;
      return Promise.resolve();
    },
  },
}));

import type { PushMessage } from "@shared/ipc";
import { useStore } from "@/store";
import { useShortcuts } from "./useShortcuts";

const press = (key: string, more: Record<string, boolean> = {}): void =>
  h.on.get("keydown")!({
    key,
    repeat: false,
    target: new El(),
    preventDefault: () => {},
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...more,
  });

beforeEach(() => {
  vi.useFakeTimers();
  h.sent.length = 0;
  useStore.setState({
    connection: { phase: "connected", host: "10.0.0.5" },
    paletteOpen: false,
    screen: "now-playing",
  });
  useShortcuts();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("J and L", () => {
  const position = (secs: number): void =>
    useStore
      .getState()
      .applyPush({ kind: "position", data: { position: secs } } as unknown as PushMessage);

  it("add up when pressed again before the streamer has answered, its position of 0 included", () => {
    position(130);
    press("l");
    press("l");
    position(0);
    press("l");
    press("j");
    expect(h.sent.map((c) => c.positionSecs)).toEqual([140, 150, 160, 150]);
    // answered and playing on: the next press steps from where the track is
    vi.advanceTimersByTime(5000);
    position(155);
    press("l");
    expect(h.sent.at(-1)).toEqual({ type: "seek", positionSecs: 165 });
  });
});

describe("the command palette open", () => {
  it("leaves the music and the screen alone when a key comes without the focus in its box", () => {
    useStore.setState({ paletteOpen: true });
    for (const key of ["ArrowDown", "ArrowRight", " ", "m", "l", "q", "1"]) press(key);
    expect(h.sent).toEqual([]);
    expect(useStore.getState().screen).toBe("now-playing");
    // Escape still closes it, and the keys are the room's again
    press("Escape");
    expect(useStore.getState().paletteOpen).toBe(false);
    press("m");
    expect(h.sent).toEqual([{ type: "setMute", mute: true }]);
  });
});

describe("the mini player's key", () => {
  const chord = { metaKey: true, shiftKey: true };
  beforeEach(() => (h.mini = 0));
  it("opens or closes it once a press, and mutes nothing", () => {
    press("M", chord);
    press("m", { ctrlKey: true, shiftKey: true });
    press("M", { ...chord, repeat: true });
    expect(h.mini).toBe(2);
    expect(h.sent).toEqual([]);
  });
  it("leaves M alone to mute, and the mini player's own window has the key too", () => {
    press("m");
    expect(h.mini).toBe(0);
    useShortcuts({ transportOnly: true });
    press("M", chord);
    expect(h.mini).toBe(1);
  });
});

describe("⌘F", () => {
  const field = { focused: 0, selected: 0 };
  const input = { focus: () => field.focused++, select: () => field.selected++ };
  beforeEach(() => {
    vi.stubGlobal("document", {
      querySelector: (sel: string) => (sel === "[data-filter-input]" ? input : null),
    });
    Object.assign(field, { focused: 0, selected: 0 });
  });

  it("goes to Liner Notes' find on Liner Notes, and to Search with Shift or from elsewhere", () => {
    useStore.setState({ screen: "liner-notes" });
    press("f", { metaKey: true });
    expect([useStore.getState().screen, field]).toEqual([
      "liner-notes",
      { focused: 1, selected: 1 },
    ]);
    press("f", { metaKey: true, shiftKey: true });
    expect([useStore.getState().screen, field.focused]).toEqual(["search", 1]);
    useStore.setState({ screen: "queue" });
    press("f", { metaKey: true });
    expect([useStore.getState().screen, field.focused]).toEqual(["search", 1]);
  });
});
