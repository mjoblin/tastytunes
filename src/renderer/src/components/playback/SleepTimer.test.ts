import { afterEach, beforeEach, expect, it, vi } from "vitest";

// The button drawn by hand, there being no DOM here: its state kept by call order from one drawing
// to the next, its effects left alone, so no second has ticked by yet.
const h = vi.hoisted(() => ({ cells: [] as unknown[], at: 0 }));
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  useState: (init: unknown) => {
    const i = h.at++;
    if (!(i in h.cells)) h.cells[i] = typeof init === "function" ? (init as () => unknown)() : init;
    return [h.cells[i], () => {}];
  },
  useEffect: () => {},
}));
const state = vi.hoisted((): Record<string, unknown> => ({
  settings: {},
  playState: null,
  nowPlaying: null,
  zoneState: null,
  sleep: null,
}));
vi.mock("@/store", () => ({ useStore: (read: (s: unknown) => unknown) => read(state) }));
vi.mock("@/api", () => ({ tt: {} }));

import { SleepTimer } from "./SleepTimer";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** What the button says of the timer. */
const said = (): unknown => {
  h.at = 0;
  const [button] = (SleepTimer().props as { children: { props: Record<string, unknown> }[] })
    .children;
  return button.props["data-tip"];
};

it("a sleep timer counts down from its full time, however long the button has been there", () => {
  expect(said()).toBe("Sleep timer");
  vi.advanceTimersByTime(3 * 3600_000);
  state.sleep = { action: "pause", minutes: 15, firesAt: Date.now() + 15 * 60_000 };
  expect(said()).toBe("Pause in 15:00");
  vi.advanceTimersByTime(60_000);
  expect(said()).toBe("Pause in 14:00");
});
