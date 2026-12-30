import { beforeEach, describe, expect, it, vi } from "vitest";
import { NOTES_UNANSWERED } from "@shared/model";
import { NOTES_RETRY_MS } from "./notesRetry";

const albumArt = vi.fn<(artist: string, album: string) => Promise<unknown>>();
const held = vi.fn<(artist: string, album: string) => Promise<unknown>>();
vi.mock("@/api", () => ({
  tt: {
    albumArt: (a: string, b: string) => albumArt(a, b),
    albumArtHeld: (a: string, b: string) => held(a, b),
  },
}));
const { DWELL_MS, hearCover } = await import("./artFallback");

const flush = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};
/** Long enough on screen to be looked up online. */
const stay = async (): Promise<void> => {
  await flush();
  await vi.advanceTimersByTimeAsync(DWELL_MS);
};

describe("a missing cover looked up", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    albumArt.mockReset();
    held.mockReset().mockResolvedValue(NOTES_UNANSWERED);
  });

  it("is asked again while it is drawn when it went unanswered, never taken for a none", async () => {
    albumArt
      .mockResolvedValueOnce(NOTES_UNANSWERED)
      .mockResolvedValueOnce("data:image/png;base64,A");
    const heard: (string | null)[] = [];
    hearCover("A", "Unanswered once", null, (u) => heard.push(u));
    await stay();
    expect(heard).toEqual([]);
    await vi.advanceTimersByTimeAsync(NOTES_RETRY_MS[0]);
    expect(heard).toEqual(["data:image/png;base64,A"]);
  });

  it("is asked for by the next to draw it once the first gave up", async () => {
    albumArt.mockResolvedValue(NOTES_UNANSWERED);
    const gone = hearCover("A", "Never answered", null, () => {});
    await stay();
    gone();
    expect(albumArt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(NOTES_RETRY_MS[0]);
    expect(albumArt).toHaveBeenCalledTimes(1);
    albumArt.mockResolvedValue("data:image/png;base64,B");
    const heard: (string | null)[] = [];
    hearCover("A", "Never answered", null, (u) => heard.push(u));
    await stay();
    expect(heard).toEqual(["data:image/png;base64,B"]);
  });

  it("waits for no turn when the app has it, however many are being looked up", async () => {
    const ends: Array<() => void> = [];
    albumArt.mockImplementation(() => new Promise((r) => ends.push(() => r(null))));
    const gone = Array.from({ length: 12 }, (_, i) => hearCover("Slow", `${i}`, null, () => {}));
    await stay();
    held.mockResolvedValue("data:image/png;base64,C");
    const heard: (string | null)[] = [];
    hearCover("A", "In another library", null, (u) => heard.push(u));
    await flush();
    expect(heard).toEqual(["data:image/png;base64,C"]);
    expect(albumArt.mock.calls.every(([artist]) => artist === "Slow")).toBe(true);
    gone.forEach((leave) => leave());
    ends.forEach((end) => end());
    await flush();
  });

  it("is asked once for every picture of it, and a settled none is kept", async () => {
    albumArt.mockResolvedValue(null);
    const heard: (string | null)[] = [];
    for (let i = 0; i < 3; i++) hearCover("A", "Has none", null, (u) => heard.push(u));
    await stay();
    hearCover("A", "Has none", null, (u) => heard.push(u));
    expect(heard).toEqual([null, null, null, null]);
    expect(albumArt).toHaveBeenCalledTimes(1);
  });

  it("asks nothing online for one that only passed by, and what the app has at once", async () => {
    albumArt.mockResolvedValue("data:image/png;base64,D");
    const passed = hearCover("A", "Scrolled past", null, () => {});
    await flush();
    await vi.advanceTimersByTimeAsync(DWELL_MS - 1);
    passed();
    await stay();
    expect(albumArt).not.toHaveBeenCalled();
    held.mockResolvedValue("data:image/png;base64,E");
    const heard: (string | null)[] = [];
    hearCover("A", "Held", null, (u) => heard.push(u));
    await flush();
    expect(heard).toEqual(["data:image/png;base64,E"]);
  });

  it("looks up every album of a full grid, and none that was scrolled past before its turn", async () => {
    const ends: Array<() => void> = [];
    albumArt.mockImplementation(() => new Promise((r) => ends.push(() => r(null))));
    const gone = Array.from({ length: 35 }, (_, i) => hearCover("Grid", `${i}`, null, () => {}));
    await stay();
    gone.slice(20).forEach((leave) => leave());
    for (let i = 0; i < 40; i++) {
      ends.splice(0).forEach((end) => end());
      await flush();
    }
    expect(albumArt.mock.calls.map(([, album]) => album)).toEqual(
      Array.from({ length: 20 }, (_, i) => `${i}`),
    );
  });
});
