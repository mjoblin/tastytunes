import { createElement, type KeyboardEvent, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The seek bar of a page showing Display, from the keyboard. No DOM here: the bar is called inside
// a string render, and its slider's own key handler is taken from what it draws.
vi.mock("./waveformAnalysis", async (actual) => ({
  ...(await actual<typeof import("./waveformAnalysis")>()),
  usePeaks: () => null,
  usePlayingFileRef: () => null,
}));
let byTab = true;
vi.stubGlobal("window", globalThis);
vi.stubGlobal("document", { documentElement: { hasAttribute: () => byTab } });
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });

type SliderProps = { tabIndex: number; onKeyDown(e: Partial<KeyboardEvent>): void };
/** Each bar's own play, half way through: a seek's hold is the track's it was made in. */
let play = 0;

async function bar(live: boolean) {
  const { useStore } = await import("@/store");
  const { PageSeekBar } = await import("./Waveform");
  const at = (playState: object): void => {
    Object.assign(useStore.getInitialState(), { playState, playhead: { secs: 100, at: 0 } });
    useStore.setState({ playState } as never);
  };
  at({ state: "pause", queue_id: ++play, metadata: { title: "Alone", duration: 200 } });
  const seeks: number[] = [];
  const onSeek = (secs: number): Promise<boolean> => {
    seeks.push(secs);
    return Promise.resolve(true);
  };
  let slider: SliderProps | null = null;
  const find = (node: ReactNode): void => {
    if (Array.isArray(node)) return node.forEach(find);
    const props = (node as ReactElement<SliderProps & { role?: string; children?: ReactNode }>)
      ?.props;
    if (props?.role === "slider") slider = props;
    else if (props?.children) find(props.children);
  };
  renderToString(
    createElement(() => {
      const drawn = PageSeekBar({ live, onSeek });
      find(drawn);
      return drawn;
    }),
  );
  const press = (key: string): boolean => {
    let used = false;
    slider!.onKeyDown({ key, preventDefault: () => (used = true) });
    return used;
  };
  return { slider: slider!, seeks, press, at };
}

beforeEach(() => {
  byTab = true;
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe("the page's seek bar from the keyboard", () => {
  it("is reached by Tab while its buttons show", async () => {
    expect((await bar(true)).slider.tabIndex).toBe(0);
    expect((await bar(false)).slider.tabIndex).toBe(-1);
  });

  it("sends one seek once the keys rest, however many presses", async () => {
    const b = await bar(true);
    expect(b.press("ArrowRight")).toBe(true);
    vi.advanceTimersByTime(200);
    expect(b.press("ArrowRight")).toBe(true);
    vi.advanceTimersByTime(300);
    expect(b.seeks).toEqual([]);
    vi.advanceTimersByTime(500);
    expect(b.seeks).toHaveLength(1);
  });

  it("moves by the window's own steps from where the track is, and to its start with Home", async () => {
    for (const [key, secs] of [
      ["ArrowRight", 104],
      ["PageDown", 80],
      ["Home", 0],
    ] as const) {
      const b = await bar(true);
      b.press(key);
      vi.advanceTimersByTime(500);
      expect(b.seeks).toHaveLength(1);
      expect(b.seeks[0]).toBeCloseTo(secs);
    }
  });

  it("sends nothing into a track that came on meanwhile", async () => {
    const b = await bar(true);
    b.press("ArrowRight");
    b.at({ state: "pause", queue_id: ++play, metadata: { title: "Next", duration: 200 } });
    vi.advanceTimersByTime(500);
    expect(b.seeks).toEqual([]);
  });

  it("leaves the page its own keys: after a click, away with the buttons, and any other key", async () => {
    const b = await bar(true);
    expect(b.press("Enter")).toBe(false);
    byTab = false;
    expect(b.press("ArrowRight")).toBe(false);
    byTab = true;
    expect((await bar(false)).press("ArrowRight")).toBe(false);
    vi.advanceTimersByTime(500);
    expect(b.seeks).toEqual([]);
  });
});
