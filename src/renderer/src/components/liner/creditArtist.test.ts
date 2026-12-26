import { describe, expect, it, vi } from "vitest";
import type { ArtistInfo } from "@shared/model";
import { askOnce } from "@/lib/askAgain";
import { oneArtist } from "./CreditArtist";

// the notes ask through the window's bridge
vi.mock("@/api", () => ({ tt: {} }));

/** An artist's notes had before, under the name they were asked by. */
const had = (asked: string, name: string): Promise<unknown> =>
  askOnce("artist-about", asked, () => Promise.resolve({ name } as ArtistInfo));

describe("whether a credit is one artist's, with nothing asked", () => {
  it("is when it names no one else, so the Artist tab waits for nothing", () => {
    expect(oneArtist("Dusk Parade")).toBe(true);
    expect(oneArtist("The Neon Collective")).toBe(true);
    expect(oneArtist("Dusk Parade & June Vale")).toBe(false);
    expect(oneArtist("Dusk Parade feat. June Vale")).toBe(false);
  });

  it("is for a band of a joined name once its notes were had, and never a featured credit's lead", async () => {
    expect(oneArtist("Harbor & Pine")).toBe(false);
    await had("Harbor & Pine", "Harbor & Pine");
    expect(oneArtist("Harbor & Pine")).toBe(true);
    await had("Dusk Parade feat. June Vale", "Dusk Parade");
    expect(oneArtist("Dusk Parade feat. June Vale")).toBe(false);
  });
});
