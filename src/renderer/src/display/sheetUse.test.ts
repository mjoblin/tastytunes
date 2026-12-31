import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SHEET_IDLE_MS, whileTouched } from "./sheetUse";

describe("whether someone is at a screen open over the page", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** A watch under way: what it said, a touch, and its stop. */
  const watch = (): { said: boolean[]; touch(): void; stop(): void; heard(): boolean } => {
    const said: boolean[] = [];
    let touched: (() => void) | null = null;
    const stop = whileTouched(
      (there) => said.push(there),
      (hear) => {
        touched = hear;
        return () => (touched = null);
      },
    );
    return { said, touch: () => touched?.(), stop, heard: () => touched != null };
  };

  it("counts from its opening, then no more, though it stays open", () => {
    const w = watch();
    expect(w.said).toEqual([true]);
    vi.advanceTimersByTime(SHEET_IDLE_MS - 1);
    expect(w.said).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(w.said).toEqual([true, false]);
  });

  it("counts for as long as it is asked to", () => {
    const said: boolean[] = [];
    const stop = whileTouched(
      (there) => said.push(there),
      () => () => {},
      60_000,
    );
    vi.advanceTimersByTime(59_999);
    expect(said).toEqual([true]);
    vi.advanceTimersByTime(1);
    expect(said).toEqual([true, false]);
    stop();
  });

  it("counts again from each touch, and comes back at one after it stopped", () => {
    const w = watch();
    vi.advanceTimersByTime(SHEET_IDLE_MS - 1000);
    w.touch();
    vi.advanceTimersByTime(SHEET_IDLE_MS - 1000);
    expect(w.said.at(-1)).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(w.said.at(-1)).toBe(false);
    w.touch();
    expect(w.said.at(-1)).toBe(true);
  });

  it("says nothing more once closed", () => {
    const w = watch();
    w.stop();
    expect(w.heard()).toBe(false);
    vi.advanceTimersByTime(SHEET_IDLE_MS * 2);
    expect(w.said).toEqual([true]);
  });
});
