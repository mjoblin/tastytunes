import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { followApp } from "./live";

/** The browser's EventSource, as far as the page's line uses it: each named event by hand. */
class FakeSource {
  static readonly CLOSED = 2;
  static made: FakeSource[] = [];
  readyState = 1;
  onmessage: ((e: MessageEvent<string>) => void) | null = null;
  onerror: (() => void) | null = null;
  private readonly heard = new Map<string, Array<(e: MessageEvent<string>) => void>>();

  constructor(readonly url: string) {
    FakeSource.made.push(this);
  }

  addEventListener(type: string, cb: (e: MessageEvent<string>) => void): void {
    this.heard.set(type, [...(this.heard.get(type) ?? []), cb]);
  }

  close(): void {
    this.readyState = FakeSource.CLOSED;
  }

  emit(type: string, data: unknown): void {
    for (const cb of this.heard.get(type) ?? []) cb({ data: JSON.stringify(data) } as never);
  }
}

/** The document, as far as the line uses it: whether the page is visible, and that event. */
class FakeDocument {
  visibilityState: "visible" | "hidden" = "visible";
  private readonly heard = new Set<() => void>();
  addEventListener(_type: string, cb: () => void): void {
    this.heard.add(cb);
  }
  removeEventListener(_type: string, cb: () => void): void {
    this.heard.delete(cb);
  }
  show(): void {
    this.visibilityState = "visible";
    for (const cb of this.heard) cb();
  }
}

beforeEach(() => {
  vi.stubGlobal("document", new FakeDocument());
});

afterEach(() => {
  FakeSource.made = [];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("the page's line to the app", () => {
  it("hands on the app's word that a track's analysis is stored, by its key", () => {
    vi.stubGlobal("EventSource", FakeSource);
    const measured: string[] = [];
    const reachable: boolean[] = [];
    const stop = followApp({
      snapshot: () => {},
      reachable: (heard) => reachable.push(heard),
      measured: (key) => measured.push(key),
    });
    const line = FakeSource.made[0];
    expect(line.url).toBe("/api/live");
    line.emit("measured", "band|record|song|200");
    expect(measured).toEqual(["band|record|song|200"]);
    // a word from the app is the app heard
    expect(reachable).toEqual([true]);
    stop();
  });

  it("takes the word without a listener for it", () => {
    vi.stubGlobal("EventSource", FakeSource);
    const stop = followApp({ snapshot: () => {}, reachable: () => {} });
    expect(() => FakeSource.made[0].emit("measured", "band|record|song|200")).not.toThrow();
    stop();
  });

  it("calls the app lost after its silence, but a page waking from a frozen sleep first opens the line again", () => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeSource);
    const reachable: boolean[] = [];
    const stop = followApp({ snapshot: () => {}, reachable: (h) => reachable.push(h) });
    FakeSource.made[0].emit("ping", 1);
    expect(reachable).toEqual([true]);
    // a phone locked for a minute: no tick ran, the clock moved on
    vi.setSystemTime(Date.now() + 60_000);
    vi.advanceTimersByTime(2_000);
    // the tick came late: the line opens again, and the app is not called lost
    expect(FakeSource.made).toHaveLength(2);
    expect(reachable).toEqual([true]);
    FakeSource.made[1].emit("ping", 1);
    vi.advanceTimersByTime(10_000);
    expect(reachable).toEqual([true]);
    // a silence the page measured itself, awake: the app is lost
    vi.advanceTimersByTime(14_000);
    expect(reachable).toEqual([true, false]);
    stop();
  });

  it("opens the line again when the page comes back into view after a long silence", () => {
    vi.useFakeTimers();
    vi.stubGlobal("EventSource", FakeSource);
    const reachable: boolean[] = [];
    const stop = followApp({ snapshot: () => {}, reachable: (h) => reachable.push(h) });
    FakeSource.made[0].emit("ping", 1);
    vi.setSystemTime(Date.now() + 60_000);
    (document as unknown as FakeDocument).show();
    expect(FakeSource.made).toHaveLength(2);
    expect(reachable).toEqual([true]);
    stop();
  });
});
