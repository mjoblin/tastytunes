import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The key handler itself: the hook's one effect run as it is called, over a window that only keeps
// its listeners.
const h = vi.hoisted(() => ({
  on: new Map<string, (e: unknown) => void>(),
  sent: [] as Record<string, unknown>[],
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
  },
}));

import type { PushMessage } from "@shared/ipc";
import { useStore } from "@/store";
import { useShortcuts } from "./useShortcuts";

const press = (key: string): void =>
  h.on.get("keydown")!({
    key,
    repeat: false,
    target: new El(),
    preventDefault: () => {},
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
  });

beforeEach(() => {
  vi.useFakeTimers();
  h.sent.length = 0;
  useStore.setState({ connection: { phase: "connected", host: "10.0.0.5" } });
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
