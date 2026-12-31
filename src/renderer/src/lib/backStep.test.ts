import { describe, expect, it } from "vitest";
import type { MediaNode } from "@shared/model";
import type { NavEntry } from "@/store";
import { stepName } from "./backStep";

const album = (title: string) => ({ album: { id: title, title } as MediaNode });
const here = { screen: "liner-notes", linerHold: album("Tide Tables") };
const liner = (hold: NavEntry["liner"]): NavEntry => ({ screen: "liner-notes", liner: hold });

describe("where a step back goes, named", () => {
  it("is any other screen by its own name", () => {
    expect(stepName({ screen: "now-playing" }, here)).toBe("Now Playing");
    expect(stepName({ screen: "recently-played" }, here)).toBe("History");
    expect(stepName({ screen: "settings" }, here)).toBe("Settings");
  });

  it("is what Liner Notes held before, the music it followed, or a tab of the same album", () => {
    expect(stepName(liner({ tab: "album", hold: album("Early Hours") }), here)).toBe("Early Hours");
    expect(stepName(liner({ tab: "album", hold: null }), here)).toBe("Now playing");
    expect(stepName(liner({ tab: "artist", hold: album("Tide Tables") }), here)).toBe("Artist");
  });
});
