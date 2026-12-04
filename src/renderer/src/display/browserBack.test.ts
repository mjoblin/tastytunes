import { describe, expect, it } from "vitest";
import { browserBack, ownEntry, type BackWindow } from "./browserBack";

/** A browser's history for one page: its entries, where it stands, and pops that arrive later. */
function fakeWindow() {
  const entries: unknown[] = [null];
  let at = 0;
  let listener: ((e: { state: unknown }) => void) | null = null;
  const pending: number[] = [];
  const win: BackWindow = {
    history: {
      get state() {
        return entries[at];
      },
      pushState: (state: unknown) => {
        entries.splice(at + 1, entries.length, state);
        at = entries.length - 1;
      },
      back: () => pending.push(-1),
    },
    addEventListener: (_t, fn) => (listener = fn),
    removeEventListener: () => (listener = null),
  };
  /** The reader's own Back or Forward (the browser's control). */
  const go = (by: number): void => {
    const to = at + by;
    if (to < 0 || to >= entries.length) return;
    at = to;
    listener?.({ state: entries[at] });
  };
  /** The page's own steps back arriving. */
  const settle = (): void => {
    while (pending.length) go(pending.shift()!);
  };
  return { win, go, settle, depth: () => at, entries };
}

describe("the browser's Back over the page", () => {
  it("puts one entry while something is open, and Back closes it there, never leaving the page", () => {
    const f = fakeWindow();
    let closed = 0;
    const b = browserBack(f.win, () => {
      closed++;
      return false;
    });
    b.open(true);
    expect(f.depth()).toBe(1);
    // opened again while open: still one entry
    b.open(true);
    expect(f.depth()).toBe(1);
    f.go(-1);
    expect(closed).toBe(1);
    b.open(false);
    f.settle();
    // on the page's own first entry: the next Back is the browser's to take
    expect(f.depth()).toBe(0);
  });

  it("steps back within what is open and keeps its entry, then closes", () => {
    const f = fakeWindow();
    let steps = 2;
    const b = browserBack(f.win, () => steps-- > 0);
    b.open(true);
    f.go(-1);
    expect(f.depth()).toBe(1);
    expect(ownEntry(f.win.history.state)).toBe(true);
    f.go(-1);
    expect(f.depth()).toBe(1);
    f.go(-1);
    expect(steps).toBe(-1);
    expect(f.depth()).toBe(0);
  });

  it("takes its entry back when what was open closes another way", () => {
    const f = fakeWindow();
    let backs = 0;
    const b = browserBack(f.win, () => {
      backs++;
      return false;
    });
    b.open(true);
    b.open(false);
    f.settle();
    expect(f.depth()).toBe(0);
    // the page's own step back is not the reader's Back
    expect(backs).toBe(0);
  });

  it("opened again while its step back was on its way: the entry is put again", () => {
    const f = fakeWindow();
    const b = browserBack(f.win, () => false);
    b.open(true);
    b.open(false);
    b.open(true);
    f.settle();
    expect(f.depth()).toBe(1);
    expect(ownEntry(f.win.history.state)).toBe(true);
  });

  it("steps off an entry of its own with nothing open (a reload on it, Forward onto it)", () => {
    const f = fakeWindow();
    f.win.history.pushState({ tastytunesOpen: true }, "");
    const b = browserBack(f.win, () => false);
    b.open(false);
    f.settle();
    expect(f.depth()).toBe(0);
    // Forward onto it again
    f.go(1);
    f.settle();
    expect(f.depth()).toBe(0);
  });

  it("stops hearing the browser when the page lets go", () => {
    const f = fakeWindow();
    let backs = 0;
    const b = browserBack(f.win, () => {
      backs++;
      return true;
    });
    b.open(true);
    b.stop();
    f.go(-1);
    expect(backs).toBe(0);
  });
});
