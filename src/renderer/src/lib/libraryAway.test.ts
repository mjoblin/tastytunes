import { describe, expect, it } from "vitest";
import {
  AWAY_NOW,
  INDEX_KEPT,
  andList,
  awayEmptyState,
  awayLine,
  awayNothingQueued,
  awayWayOut,
} from "./libraryAway";

describe("the words for a library that is away", () => {
  it("names a short list without a serial comma", () => {
    expect(andList([])).toBe("");
    expect(andList(["NAS"])).toBe("NAS");
    expect(andList(["NAS", "Mac mini"])).toBe("NAS and Mac mini");
    expect(andList(["NAS", "Mac mini", "Den"])).toBe("NAS, Mac mini and Den");
  });

  it("keeps Settings' row and the Library in the same words", () => {
    expect(AWAY_NOW).toBe("Not on the network right now.");
    const one = awayEmptyState(["NAS"]);
    expect(one.title).toBe("NAS is not on the network right now");
    expect(one.caption).toBe(INDEX_KEPT);
    expect(awayLine(["NAS"]).state).toBe("NAS is not on the network right now.");
    expect(awayLine(["NAS"]).state.toLowerCase()).toContain(AWAY_NOW.toLowerCase().slice(0, -1));
  });

  it("speaks of several libraries in the plural", () => {
    const two = awayEmptyState(["NAS", "Mac mini"]);
    expect(two.title).toBe("NAS and Mac mini are not on the network right now");
    expect(two.caption).toBe("Their indexes are kept and used again when they're back.");
    expect(awayLine(["NAS", "Mac mini"]).detail).toBe(
      "Their albums are listed from their kept indexes and won't play until they're back.",
    );
  });

  it("says a play of an away library's album did nothing, and why", () => {
    expect(awayNothingQueued(["NAS"])).toBe(
      "NAS is not on the network right now. Nothing was queued.",
    );
    expect(awayNothingQueued(["NAS", "Den"])).toBe(
      "NAS and Den are not on the network right now. Nothing was queued.",
    );
  });

  it("points a library gone for good at where its index is removed", () => {
    expect(awayWayOut(["NAS"])).toBe("If it's gone for good, remove its index in ");
    expect(awayWayOut(["NAS", "Den"])).toBe("If one is gone for good, remove its index in ");
  });
});
