import { describe, expect, it } from "vitest";
import { NOTES_RETRY_MS, notesRetryIn } from "./notesRetry";

describe("notes asked again while they are shown", () => {
  it("asks again after notes that came in part, then once more, then stops", () => {
    const part = { incomplete: true };
    expect(notesRetryIn(part, 0)).toBe(NOTES_RETRY_MS[0]);
    expect(notesRetryIn(part, 1)).toBe(NOTES_RETRY_MS[1]);
    expect(notesRetryIn(part, 2)).toBeNull();
  });

  it("asks again after no notes at all, as long, since a settled none costs MusicBrainz nothing", () => {
    expect(notesRetryIn(null, 0)).toBe(NOTES_RETRY_MS[0]);
    expect(notesRetryIn(null, 2)).toBeNull();
  });

  it("never asks again after whole notes", () => {
    expect(notesRetryIn({}, 0)).toBeNull();
    expect(notesRetryIn({ incomplete: false }, 0)).toBeNull();
  });
});
