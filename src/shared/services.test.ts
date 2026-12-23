import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SERVICES } from "./services";

// PRIVACY.md, "What leaves your machine", names every internet service the app talks to (0.15.0:
// the list called itself complete while three lookups were missing from it), and no other
const privacy = readFileSync(join(__dirname, "..", "..", "PRIVACY.md"), "utf8");
const section = privacy.slice(privacy.indexOf("## On the internet"));

describe("the services the app talks to", () => {
  it("are all in PRIVACY.md's list of what leaves your machine", () => {
    expect(section.length).toBeGreaterThan(0);
    for (const [id, s] of Object.entries(SERVICES))
      for (const host of "hosts" in s ? s.hosts : [])
        expect(section, `${id}: ${host}`).toContain(host);
  });

  it("are the only ones the list names", () => {
    const known = Object.values(SERVICES).flatMap((s) => ("hosts" in s ? [...s.hosts] : []));
    const named = section.match(/\b(?:[a-z0-9-]+\.)+(?:org|net|com|info|tv)\b/g) ?? [];
    expect(named.length).toBeGreaterThan(known.length);
    for (const host of named) expect(known, host).toContain(host);
  });
});
