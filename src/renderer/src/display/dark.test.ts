import { describe, expect, it } from "vitest";
import { darkCloses, whyDark } from "./dark";

describe("a dark page says why at a touch", () => {
  it("says the app can't be reached, whatever it last heard of the streamer", () => {
    for (const connected of [true, false])
      for (const wake of ["ready", "unreachable", null] as const)
        expect(whyDark({ heard: false, connected, wake })).toEqual({
          cause: "app",
          line: "Can't reach TastyTunes. Check that it's running, the computer is awake and Second screen is on, or open its address again.",
        });
  });

  it("says the app can't reach the streamer", () => {
    expect(whyDark({ heard: true, connected: false, wake: null })).toEqual({
      cause: "streamer",
      line: "TastyTunes can't reach the streamer.",
    });
  });

  it("says to wake it with its remote where this screen has Wake and a wake can't work", () => {
    expect(whyDark({ heard: true, connected: false, wake: "unreachable" })).toEqual({
      cause: "streamer",
      line: "TastyTunes can't reach the streamer. Wake it with its remote.",
    });
  });

  it("says the streamer is asleep, beside Wake or without it", () => {
    const asleep = { cause: "asleep", line: "The streamer is asleep." };
    expect(whyDark({ heard: true, connected: true, wake: null })).toEqual(asleep);
    expect(whyDark({ heard: true, connected: true, wake: "ready" })).toEqual(asleep);
    // the line agrees with the Wake drawn beside it
    expect(whyDark({ heard: true, connected: false, wake: "ready" })).toEqual(asleep);
  });
});

describe("what was open over a page that goes dark", () => {
  const on = { heard: true, connected: true, powered: true, lost: false };

  it("closes at once when the streamer goes to sleep, whether or not it leaves the network", () => {
    expect(darkCloses({ ...on, powered: false })).toBe(true);
    expect(darkCloses({ ...on, connected: false, powered: false })).toBe(true);
  });

  it("stays open through a break, the app's from the streamer as the page's from the app", () => {
    for (const broken of [
      { connected: false },
      { heard: false },
      { heard: false, powered: false },
    ]) {
      expect(darkCloses({ ...on, ...broken })).toBe(false);
      expect(darkCloses({ ...on, ...broken, lost: true })).toBe(true);
    }
  });

  it("stays open while the streamer plays", () => {
    expect(darkCloses(on)).toBe(false);
  });
});
