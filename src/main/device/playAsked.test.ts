import { describe, expect, it } from "vitest";
import { commandAsksForMusic, queueWritePlays } from "./playAsked";

describe("what asks for music", () => {
  it("counts what starts, resumes or moves it on", () => {
    for (const cmd of [
      { type: "play" },
      { type: "nextTrack" },
      { type: "previousTrack" },
      { type: "seek", positionSecs: 30 },
      { type: "playQueueId", queueId: 4 },
      { type: "recallPreset", presetId: 2 },
      { type: "resumeHeld" },
      { type: "setSource", sourceId: "IR" },
      { type: "power", power: "ON" },
    ] as const)
      expect(commandAsksForMusic(cmd, "play"), cmd.type).toBe(true);
  });

  it("never counts a pause, whichever button makes it", () => {
    expect(commandAsksForMusic({ type: "pause" }, "play")).toBe(false);
    expect(commandAsksForMusic({ type: "stop" }, "play")).toBe(false);
    expect(commandAsksForMusic({ type: "togglePlayback" }, "play")).toBe(false);
    expect(commandAsksForMusic({ type: "togglePlayback" }, "buffering")).toBe(false);
    expect(commandAsksForMusic({ type: "togglePlayback" }, "pause")).toBe(true);
    expect(commandAsksForMusic({ type: "togglePlayback" }, null)).toBe(true);
  });

  it("never counts the volume, standby or the queue's upkeep", () => {
    for (const cmd of [
      { type: "setVolumePercent", percent: 20 },
      { type: "setMute", mute: true },
      { type: "power", power: "NETWORK" },
      { type: "queueClear" },
      { type: "setRepeat", mode: "all" },
    ] as const)
      expect(commandAsksForMusic(cmd, "pause"), cmd.type).toBe(false);
    expect(queueWritePlays("APPEND")).toBe(false);
    expect(queueWritePlays("PLAY_NEXT")).toBe(false);
    expect(queueWritePlays("REPLACE")).toBe(true);
    expect(queueWritePlays("PLAY_NOW")).toBe(true);
    expect(queueWritePlays("PLAY_FROM_HERE")).toBe(true);
  });
});
