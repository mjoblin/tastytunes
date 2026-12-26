import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PICTURE = { dataUrl: "data:image/jpeg;base64,UElD", width: 1400, height: 1400 };
let answer: typeof PICTURE | null = null;
const embeddedArt = vi.fn(() => Promise.resolve(answer));
vi.mock("@/api", () => ({ tt: { embeddedArt } }));
vi.mock("@/store", () => ({ useStore: () => null }));

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  embeddedArt.mockClear();
});
afterEach(() => vi.useRealTimers());
const query = { serverUdn: "udn-1", objectId: "track-1" };

describe("the picture in a file, asked for by every surface showing it", () => {
  it("is asked for once while there is one", async () => {
    const { embedded } = await import("./bestArt");
    answer = PICTURE;
    expect(await embedded(query)).toEqual(PICTURE);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(await embedded(query)).toEqual(PICTURE);
    expect(embeddedArt).toHaveBeenCalledTimes(1);
  });

  it("is asked for again a minute after none came, the media server perhaps awake by then", async () => {
    const { embedded } = await import("./bestArt");
    answer = null;
    expect(await embedded(query)).toBeNull();
    expect(await embedded(query)).toBeNull();
    expect(embeddedArt).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    answer = PICTURE;
    expect(await embedded(query)).toEqual(PICTURE);
    expect(embeddedArt).toHaveBeenCalledTimes(2);
  });
});
