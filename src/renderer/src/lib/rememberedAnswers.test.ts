import { describe, expect, it } from "vitest";
import { answeredOrHad, hadNothing, recall } from "./rememberedAnswers";

describe("the answers a view has had", () => {
  it("keeps an answer, and nothing found lets the one held go", async () => {
    expect(await answeredOrHad("t-answer", "a", Promise.resolve({ n: 1 }))).toEqual({ n: 1 });
    expect(recall("t-answer", "a")).toEqual({ n: 1 });
    expect(await answeredOrHad("t-answer", "a", Promise.resolve(null))).toBeNull();
    expect(recall("t-answer", "a")).toBeUndefined();
  });

  it("a failed ask shows what was had and keeps it; with nothing had, nothing", async () => {
    await answeredOrHad("t-fail", "a", Promise.resolve({ n: 2 }));
    expect(await answeredOrHad("t-fail", "a", Promise.reject(new Error("busy")))).toEqual({ n: 2 });
    expect(recall("t-fail", "a")).toEqual({ n: 2 });
    expect(await answeredOrHad("t-fail", "b", Promise.reject(new Error("gone")))).toBeNull();
    expect(recall("t-fail", "b")).toBeUndefined();
  });

  it("nothing found is remembered as that until something is, and a failed ask never counts", async () => {
    expect(hadNothing("t-none", "a")).toBe(false);
    await answeredOrHad("t-none", "a", Promise.reject(new Error("busy")));
    expect(hadNothing("t-none", "a")).toBe(false);
    await answeredOrHad("t-none", "a", Promise.resolve(null));
    expect(hadNothing("t-none", "a")).toBe(true);
    await answeredOrHad("t-none", "a", Promise.resolve({ n: 3 }));
    expect(hadNothing("t-none", "a")).toBe(false);
    expect(hadNothing("t-none", null)).toBe(false);
  });

  it("nothing is had for a view that has no key yet", async () => {
    await answeredOrHad("t-key", "", Promise.resolve({ n: 4 }));
    expect(recall("t-key", "")).toBeUndefined();
    expect(recall("t-key", null)).toBeUndefined();
    await answeredOrHad("t-key", "", Promise.resolve(null));
    expect(hadNothing("t-key", "")).toBe(false);
  });
});
