import { describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/model";
import { EARLIER_NAMES, withTodaysNames } from "./earlierNames";
import type { ToolContext, ToolImpl } from "./toolkit";

vi.mock("../../data/persist", () => ({ getSettings: () => DEFAULT_SETTINGS }));
vi.mock("../../media/upnpBrowser", () => ({}));
vi.mock("../../media/mediaIndex", () => ({ pools: () => [], poolsKept: () => [] }));
vi.mock("../../media/resolveContent", () => ({ indexFinder: () => () => null }));

const { deviceTools } = await import("./deviceTools");
const { editTools } = await import("./editTools");
const { historyTools } = await import("./historyTools");
const { collectionTools } = await import("./collectionTools");
const { audioTools } = await import("./audioTools");
const { libraryTools } = await import("./libraryTools");

// the schemas alone are read: no tool is called
const ctx = { dm: {} } as unknown as ToolContext;
const tools: Record<string, ToolImpl> = {
  ...deviceTools(ctx),
  ...editTools(ctx),
  ...historyTools(ctx),
  ...collectionTools(ctx),
  ...audioTools(ctx),
  ...libraryTools(ctx),
};

const call = (name: string, args: unknown): unknown => ({
  jsonrpc: "2.0",
  id: 1,
  method: "tools/call",
  params: { name, arguments: args },
});

describe("a call saved under an argument's earlier name", () => {
  it("is read by today's: a preset's number, a volume, a streamer", () => {
    expect(withTodaysNames(call("recall_preset", { id: 3 }))).toEqual(
      call("recall_preset", { preset_id: 3 }),
    );
    expect(withTodaysNames(call("set_volume", { device: "Kitchen", percent: 30 }))).toEqual(
      call("set_volume", { device: "Kitchen", volume_percent: 30 }),
    );
    expect(withTodaysNames(call("save_playing_to_preset", { slot: 9, overwrite: true }))).toEqual(
      call("save_playing_to_preset", { preset_id: 9, overwrite: true }),
    );
    expect(withTodaysNames([call("history_top", { streamer: "Den", by: "artist" })])).toEqual([
      call("history_top", { device: "Den", by: "artist" }),
    ]);
  });

  it("leaves everything else as it came", () => {
    // an id that is a queue item's, a playlist's or a source's own
    for (const same of [
      call("play_queue_item", { id: 3 }),
      call("recall_preset", { preset_id: 3 }),
      call("recall_preset", { id: 3, preset_id: 4 }),
      call("toString", { id: 3 }),
      call("set_volume", undefined),
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      null,
    ])
      expect(withTodaysNames(same)).toEqual(same);
  });

  it("names only tools there are, each taking today's name and no longer the earlier one", () => {
    for (const [tool, names] of Object.entries(EARLIER_NAMES))
      for (const [was, now] of Object.entries(names)) {
        const takes = Object.keys(tools[tool]?.inputSchema ?? {});
        expect(takes, tool).toContain(now);
        expect(takes, tool).not.toContain(was);
      }
  });
});

describe("one name for one thing in every tool", () => {
  it("has no preset, volume or streamer under another name", () => {
    const other = Object.entries(tools).flatMap(([tool, t]) =>
      Object.keys(t.inputSchema ?? {})
        .filter((a) => /^(slot|preset|percent|volume|streamer|host)$/.test(a))
        .map((a) => `${tool}.${a}`),
    );
    expect(other).toEqual([]);
  });
});
