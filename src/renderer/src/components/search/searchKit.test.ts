import { describe, expect, it } from "vitest";
import type { MediaNode, RadioStation } from "@shared/model";
import { resultsToKeep } from "./searchKit";

const rows = [{ id: "a", title: "Airbag" }] as MediaNode[];
const stations = [{ name: "Radio Paradise" }] as RadioStation[];

describe("what a search comes back with", () => {
  it("is the rows and the stations that answered it", () => {
    const lib = { of: "radio", items: rows, total: 3 };
    expect(resultsToKeep("radio", lib, { of: "radio", stations })).toEqual({
      query: "radio",
      lib: rows,
      libTotal: 3,
      radio: stations,
    });
  });

  it("is never the stations of the words typed before it, so they are asked for again", () => {
    const lib = { of: "radiohead", items: rows, total: 1 };
    expect(resultsToKeep("radiohead", lib, { of: "radio", stations })?.radio).toBeNull();
    expect(resultsToKeep("radiohead", lib, null)?.radio).toBeNull();
  });

  it("is nothing while the library's rows are still another query's", () => {
    const lib = { of: "radio", items: rows, total: 3 };
    expect(resultsToKeep("radiohead", lib, null)).toBeNull();
    expect(resultsToKeep("", { of: null, items: [], total: 0 }, null)).toBeNull();
  });
});
