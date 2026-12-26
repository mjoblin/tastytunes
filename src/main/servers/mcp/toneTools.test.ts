import { expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/model";
import { commandFrames } from "../../device/commandFrames";
import type { ToolContext } from "./toolkit";

vi.mock("../../data/persist", () => ({ getSettings: () => DEFAULT_SETTINGS }));
vi.mock("../../media/mediaIndex", () => ({ pools: () => [], poolsKept: () => [] }));

const { audioTools } = await import("./audioTools");

it("set_tilt and set_balance say the value the streamer was sent, held to its range", async () => {
  const sent: Record<string, unknown>[] = [];
  const s = {
    audioSpec: { tilt_eq: { minimum: -10, maximum: 10 }, balance: { minimum: -15, maximum: 15 } },
    zoneAudio: { tilt_eq: { enabled: true, intensity: 0 } },
  };
  const tools = audioTools({
    connected: () => s,
    dm: {
      command: (cmd: Parameters<typeof commandFrames>[0]) => {
        for (const f of commandFrames(cmd, s as never) ?? []) sent.push(f.params);
        return Promise.resolve();
      },
    },
  } as unknown as ToolContext);
  const said = async (tool: string, args: Record<string, unknown>): Promise<string> =>
    ((await tools[tool].handler(args)).content[0] as { text: string }).text;
  expect(await said("set_tilt", { intensity: 4 })).toBe("Tilt set to 4.");
  expect(await said("set_tilt", { intensity: 40 })).toBe(
    "Tilt set to 10, as far as it goes on this streamer.",
  );
  expect(await said("set_balance", { balance: -99 })).toBe(
    "Balance set to -15, as far as it goes on this streamer.",
  );
  expect(sent.map((p) => p.tilt_intensity ?? p.balance)).toEqual([4, 10, -15]);
});
