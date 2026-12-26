import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { secretKept } from "./secretKept";

describe("how a service's key is kept", () => {
  it("is said to be encrypted only where it is", () => {
    expect(secretKept("key", true)).toBe("Your key is kept encrypted on your computer.");
    expect(secretKept("token", false)).toBe(
      "This system has no keyring, so the token is kept unencrypted in a file only your account can read.",
    );
  });

  it("isn't promised by a row before it knows", async () => {
    vi.stubGlobal("window", globalThis);
    const { FanartKeyRow } = await import("@/components/settings/FanartKeyRow");
    const { DiscogsTokenRow } = await import("@/components/settings/DiscogsTokenRow");
    // a string render runs no effect, so neither row has asked the store yet
    for (const row of [FanartKeyRow, DiscogsTokenRow]) {
      const html = renderToString(createElement(row, { lookups: true }));
      expect(html).toContain("Sends");
      expect(html).not.toContain("encrypted");
    }
    vi.unstubAllGlobals();
  });
});
