import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { presetVolumeKey } from "@shared/model";
import { type QueueListItem, queueContentHash } from "@shared/smoip";

// The device manager over a stand-in socket that takes what the streamer says, and HTTP verbs that
// answer without a streamer: what the app keeps of a preset slot once it saves something there.
type OnFrame = (frame: { path: string; params: { data: unknown } }) => void;
const wire = vi.hoisted(() => ({ frame: null as unknown as OnFrame }));
vi.mock("./smoipSocket", () => ({
  SmoipSocket: class {
    constructor(
      readonly host: string,
      on: { onFrame: OnFrame },
    ) {
      wire.frame = on.onFrame;
    }
    connect(): void {}
    close(): void {}
    send(): void {}
    isOpen(): boolean {
      return true;
    }
  },
}));
vi.mock("./smoipHttp", () => ({
  queueSavePreset: () => Promise.resolve(),
  zoneSavePreset: () => Promise.resolve(),
  getPresets: () => Promise.resolve(null),
}));

const { DeviceManager } = await import("./deviceManager");
const { getSettings, updateSettings } = await import("../data/persist");

const K = (slot: number): string => presetVolumeKey("uuid:evo", slot);
const item = (id: number, title: string): QueueListItem =>
  ({ id, position: id, metadata: { title, artist: "June Vale", album: "Low Tide" } }) as never;
let dm: InstanceType<typeof DeviceManager>;

beforeEach(() => {
  dm = new DeviceManager();
  dm.connect("10.0.0.9");
  wire.frame({ path: "/system/info", params: { data: { udn: "uuid:evo", name: "Evo" } } });
  updateSettings({
    presetArtists: { [K(5)]: "Dusk Parade", [K(6)]: "The Lanterns" },
    queueSignatures: { [K(5)]: "2:older", [K(6)]: "3:other" },
  });
});
afterEach(() => dm.disconnect());

it("knows a queue saved over another by its own tracks, whoever asked for the save", async () => {
  const items = [item(1, "Low Tide"), item(2, "Atlas")];
  wire.frame({ path: "/queue/list", params: { data: { items, total: 2 } } });
  await dm.command({ type: "queueSavePreset", slot: 5, name: "Evening" });
  expect(getSettings().queueSignatures).toEqual({
    [K(5)]: queueContentHash(items),
    [K(6)]: "3:other",
  });
  expect(getSettings().presetArtists).toEqual({ [K(6)]: "The Lanterns" });
});

it("lets go of the album and the queue a slot held when what plays is saved over them", async () => {
  await dm.command({ type: "zoneSavePreset", slot: 5 });
  expect(getSettings().presetArtists).toEqual({ [K(6)]: "The Lanterns" });
  expect(getSettings().queueSignatures).toEqual({ [K(6)]: "3:other" });
});
