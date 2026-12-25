import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaIndexPools } from "@shared/model";

const h = vi.hoisted(() => ({
  pools: [] as unknown[],
  state: {
    mediaIndex: [] as Array<{ state: string }>,
    openArtistInLibrary: vi.fn(),
    setLinerHold: vi.fn(),
  },
}));
vi.mock("@/store", () => ({ useStore: { getState: () => h.state } }));
vi.mock("@/hooks/useIndexPools", () => ({ poolsNow: () => Promise.resolve(h.pools) }));
const { libraryHas, openArtist } = await import("./openArtist");

const pools = [
  {
    udn: "nas",
    artists: [{ title: "Only A Name" }],
    albums: [{ title: "Paper Moons", artist: "Glass Orchard" }],
    tracks: [{ title: "Low Water", artist: "Isola; Tern Vale", artists: ["Isola", "Tern Vale"] }],
  },
] as unknown as MediaIndexPools[];

beforeEach(() => {
  h.pools = pools;
  h.state.mediaIndex = [{ state: "ready" }];
  h.state.openArtistInLibrary.mockReset();
  h.state.setLinerHold.mockReset();
});

describe("where an artist's name leads", () => {
  it("is their Library page where the library has an album or a track of theirs", async () => {
    for (const name of ["Glass Orchard", "tern vale "]) await openArtist(name);
    expect(h.state.openArtistInLibrary.mock.calls).toEqual([["Glass Orchard"], ["tern vale "]]);
    expect(h.state.setLinerHold).not.toHaveBeenCalled();
  });

  it("is their Liner Notes where it has nothing of theirs, or no library at all", async () => {
    await openArtist("Only A Name");
    h.pools = [];
    await openArtist("Glass Orchard");
    expect(h.state.setLinerHold.mock.calls).toEqual([
      [{ artist: "Only A Name" }],
      [{ artist: "Glass Orchard" }],
    ]);
    expect(h.state.openArtistInLibrary).not.toHaveBeenCalled();
    expect(libraryHas(pools, "Only A Name")).toBe(false);
  });

  it("is the Library while one is being read, when nobody can say", async () => {
    h.state.mediaIndex = [{ state: "building" }];
    h.pools = [];
    await openArtist("Glass Orchard");
    expect(h.state.openArtistInLibrary).toHaveBeenCalledWith("Glass Orchard");
  });
});
