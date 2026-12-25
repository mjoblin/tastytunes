/**
 * The deck scenes' picture: decoded once per address and kept, and one that didn't come asked for
 * again after a beat and a longer one, as the wash's is, and at the next ask after those. And the
 * uptick a frame carries.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fetchArt = vi.fn<(url: string) => Promise<{ dataUrl: string } | null>>();
vi.mock("@/api", () => ({ tt: { fetchArt: (url: string) => fetchArt(url) } }));
/** A picture that decodes, as a browser's does. */
class Picture {
  src = "";
  decode(): Promise<void> {
    return Promise.resolve();
  }
}
vi.stubGlobal("Image", Picture);
const { artImage, SceneFeed } = await import("./feed");
const { useStore } = await import("@/store");

const COVER = { dataUrl: "data:image/png;base64,iVBOR" };

describe("the deck scenes' picture", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    fetchArt.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("asks for a picture that didn't come again after a beat, and keeps it once it does", async () => {
    fetchArt.mockResolvedValueOnce(null).mockResolvedValue(COVER);
    const asked = artImage("/art/0000000000000000000000b1");
    await vi.advanceTimersByTimeAsync(2_999);
    expect(fetchArt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const img = await asked;
    expect(img?.src).toBe(COVER.dataUrl);
    expect(await artImage("/art/0000000000000000000000b1")).toBe(img);
    expect(fetchArt).toHaveBeenCalledTimes(2);
  });

  it("asks at 3 s and 10 s, then lets the miss go for the next ask", async () => {
    fetchArt.mockResolvedValueOnce(null).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    fetchArt.mockResolvedValue(COVER);
    const asked = artImage("/art/0000000000000000000000b2");
    await vi.advanceTimersByTimeAsync(13_000);
    expect(fetchArt).toHaveBeenCalledTimes(3);
    expect(await asked).toBeNull();
    expect((await artImage("/art/0000000000000000000000b2"))?.src).toBe(COVER.dataUrl);
    expect(fetchArt).toHaveBeenCalledTimes(4);
  });

  it("draws a picture already in hand as it is, never asking for it", async () => {
    const inHand = "data:image/jpeg;base64,/9j/4AAQ";
    expect((await artImage(inHand))?.src).toBe(inHand);
    expect(fetchArt).not.toHaveBeenCalled();
  });
});

describe("the uptick a frame carries", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { documentElement: { classList: { contains: () => false } } });
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const none = new Float32Array(0);
  /** The frames of a song with an uptick 18 s in, a tenth apart, from 17.5 s to 23 s. */
  const frames = (tier: "off" | "strict") => {
    const feed = new SceneFeed();
    feed.setAnalysis({
      rms: Float32Array.of(0.1, 0.2),
      strip: null,
      onsets: null,
      features: {
        beats: null,
        sections: null,
        chroma: null,
        key: null,
        changes: none,
        stereo: null,
        timbre: null,
        silences: none,
        drops: { buildFrom: none, at: none, strength: none, chill: none, breath: none, cut: none },
        upticks: { at: Float32Array.of(18), strength: Float32Array.of(0.7) },
      },
    } as unknown as Parameters<InstanceType<typeof SceneFeed>["setAnalysis"]>[0]);
    feed.dropTier = tier;
    useStore.setState({
      playState: { state: "play", metadata: { duration: 200 } } as never,
      playhead: { secs: 17.5, at: Date.now() },
    });
    return Array.from({ length: 56 }, (_, i) => {
      if (i) vi.advanceTimersByTime(100);
      const f = feed.frame(1000 + i * 100, 100, 100, false);
      return { at: f.position, uptick: f.uptick, lift: f.lift };
    });
  };

  it("comes with the moment, once, fades over four seconds and is never told of ahead", () => {
    const all = frames("strict");
    expect(all.filter((f) => f.uptick?.onUptick)).toHaveLength(1);
    expect(all.filter((f) => f.at < 18 && f.uptick)).toHaveLength(0);
    const told = all.filter((f) => f.uptick).map((f) => f.uptick!.release);
    expect(told[0]).toBeGreaterThan(0.95);
    expect(told.at(-1)).toBeLessThan(0.05);
    expect(told).toEqual([...told].sort((a, b) => b - a));
    expect(all.at(-1)!.uptick).toBeNull();
  });

  it("lifts softly: from nothing, up within a second, then down all the way", () => {
    const all = frames("strict");
    expect(all.filter((f) => f.at < 18).every((f) => f.lift === 0)).toBe(true);
    // eased, never a jump: no frame moves it by more than a third
    const steps = all.slice(1).map((f, i) => Math.abs(f.lift - all[i].lift));
    expect(Math.max(...steps)).toBeLessThan(0.34);
    const top = all.reduce((a, b) => (b.lift > a.lift ? b : a));
    expect(top.lift).toBeGreaterThan(0.75);
    expect(top.at).toBeLessThan(19);
    const after = all.filter((f) => f.at > top.at).map((f) => f.lift);
    expect(after).toEqual([...after].sort((a, b) => b - a));
    expect(after.at(-1)).toBeLessThan(0.2);
  });

  it("is quiet with the drops off", () => {
    expect(frames("off").some((f) => f.uptick || f.lift > 0)).toBe(false);
  });
});
