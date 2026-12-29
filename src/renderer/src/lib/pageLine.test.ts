import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { askForTurn, inTurn, type LineKind, type Turn } from "./pageLine";
import { pageRead } from "@/display/webBridge";

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const onAScreen = (): void => {
  vi.stubGlobal("document", { documentElement: { classList: { contains: () => true } } });
};

afterEach(() => vi.unstubAllGlobals());

/** Turns asked for by name, and the names in the order their turns came. */
function line(): {
  came: string[];
  ask: (kind: LineKind, names: string, seen?: () => boolean) => void;
  done: (names: string) => void;
  turns: Map<string, Turn>;
} {
  const came: string[] = [];
  const turns = new Map<string, Turn>();
  return {
    came,
    turns,
    ask: (kind, names, seen) => {
      for (const n of names)
        turns.set(
          n,
          askForTurn(kind, () => came.push(n), seen),
        );
    },
    done: (names) => {
      for (const n of names) turns.get(n)?.done();
    },
  };
}

describe("a second screen's line to the app", () => {
  beforeEach(onAScreen);

  it("is four at most, and neither the pictures nor the lookups take every place", () => {
    const { came, ask, done } = line();
    ask("picture", "abcdefgh");
    expect(came.join("")).toBe("ab");
    ask("asked", "1234");
    expect(came.join("")).toBe("ab12");
    done("a");
    expect(came.join("")).toBe("ab124");
    done("b");
    expect(came.join("")).toBe("ab124c");
    // the lookups have their three, so a picture over makes room for a picture
    done("c");
    expect(came.join("")).toBe("ab124cd");
    done("bcdefgh1234");
  });

  it("asks what the screen shows now first, and a picture on the screen before one off it", () => {
    const { came, ask, done } = line();
    ask("picture", "ab");
    ask("picture", "cd", () => false);
    ask("picture", "e", () => true);
    done("a");
    expect(came.join("")).toBe("abe");
    done("bcde");
  });

  it("asks for one missing cover at a time, so the other pictures come", () => {
    const { came, ask, done } = line();
    ask("cover", "xyz");
    ask("picture", "ab");
    expect(came.join("")).toBe("xa");
    done("a");
    expect(came.join("")).toBe("xab");
    done("bx");
    expect(came.join("")).toBe("xaby");
    done("yz");
  });

  it("gives up the place of one no longer wanted, waiting or out, and only once", () => {
    const { came, ask, done, turns } = line();
    ask("picture", "abcde");
    done("c");
    done("a");
    done("a");
    expect(came.join("")).toBe("abd");
    turns.get("e")?.now();
    expect(came.join("")).toBe("abde");
    done("bde");
  });

  it("gives up the place of one that failed", async () => {
    const begun: number[] = [];
    const ends: Array<(ok: boolean) => void> = [];
    const all = Array.from({ length: 5 }, (_, i) =>
      inTurn("asked", () => {
        begun.push(i);
        return new Promise<number>((yes, no) => {
          ends[i] = (ok) => (ok ? yes(i) : no(new Error("out of reach")));
        });
      }).catch(() => -1),
    );
    await settle();
    expect(begun).toEqual([0, 1, 2]);
    ends[1](false);
    await settle();
    expect(begun).toEqual([0, 1, 2, 4]);
    ends[0](true);
    await settle();
    for (const i of [2, 3, 4]) ends[i](true);
    expect(await Promise.all(all)).toEqual([0, -1, 2, 3, 4]);
  });
});

describe("a second screen's reads", () => {
  beforeEach(onAScreen);

  it("never hold up what the app answers from what it holds", async () => {
    const asked: string[] = [];
    const ends: Array<() => void> = [];
    vi.stubGlobal("fetch", (_: string, init: { body: string }) => {
      const { m } = JSON.parse(init.body) as { m: string };
      asked.push(m);
      return m === "artistLogo"
        ? new Promise((r) => ends.push(() => r(Response.json(null))))
        : Promise.resolve(Response.json([]));
    });
    const slow = Array.from({ length: 12 }, (_, i) => pageRead("artistLogo", [`${i}`, null]));
    await settle();
    expect(asked).toHaveLength(3);
    expect(await pageRead("libraryTitleTracks", [["Amber Nights"]])).toEqual([]);
    while (asked.filter((m) => m === "artistLogo").length < 12 || ends.length > 0) {
      ends.splice(0).forEach((end) => end());
      await settle();
    }
    expect(await Promise.all(slow)).toHaveLength(12);
  });

  it("give up their place while they wait to ask again", async () => {
    let busy = 3;
    vi.stubGlobal("fetch", () =>
      Promise.resolve(busy-- > 0 ? new Response("{}", { status: 429 }) : Response.json("in")),
    );
    const again: Array<() => void> = [];
    const wait = (): Promise<void> => new Promise((r) => again.push(r));
    const first = Array.from({ length: 3 }, () => pageRead("artistLogo", ["A", null], wait));
    await settle();
    expect(again).toHaveLength(3);
    expect(await pageRead("artistLogo", ["B", null])).toBe("in");
    again.forEach((go) => go());
    expect(await Promise.all(first)).toEqual(["in", "in", "in"]);
  });
});

describe("the window's line", () => {
  it("only paces the scans and the covers", () => {
    const { came, ask, done } = line();
    ask("cover", "abcd");
    expect(came.join("")).toBe("abc");
    ask("ahead", "wxyz");
    expect(came.join("")).toBe("abcwxy");
    done("abcdwxyz");
  });
});
