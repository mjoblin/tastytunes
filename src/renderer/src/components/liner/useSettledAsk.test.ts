import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { NOTES_UNANSWERED } from "@shared/model";
import { askOnce } from "@/lib/askAgain";
import { useSettledAnswer, type SettledAnswer } from "./useSettledAsk";

// the hook's settle stands on the notes', which ask through the window's bridge
vi.mock("@/api", () => ({ tt: {} }));

/** What a part draws first for a key, before anything it asks can answer. */
function firstDrawn(key: string | null): SettledAnswer<string> {
  let got: SettledAnswer<string> | null = null;
  const Part = (): null => {
    got = useSettledAnswer<string>("t-settled", null, key, () => Promise.resolve("later"));
    return null;
  };
  renderToString(createElement(Part));
  return got!;
}

describe("what a Liner Notes part is told as it first draws", () => {
  it("is asking (undefined) for a key with nothing had, apart from nothing to ask (null)", () => {
    expect(firstDrawn("new").value).toBeUndefined();
    expect(firstDrawn(null).value).toBeNull();
  });

  it("is the answer last had for the key, or that MusicBrainz last left it unanswered", async () => {
    await askOnce("t-settled", "had", () => Promise.resolve("before"));
    expect(firstDrawn("had")).toEqual({ value: "before", unanswered: null, partial: null });
    await askOnce("t-settled", "silent", () => Promise.resolve(NOTES_UNANSWERED));
    expect(firstDrawn("silent")).toEqual({ value: null, unanswered: "again", partial: null });
  });
});
