import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LyricsQuery, LyricsResult } from "@shared/model";
import { hookOf } from "@/lib/__fixtures__/hookRuntime";

vi.mock("react", async () => (await import("@/lib/__fixtures__/hookRuntime")).fakeReact);

type Said = Partial<LyricsResult> | null | "unreachable";
interface Ask {
  title: string;
  force: boolean;
  answer(said: Said): void;
  cutOff(): void;
}
const app = vi.hoisted((): { state: Record<string, unknown>; asks: Ask[] } => ({
  state: {},
  asks: [],
}));
vi.mock("@/store", () => ({ useStore: (of: (s: unknown) => unknown) => of(app.state) }));
vi.mock("@/api", () => ({
  tt: {
    fetchLyrics: (q: LyricsQuery, force = false) =>
      new Promise((answer, reject) =>
        app.asks.push({
          title: q.title,
          force,
          answer,
          cutOff: () => reject(new TypeError("Failed to fetch")),
        }),
      ),
  },
}));

import { useLyrics } from "./useLyrics";

const play = (title: string): void => {
  app.state = {
    playState: { state: "play", metadata: { title, artist: "Band", album: "LP", duration: 200 } },
    nowPlaying: null,
    playhead: { secs: 0, at: Date.now() },
  };
};
const timed = (line: string): Said => ({ synced: `[00:00.10]${line}`, plain: line });
const lastAsk = (): Ask => app.asks[app.asks.length - 1];

beforeEach(() => {
  vi.useFakeTimers();
  app.asks = [];
});
afterEach(() => {
  vi.useRealTimers();
});

/** The hook mounted on a song whose lines have come. */
async function onSong(title: string, seen?: (lines: string[]) => void) {
  play(title);
  const draw = hookOf(useLyrics, (l) => seen?.((l.synced ?? []).map((x) => x.text)));
  draw();
  lastAsk().answer(timed(`words of ${title}`));
  await vi.advanceTimersByTimeAsync(0);
  expect(draw().synced?.[0].text).toBe(`words of ${title}`);
  return draw;
}

describe("the playing track's lyrics", () => {
  it("never shows the last track's lines under the next while its own are looked up", async () => {
    const seen: string[] = [];
    const draw = await onSong("One", (lines) => seen.push(...lines));
    play("Two");
    seen.length = 0;
    draw();
    // the names settle, then LRCLIB takes three seconds
    await vi.advanceTimersByTimeAsync(800);
    draw();
    expect(lastAsk().title).toBe("Two");
    await vi.advanceTimersByTimeAsync(3000);
    expect(draw()).toMatchObject({ status: "loading", result: null, synced: null });
    lastAsk().answer(timed("words of Two"));
    await vi.advanceTimersByTimeAsync(0);
    expect(draw().status).toBe("ready");
    expect(new Set(seen)).toEqual(new Set(["words of Two"]));
  });

  it("keeps the lines on screen while they are refreshed, and when nothing answers", async () => {
    const draw = await onSong("One");
    draw().refresh();
    expect(draw()).toMatchObject({ status: "loading", synced: [{ text: "words of One" }] });
    expect(lastAsk().force).toBe(true);
    lastAsk().answer("unreachable");
    await vi.advanceTimersByTimeAsync(0);
    expect(draw().synced?.[0].text).toBe("words of One");
  });

  it("asks again when the question is cut off, as when LRCLIB doesn't answer", async () => {
    play("One");
    const draw = hookOf(useLyrics);
    draw();
    lastAsk().cutOff();
    await vi.advanceTimersByTimeAsync(4900);
    expect(draw().status).toBe("loading");
    expect(app.asks).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    draw();
    expect(app.asks).toHaveLength(2);
    lastAsk().answer(timed("words of One"));
    await vi.advanceTimersByTimeAsync(0);
    expect(draw()).toMatchObject({ status: "ready", synced: [{ text: "words of One" }] });
  });

  it("says nothing answered, never that there are no lyrics, when every try is cut off", async () => {
    play("One");
    const draw = hookOf(useLyrics);
    for (const wait of [5, 15, 45]) {
      draw();
      lastAsk().cutOff();
      await vi.advanceTimersByTimeAsync(wait * 1000);
    }
    draw();
    expect(app.asks).toHaveLength(4);
    lastAsk().cutOff();
    await vi.advanceTimersByTimeAsync(0);
    expect(draw().status).toBe("unreachable");
  });
});
