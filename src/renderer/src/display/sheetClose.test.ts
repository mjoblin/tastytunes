import { describe, expect, it } from "vitest";
import { SHEET_KEEPS, closesOnWash, sheetCloseLabel, sheetFailedLine } from "./sheetClose";

describe("closing the screens over the page", () => {
  it("keeps the screen open on a tap on any panel, its header, the bar below or a control", () => {
    const keeps = SHEET_KEEPS.split(",").map((s) => s.trim());
    for (const k of [
      "[data-liner-panel]",
      "[data-page-library]",
      "[data-page-radio-panel]",
      "[data-page-radio-chips]",
      "[data-page-search-panel]",
      "[data-page-sheet-bar]",
      "header",
      "button",
      "a",
      "input",
      "[role=slider]",
    ])
      expect(keeps).toContain(k);
  });

  it("closes Liner Notes, Radio and Search at a tap on the wash around their panel, never the Library", () => {
    expect(closesOnWash("liner-notes")).toBe(true);
    expect(closesOnWash("radio")).toBe(true);
    expect(closesOnWash("search")).toBe(true);
    expect(closesOnWash("library")).toBe(false);
  });

  it("names the close by what it closes", () => {
    expect(sheetCloseLabel("liner-notes")).toBe("Close Liner Notes");
    expect(sheetCloseLabel("library")).toBe("Close Library");
    expect(sheetCloseLabel("radio")).toBe("Close Radio");
    expect(sheetCloseLabel("search")).toBe("Close Search");
  });

  it("says which screen failed, in the window's words for a surface that failed", () => {
    expect(sheetFailedLine("liner-notes")).toBe("Couldn't show Liner Notes.");
    expect(sheetFailedLine("library")).toBe("Couldn't show the Library.");
    expect(sheetFailedLine("radio")).toBe("Couldn't show Radio.");
    expect(sheetFailedLine("search")).toBe("Couldn't show Search.");
  });
});
