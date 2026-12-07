import { describe, expect, it } from "vitest";
import { hideHint, isLinerHint, reopenHint } from "./linerHints";

describe("the Liner Notes hints put away", () => {
  it("adds a hint once, brings one back, and knows its own ids", () => {
    expect(hideHint(undefined, "fanart")).toEqual(["fanart"]);
    expect(hideHint(["fanart"], "fanart")).toEqual(["fanart"]);
    expect(hideHint(["fanart"], "discogs")).toEqual(["fanart", "discogs"]);
    expect(reopenHint(["fanart", "notes-off"], "notes-off")).toEqual(["fanart"]);
    expect(reopenHint(undefined, "discogs")).toEqual([]);
    expect(isLinerHint("notes-off")).toBe(true);
    expect(isLinerHint("lyrics")).toBe(false);
  });
});
