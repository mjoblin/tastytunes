import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

// Settings' list of links as each system draws it (a string render; the platform is read as the
// module loads, so each test loads it afresh).
async function drawnOn(platform: string): Promise<string> {
  vi.resetModules();
  vi.stubGlobal("navigator", { platform, userAgent: "" });
  vi.stubGlobal("window", globalThis);
  const { ActionLinks } = await import("./ActionLinks");
  return renderToString(createElement(ActionLinks));
}
afterEach(() => vi.unstubAllGlobals());

describe("the action links in Settings", () => {
  it("say on Linux that TastyTunes has to be in the applications menu first", async () => {
    expect(await drawnOn("Linux x86_64")).toContain(
      "On Linux, the links work once an AppImage manager has added TastyTunes to your applications menu.",
    );
  });

  it("say nothing of it on a Mac or on Windows, where the installed app takes them", async () => {
    expect(await drawnOn("MacIntel")).not.toContain("On Linux");
    expect(await drawnOn("Win32")).not.toContain("On Linux");
  });
});
