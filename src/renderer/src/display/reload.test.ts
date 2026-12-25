import { describe, expect, it } from "vitest";
import { failureLine, forgetReloads, reloadWait, reloadWhenUp } from "./reload";

/** A tab's sessionStorage. */
const tab = (): Pick<Storage, "getItem" | "setItem" | "removeItem"> => {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
  };
};

describe("why a page failed", () => {
  it("is the error and where it was thrown, without the app's address", () => {
    const e = new TypeError("undefined is not an object");
    e.stack = `TypeError: undefined is not an object
    at PageRadio (http://192.168.1.5:8090/assets/page-x.js:12:34)
    at b (http://192.168.1.5:8090/assets/page-x.js:1:2)
    at c (http://192.168.1.5:8090/assets/page-x.js:1:3)
    at d (http://192.168.1.5:8090/assets/page-x.js:1:4)`;
    expect(failureLine(e, "http://192.168.1.5:8090")).toBe(
      "TypeError: undefined is not an object | at PageRadio (/assets/page-x.js:12:34) | at b (/assets/page-x.js:1:2) | at c (/assets/page-x.js:1:3)",
    );
    // Safari's stack has no first line of its own
    e.stack = "PageRadio@http://192.168.1.5:8090/assets/page-x.js:12:34";
    expect(failureLine(e, "http://192.168.1.5:8090")).toBe(
      "TypeError: undefined is not an object | PageRadio@/assets/page-x.js:12:34",
    );
    expect(failureLine("gone", "http://a")).toBe("gone");
  });
});

describe("a page that fails loads again", () => {
  it("waits longer each time it keeps failing, then holds at the longest", () => {
    const s = tab();
    const waits = [1, 2, 3, 4, 5, 6].map(() => reloadWait(s));
    expect(waits).toEqual([3_000, 10_000, 30_000, 60_000, 60_000, 60_000]);
  });

  it("waits the shortest again once the page has run cleanly", () => {
    const s = tab();
    reloadWait(s);
    reloadWait(s);
    forgetReloads(s);
    expect(reloadWait(s)).toBe(3_000);
  });

  it("waits the shortest where the tab keeps nothing, or kept nonsense", () => {
    expect(reloadWait(null)).toBe(3_000);
    const s = tab();
    s.setItem("tt-display-reloads", "nonsense");
    expect(reloadWait(s)).toBe(3_000);
    const refusing = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {},
      removeItem: () => {},
    };
    expect(reloadWait(refusing)).toBe(3_000);
  });

  it("reloads only once the app answers, waiting longer each time it doesn't", async () => {
    const s = tab();
    const slept: number[] = [];
    let asks = 0;
    let reloaded = 0;
    await reloadWhenUp({
      store: s,
      sleep: (ms) => {
        slept.push(ms);
        return Promise.resolve();
      },
      answers: () => Promise.resolve(++asks >= 3),
      reload: () => void reloaded++,
      waiting: () => {},
    });
    expect(slept).toEqual([3_000, 10_000, 30_000]);
    expect(reloaded).toBe(1);
  });

  it("says it is waiting from the first ask the app doesn't answer, once", async () => {
    const said: string[] = [];
    let asks = 0;
    await reloadWhenUp({
      store: tab(),
      sleep: (ms) => {
        said.push(`slept ${ms}`);
        return Promise.resolve();
      },
      answers: () => Promise.resolve(++asks >= 4),
      reload: () => void said.push("reloaded"),
      waiting: () => void said.push("waiting"),
    });
    expect(said).toEqual([
      "slept 3000",
      "waiting",
      "slept 10000",
      "slept 30000",
      "slept 60000",
      "reloaded",
    ]);
  });

  it("says nothing when the app answers the first ask: the page only reloads", async () => {
    const said: string[] = [];
    await reloadWhenUp({
      store: tab(),
      sleep: () => Promise.resolve(),
      answers: () => Promise.resolve(true),
      reload: () => void said.push("reloaded"),
      waiting: () => void said.push("waiting"),
    });
    expect(said).toEqual(["reloaded"]);
  });
});
