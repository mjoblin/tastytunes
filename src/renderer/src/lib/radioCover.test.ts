import { describe, expect, it, vi } from "vitest";

vi.mock("@/api", () => ({ tt: { radioCover: () => Promise.resolve(null) } }));
vi.mock("@/store", () => ({ useStore: () => true }));
const { radioSongOf, stationArtMemory } = await import("./radioCover");

describe("the song a station announces", () => {
  it("is the song Now Playing read from the streamer's report (lib/format, shared/elsewhere stationSong)", () => {
    const song = { artist: "Crowded House", song: "Weather With You" };
    expect(radioSongOf({ isRadio: true, song })).toEqual(song);
  });

  it("is nothing off the radio, between songs, or for a line that doesn't split", () => {
    expect(
      radioSongOf({ isRadio: false, song: { artist: "Crowded House", song: "Weather With You" } }),
    ).toBeNull();
    expect(radioSongOf({ isRadio: true, song: null })).toBeNull();
    expect(radioSongOf({ isRadio: true })).toBeNull();
    expect(radioSongOf(null)).toBeNull();
  });
});

describe("a station that sends its own song pictures", () => {
  it("keeps them once it has shown three different pictures across its songs", () => {
    const m = stationArtMemory();
    expect(m.note("Paradise", "a", "https://p/1.jpg")).toBe(false);
    expect(m.note("Paradise", "a", "https://p/1.jpg")).toBe(false);
    expect(m.note("Paradise", "b", "https://p/2.jpg")).toBe(false);
    expect(m.note("Paradise", "c", "https://p/3.jpg")).toBe(true);
    expect(m.sends("Paradise")).toBe(true);
  });

  it("is not one for its logo and a stray picture between songs", () => {
    const m = stationArtMemory();
    expect(m.note("Hits", "a", "https://logo")).toBe(false);
    expect(m.note("Hits", "b", "https://ad")).toBe(false);
    expect(m.note("Hits", "c", "https://logo")).toBe(false);
    expect(m.note("Hits", "d", "https://logo")).toBe(false);
    expect(m.note("Other", "a", "https://other")).toBe(false);
    expect(m.sends("Hits")).toBe(false);
  });
});
