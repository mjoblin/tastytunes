/**
 * The booklet's pages asked for ahead of being turned to: each asked once through main and kept,
 * so a turn finds its pages at hand; one that didn't come is let go and asked again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchArt = vi.fn<(url: string) => Promise<{ dataUrl: string } | null>>();
vi.mock("@/api", () => ({ tt: { fetchArt: (url: string) => fetchArt(url) } }));
const { preloadScans, scanPicture, scanReady } = await import("./scans");

describe("the booklet's pages asked ahead", () => {
  beforeEach(() => fetchArt.mockReset());

  it("asks each page once, and has it at hand when it is turned to", async () => {
    fetchArt.mockImplementation((url) =>
      Promise.resolve({ dataUrl: `data:image/jpeg;base64,${url}` }),
    );
    expect(scanReady("page-5")).toBeUndefined();
    expect(await preloadScans(["page-5", "page-6"])).toBe(2);
    expect(await preloadScans(["page-5", "page-6"])).toBe(2);
    expect(fetchArt).toHaveBeenCalledTimes(2);
    expect(scanReady("page-5")).toBe("data:image/jpeg;base64,page-5");
  });

  it("lets a page that didn't come go, so the next ask tries again", async () => {
    fetchArt
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ dataUrl: "data:image/jpeg;base64,x" });
    expect(await preloadScans(["page-9"])).toBe(0);
    expect(scanReady("page-9")).toBeUndefined();
    expect(await preloadScans(["page-9"])).toBe(1);
    expect(fetchArt).toHaveBeenCalledTimes(2);
    expect(scanReady("page-9")).toBe("data:image/jpeg;base64,x");
  });
});

describe("scans asked for at once", () => {
  // no value handed back: vitest would run the mock as the hook's cleanup
  beforeEach(() => {
    fetchArt.mockReset();
  });
  /** Asks left unanswered until told, in the order they went out. */
  const held = (): { asked: string[]; answer: (url: string) => Promise<void> } => {
    const asked: string[] = [];
    const answers = new Map<string, (got: null) => void>();
    fetchArt.mockImplementation((url) => {
      asked.push(url);
      return new Promise((resolve) => answers.set(url, resolve));
    });
    const answer = async (url: string): Promise<void> => {
      answers.get(url)?.(null);
      await new Promise((r) => setTimeout(r, 0));
    };
    return { asked, answer };
  };

  it("are three at most, a page being shown ahead of those asked for before their turn", async () => {
    const { asked, answer } = held();
    const all = [
      scanPicture("s1", true),
      scanPicture("s2", true),
      preloadScans(["s3", "s4", "s5"]),
    ];
    expect(asked).toEqual(["s1", "s2", "s3"]);
    // turned to a page still waiting its turn, and to one not asked for yet
    all.push(scanPicture("s5", true));
    await answer("s1");
    expect(asked).toEqual(["s1", "s2", "s3", "s5"]);
    all.push(scanPicture("s6", true));
    await answer("s2");
    expect(asked).toEqual(["s1", "s2", "s3", "s5", "s6"]);
    for (const url of ["s3", "s5", "s6", "s4"]) await answer(url);
    await Promise.all(all);
    // every place is free again
    const next = [scanPicture("t1", true), scanPicture("t2", true), scanPicture("t3", true)];
    expect(asked.slice(-3)).toEqual(["t1", "t2", "t3"]);
    for (const url of ["t1", "t2", "t3"]) await answer(url);
    await Promise.all(next);
  });
});
