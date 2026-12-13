/**
 * The booklet's pages asked for ahead of being turned to: each asked once through main and kept,
 * so a turn finds its pages at hand; one that didn't come is let go and asked again.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchArt = vi.fn<(url: string) => Promise<{ dataUrl: string } | null>>();
vi.mock("@/api", () => ({ tt: { fetchArt: (url: string) => fetchArt(url) } }));
const { preloadScans, scanReady } = await import("./scans");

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
