import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaIndexPools } from "@shared/model";

const h = vi.hoisted(() => ({ pools: [] as unknown[] }));
vi.mock("@/hooks/useIndexPools", () => ({ poolsNow: () => Promise.resolve(h.pools) }));
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const { useStore } = await import("@/store");
const { libraryHas, openArtist } = await import("./openArtist");

const pools = [
  {
    udn: "nas",
    artists: [{ title: "Only A Name" }],
    albums: [{ title: "Paper Moons", artist: "Glass Orchard" }],
    tracks: [{ title: "Low Water", artist: "Isola; Tern Vale", artists: ["Isola", "Tern Vale"] }],
  },
] as unknown as MediaIndexPools[];

/** Where the app is: its screen, the artist it shows there, and the screens Back retraces. */
const at = () => {
  const s = useStore.getState();
  const shown = s.screen === "library" ? s.libraryTarget : s.linerHold;
  return [
    s.screen,
    shown && "artist" in shown ? shown.artist : null,
    s.navBackStack.map((e) => e.screen),
  ];
};

beforeEach(() => {
  h.pools = pools;
  useStore.setState({
    mediaIndex: [{ state: "ready" }] as never,
    screen: "queue",
    libraryTarget: null,
    linerHold: null,
    linerTab: "track",
    navBackStack: [],
    navForwardStack: [],
  });
});

describe("where an artist's name leads", () => {
  it("is their Library page where the library has an album or a track of theirs", async () => {
    await openArtist("Glass Orchard");
    expect(at()).toEqual(["library", "Glass Orchard", ["queue"]]);
    // by the library's own name for them, however the name came
    await openArtist("tern vale ");
    expect(at().slice(0, 2)).toEqual(["library", "Tern Vale"]);
  });

  it("is their Liner Notes, opened from any screen, where it has nothing of theirs", async () => {
    await openArtist("Only A Name");
    expect(at()).toEqual(["liner-notes", "Only A Name", ["queue"]]);
    expect(useStore.getState().linerTab).toBe("artist");
    expect(libraryHas(pools, "Only A Name")).toBe(false);
  });

  it("is their Liner Notes with no library at all, and a step Back retraces from there", async () => {
    h.pools = [];
    useStore.setState({ screen: "liner-notes" });
    await openArtist("Glass Orchard");
    expect(at()).toEqual(["liner-notes", "Glass Orchard", ["liner-notes"]]);
  });

  it("is the Library while one is being read, when nobody can say", async () => {
    useStore.setState({ mediaIndex: [{ state: "building" }] as never });
    h.pools = [];
    await openArtist("Glass Orchard");
    expect(at().slice(0, 2)).toEqual(["library", "Glass Orchard"]);
  });
});
