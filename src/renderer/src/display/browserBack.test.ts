import { describe, expect, it } from "vitest";
import { browserBack, depthOf, type BackWindow } from "./browserBack";

/** A browser's history for one page: its entries, where it stands, the entries put, and the
 *  page's own moves arriving later (as a browser's do). */
function fakeWindow() {
  const entries: unknown[] = [null];
  let at = 0;
  let puts = 0;
  let listener: ((e: { state: unknown }) => void) | null = null;
  const pending: number[] = [];
  const win: BackWindow = {
    history: {
      get state() {
        return entries[at];
      },
      pushState: (state: unknown) => {
        puts++;
        entries.splice(at + 1, entries.length, state);
        at = entries.length - 1;
      },
      go: (by?: number) => pending.push(by ?? 0),
    },
    addEventListener: (_t, fn) => (listener = fn),
    removeEventListener: () => (listener = null),
  };
  const move = (by: number): void => {
    const to = Math.max(0, Math.min(entries.length - 1, at + by));
    if (to === at) return;
    at = to;
    listener?.({ state: entries[at] });
  };
  return {
    win,
    /** The reader's own Back or Forward (the browser's control). */
    go: move,
    /** The page's own moves arriving. */
    settle: () => {
      while (pending.length) move(pending.shift()!);
    },
    depth: () => depthOf(entries[at]),
    at: () => at,
    puts: () => puts,
  };
}

/** The page as the module sees it: its steps, a step back taking one off (a close all). */
function page(f: ReturnType<typeof fakeWindow>) {
  let steps = 0;
  const backs: string[] = [];
  const b = browserBack(f.win, () => {
    backs.push(steps > 1 ? "step" : "close");
    steps = Math.max(0, steps - 1);
  });
  const set = (n: number): void => {
    steps = n;
    b.update(n);
  };
  // what the page does after each of its renders: say its steps again
  const rendered = (): void => b.update(steps);
  return { b, set, rendered, backs, steps: () => steps };
}

describe("the browser's Back over the page", () => {
  it("puts an entry for what opens and for each step forward, each as its tap lands", () => {
    const f = fakeWindow();
    const p = page(f);
    p.set(1);
    expect(f.depth()).toBe(1);
    p.set(2);
    expect(f.depth()).toBe(2);
    // said again, the same steps: nothing more
    p.rendered();
    expect(f.puts()).toBe(2);
  });

  it("steps back once for each Back, and puts no entry from inside one: the second Back in a row closes", () => {
    const f = fakeWindow();
    const p = page(f);
    p.set(1);
    p.set(2);
    const puts = f.puts();
    f.go(-1);
    p.rendered();
    expect(p.backs).toEqual(["step"]);
    expect(f.depth()).toBe(1);
    f.go(-1);
    p.rendered();
    expect(p.backs).toEqual(["step", "close"]);
    expect(f.at()).toBe(0);
    expect(f.puts()).toBe(puts);
  });

  it("two Backs before the page says its steps again step back twice, never more", () => {
    const f = fakeWindow();
    const p = page(f);
    p.set(1);
    p.set(2);
    p.set(3);
    f.go(-1);
    f.go(-1);
    expect(p.backs).toEqual(["step", "step"]);
    p.rendered();
    expect(f.depth()).toBe(1);
  });

  it("takes one entry for a step back made another way, and every entry left at a close", () => {
    const f = fakeWindow();
    const p = page(f);
    p.set(1);
    p.set(2);
    p.set(3);
    // a swipe back: the page's steps go down, an entry with them
    p.set(2);
    f.settle();
    expect(f.depth()).toBe(2);
    // its close: all that are left
    p.set(0);
    f.settle();
    expect(f.at()).toBe(0);
    // the page's own moves are not the reader's Back
    expect(p.backs).toEqual([]);
  });

  it("opened again while its moves were on their way: the entries are put again once they land", () => {
    const f = fakeWindow();
    const p = page(f);
    p.set(1);
    p.set(0);
    p.set(1);
    f.settle();
    expect(f.depth()).toBe(1);
  });

  it("steps off entries of its own with less open: a reload on one, a Forward onto them", () => {
    const f = fakeWindow();
    f.win.history.pushState({ tastytunesOpen: true, depth: 1 }, "");
    f.win.history.pushState({ tastytunesOpen: true, depth: 2 }, "");
    const p = page(f);
    p.rendered();
    f.settle();
    expect(f.at()).toBe(0);
    f.go(1);
    f.settle();
    expect(f.at()).toBe(0);
    expect(p.backs).toEqual([]);
  });

  it("stops hearing the browser when the page lets go", () => {
    const f = fakeWindow();
    const p = page(f);
    p.set(1);
    p.b.stop();
    f.go(-1);
    expect(p.backs).toEqual([]);
  });
});
