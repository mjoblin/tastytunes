import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RadioStation } from "@shared/model";

// A station played from anywhere: what the streamer is sent, and that it is remembered (for Now
// Playing's heart) only once it was sent.
vi.stubGlobal("window", globalThis);
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
const command = vi.hoisted(() => {
  const command = vi.fn<(c: unknown) => Promise<void>>();
  (globalThis as Record<string, unknown>).tastytunes = { command };
  return command;
});
const { playStation, stationLines, stationMenuItems } = await import("./radio");
const { useStore } = await import("@/store");
const jazz = { url: "http://a.test", name: "Jazz FM", favicon: "http://a.test/i.png" };
beforeEach(() => {
  command.mockReset().mockResolvedValue();
  useStore.setState({ lastStation: null });
});

describe("a station played", () => {
  it("is sent with its picture and the directory's id, then remembered", async () => {
    expect(await playStation({ ...jazz, uuid: "u-1" })).toBe(true);
    expect(command).toHaveBeenCalledWith({
      type: "streamRadio",
      url: jazz.url,
      name: jazz.name,
      art: jazz.favicon,
      directoryId: "u-1",
    });
    expect(useStore.getState().lastStation).toEqual({ ...jazz, radioBrowserUuid: "u-1" });
  });

  it("entered by hand has no directory id: its address stands in for one", async () => {
    for (const uuid of [jazz.url, undefined]) {
      await playStation({ ...jazz, uuid });
      expect(command.mock.lastCall![0]).toMatchObject({ directoryId: null });
      expect(useStore.getState().lastStation?.radioBrowserUuid).toBeNull();
    }
  });

  it("that didn't play isn't remembered", async () => {
    command.mockRejectedValue(new Error("no streamer"));
    expect(await playStation(jazz)).toBe(false);
    expect(useStore.getState().lastStation).toBeNull();
  });
});

describe("a station's row", () => {
  it("says its first tags, its country and its quality, leaving out what isn't known", () => {
    const of = (over: Partial<RadioStation>) =>
      stationLines({ tags: "", country: "", codec: "", bitrate: 0, ...over } as RadioStation);
    const full = of({ tags: "jazz, , blues,soul ,funk", country: "NZ", codec: "AAC", bitrate: 96 });
    expect(full.subtitle).toMatch(/jazz.*blues.*soul — NZ$/);
    expect(full.subtitle).not.toContain("funk");
    expect(full.quality).toBe("AAC 96k");
    expect(of({ codec: "MP3" })).toEqual({ subtitle: "", quality: "MP3" });
    expect(of({ country: "NZ" }).subtitle).toBe("NZ");
  });

  it("offers its heart either way, and the save only where there is one", () => {
    const o = { favorited: true, onHeart: () => {} };
    expect(stationMenuItems(o).map((i) => i.label)).toEqual(["Remove from favorites"]);
    expect(
      stationMenuItems({ ...o, favorited: false, onSave: () => {} }).map((i) => i.label),
    ).toEqual(["Add to favorites", "Save to preset…"]);
  });
});
