import { describe, expect, it, vi } from "vitest";
import {
  SETTLING_MS,
  keptWhole,
  lapsed,
  onlyWakes,
  onTouches,
  raises,
  scrollsItself,
  swallows,
} from "./touch";

describe("a touch that only shows the buttons", () => {
  it("is the first touch, wherever it lands", () => {
    expect(swallows(false, 0, true, true)).toBe(true);
    expect(swallows(false, 10_000, false, true)).toBe(true);
  });

  it("is a quick second tap on a control still fading in", () => {
    expect(swallows(true, 0, true, true)).toBe(true);
    expect(swallows(true, SETTLING_MS - 1, true, true)).toBe(true);
  });

  it("presses a control once it has faded in", () => {
    expect(swallows(true, SETTLING_MS, true, true)).toBe(false);
    expect(swallows(true, 4_000, true, true)).toBe(false);
  });

  it("leaves a quick tap away from the controls to put them away", () => {
    expect(swallows(true, 100, false, true)).toBe(false);
  });

  it("never swallows a press on a control while the buttons stand (the phone remote), hidden or not", () => {
    // four quiet seconds: the rule thinks them hidden, but the remote keeps them up
    expect(swallows(false, 9_000, true, true, true)).toBe(false);
    expect(swallows(true, 50, true, true, true)).toBe(false);
    // a press away from the controls still only shows the rest (the corner buttons)
    expect(swallows(false, 9_000, false, true, true)).toBe(true);
  });

  it("never swallows a mouse's click on a control it could see, however soon", () => {
    expect(swallows(true, 0, true, false)).toBe(false);
    expect(swallows(true, SETTLING_MS - 1, true, false)).toBe(false);
  });
});

describe("a swallowed press on the seek bar", () => {
  // the bar seeks on the finger's lift, not its click: a quick second tap is kept from it whole
  it("never starts a seek while the bar is still fading in", () => {
    expect(keptWhole(swallows(true, 0, true, true), true)).toBe(true);
    expect(keptWhole(swallows(true, SETTLING_MS - 1, true, true), true)).toBe(true);
  });

  it("seeks once the bar has faded in", () => {
    expect(keptWhole(swallows(true, SETTLING_MS, true, true), true)).toBe(false);
  });

  it("never keeps a mouse's press from the bar, however soon", () => {
    expect(keptWhole(swallows(true, 0, true, false), true)).toBe(false);
  });

  it("keeps only the click from a control that acts on its click", () => {
    expect(keptWhole(swallows(true, 0, true, true), false)).toBe(false);
  });
});

describe("a minute with nobody at the screen", () => {
  it("closes a panel left open, a finger down or not", () => {
    expect(lapsed(true, false)).toBe("close");
    expect(lapsed(true, true)).toBe("close");
  });

  it("lets the buttons go after a finger whose lift never came, with nothing open", () => {
    expect(lapsed(false, true)).toBe("hide");
  });

  it("has nothing to let go of otherwise", () => {
    expect(lapsed(false, false)).toBeNull();
  });
});

describe("a press that brings the buttons up", () => {
  it("brings them up anywhere, but for a touch that puts them away or one on a covering screen", () => {
    expect(raises(false, false, false, false)).toBe(true);
    expect(raises(false, false, false, true)).toBe(true);
    expect(raises(true, false, false, false)).toBe(false);
    expect(raises(false, true, false, false)).toBe(false);
  });

  it("on the remote's standing controls brings up nothing more, away from them it does", () => {
    expect(raises(false, false, true, true)).toBe(false);
    expect(raises(false, false, true, false)).toBe(true);
  });
});

describe("a sign of someone at the screen", () => {
  it("is a press, a scroll or a letter typed, until it is no longer listened for", () => {
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const touched = vi.fn();
    const stop = onTouches(touched);
    for (const sign of ["pointerdown", "scroll", "wheel", "input"])
      page.dispatchEvent(new Event(sign));
    expect(touched).toHaveBeenCalledTimes(4);
    stop();
    page.dispatchEvent(new Event("input"));
    expect(touched).toHaveBeenCalledTimes(4);
    vi.unstubAllGlobals();
  });
});

describe("a scroll the page makes itself", () => {
  it("is nobody at the screen, for a moment, and a finger's is again after it", () => {
    vi.useFakeTimers();
    const page = new EventTarget();
    vi.stubGlobal("window", page);
    const touched = vi.fn();
    const stop = onTouches(touched);
    scrollsItself();
    page.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(900);
    page.dispatchEvent(new Event("scroll"));
    expect(touched).not.toHaveBeenCalled();
    page.dispatchEvent(new Event("pointerdown"));
    expect(touched).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    page.dispatchEvent(new Event("scroll"));
    expect(touched).toHaveBeenCalledTimes(2);
    stop();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});

describe("a touch on a dimmed screen with something open", () => {
  it("only wakes it, and so does one as it wakes", () => {
    expect(onlyWakes(true, Infinity, false)).toBe(true);
    expect(onlyWakes(false, 5, false)).toBe(true);
    expect(onlyWakes(false, SETTLING_MS, false)).toBe(false);
  });

  it("still presses the music's own buttons", () => {
    expect(onlyWakes(true, Infinity, true)).toBe(false);
    expect(onlyWakes(false, 5, true)).toBe(false);
  });
});
