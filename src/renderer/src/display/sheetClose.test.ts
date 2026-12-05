import { describe, expect, it } from "vitest";
import { sheetCloseLabel, sheetFailedLine } from "./sheetClose";

describe("closing the screens over the page", () => {
  it("names the close by what it closes", () => {
    expect(sheetCloseLabel("liner-notes")).toBe("Close Liner Notes");
    expect(sheetCloseLabel("library")).toBe("Close Library");
    expect(sheetCloseLabel("radio")).toBe("Close Radio");
  });

  it("says which screen failed, in the window's words for a surface that failed", () => {
    expect(sheetFailedLine("liner-notes")).toBe("Couldn't show Liner Notes.");
    expect(sheetFailedLine("library")).toBe("Couldn't show the Library.");
    expect(sheetFailedLine("radio")).toBe("Couldn't show Radio.");
  });
});
