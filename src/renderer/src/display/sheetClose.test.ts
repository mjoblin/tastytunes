import { describe, expect, it } from "vitest";
import { SHEET_KEEPS, sheetCloseLabel } from "./sheetClose";

describe("closing the screens over the page", () => {
  it("keeps the screen open on a tap on any panel, its header or a control", () => {
    const keeps = SHEET_KEEPS.split(",").map((s) => s.trim());
    for (const k of [
      "[data-liner-panel]",
      "[data-page-library]",
      "[data-page-radio]",
      "header",
      "button",
      "a",
      "input",
      "[role=slider]",
    ])
      expect(keeps).toContain(k);
  });

  it("names the close by what it closes", () => {
    expect(sheetCloseLabel("liner-notes")).toBe("Close Liner Notes");
    expect(sheetCloseLabel("library")).toBe("Close Library");
    expect(sheetCloseLabel("radio")).toBe("Close Radio");
  });
});
