import { describe, expect, it } from "vitest";
import { FACT_SEP } from "@/lib/mediaFacts";
import { streamerPatch, streamersToName } from "./scheduleStreamers";

const seen = (udn: string, friendlyName: string, host = "10.0.0.1") => ({
  udn,
  friendlyName,
  model: "EXN100",
  host,
});

describe("the streamers a schedule can name", () => {
  it("are the ones that say who they are, each once, and the one it names already", () => {
    const listed = [seen("a", "Lounge"), seen("uuid:a", "Lounge", "10.0.0.9"), seen("", "Odd one")];
    expect(streamersToName(listed, { udn: "b", name: "Kitchen" })).toEqual([
      { udn: "a", name: "Lounge", detail: `EXN100${FACT_SEP}10.0.0.1` },
      { udn: "b", name: "Kitchen", detail: "" },
    ]);
    expect(streamersToName(listed, { udn: "a", name: "Old name" })).toHaveLength(1);
  });
});

describe("naming another streamer", () => {
  const kitchen = { udn: "b", name: "Kitchen" };
  it("lets the preset go, which was the other streamer's", () => {
    expect(streamerPatch({ streamer: null, presetId: 3 }, kitchen, "a")).toEqual({
      streamer: kitchen,
      presetId: null,
    });
    expect(streamerPatch({ streamer: kitchen, presetId: 3 }, null, "a")).toEqual({
      streamer: null,
      presetId: null,
    });
  });
  it("keeps it when that is the streamer it acted on already", () => {
    expect(streamerPatch({ streamer: null, presetId: 3 }, kitchen, "uuid:b")).toEqual({
      streamer: kitchen,
    });
  });
});
