import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as http from "./smoipHttp";

// EVERY WRITE AS THE STREAMER IS SENT IT. The firmware runs a command with parameters missing by its
// own defaults (a preset saved into the next free slot), so each is held here to the letter, and a
// refusal is an error, never taken for done.
const asked: Array<{ method: string; url: string; body?: unknown }> = [];
let answer: () => Response;
beforeEach(() => {
  asked.length = 0;
  answer = () => new Response("{}");
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    expect(init.signal).toBeInstanceOf(AbortSignal);
    asked.push({
      method: init.method ?? "GET",
      url: url.replace("http://10.0.0.9/smoip", ""),
      ...(init.body != null && { body: JSON.parse(init.body as string) as unknown }),
    });
    return Promise.resolve(answer());
  });
});
afterEach(() => vi.unstubAllGlobals());
const H = "10.0.0.9";

const WRITES: Array<[string, () => Promise<void>, (typeof asked)[number]]> = [
  [
    "a queue entry removed",
    () => http.queueDelete(H, 7),
    { method: "POST", url: "/queue/delete", body: { ids: [7] } },
  ],
  [
    "the queue cleared",
    () => http.queueClear(H),
    { method: "POST", url: "/queue/delete", body: { start: 0, delete_all: true } },
  ],
  [
    "a queue entry moved",
    () => http.queueMove(H, 7, 3, 0),
    { method: "POST", url: "/queue/move", body: { id: 7, from: 3, to: 0 } },
  ],
  [
    "a preset deleted",
    () => http.presetDelete(H, 91),
    { method: "POST", url: "/presets/delete", body: { preset: 91 } },
  ],
  [
    "a preset moved",
    () => http.presetMove(H, 91, 92),
    { method: "POST", url: "/presets/move", body: { from: 91, to: 92 } },
  ],
  [
    "a preset renamed",
    () => http.presetRename(H, 91, "Rock & Roll +1"),
    { method: "GET", url: "/presets/rename?preset=91&name=Rock%20%26%20Roll%20%2B1" },
  ],
  [
    "the queue saved to a slot",
    () => http.queueSavePreset(H, 91, "My mix"),
    { method: "GET", url: "/queue/save_preset?preset=91&name=My%20mix" },
  ],
  [
    "the queue saved, unnamed",
    () => http.queueSavePreset(H, 91, null),
    { method: "GET", url: "/queue/save_preset?preset=91" },
  ],
  [
    "what's playing saved to a slot",
    () => http.zoneSavePreset(H, 91),
    { method: "GET", url: "/zone/save_preset?preset=91" },
  ],
  [
    "a station played",
    () => http.streamRadio(H, "http://a.test/s?b=1&c=2", "Jazz FM"),
    {
      method: "GET",
      url: "/stream/radio?zone=ZONE1&url=http%3A%2F%2Fa.test%2Fs%3Fb%3D1%26c%3D2&name=Jazz%20FM",
    },
  ],
];

describe("a write to the streamer", () => {
  it.each(WRITES)("%s", async (_what, write, sent) => {
    await write();
    expect(asked).toEqual([sent]);
  });

  it.each(WRITES)("%s: refused, it fails", async (_what, write) => {
    answer = () => new Response("no", { status: 400 });
    await expect(write()).rejects.toThrow("HTTP 400");
  });
});

const READS: Array<[string, () => Promise<unknown>, string]> = [
  ["its tone controls", () => http.getAudioSpec(H), "/zone/audio/spec?zone=ZONE1"],
  ["its display", () => http.getDisplaySpec(H), "/system/display/spec"],
  ["its power", () => http.getPowerSpec(H), "/system/power/spec"],
  ["its presets", () => http.getPresets(H), "/presets/list"],
];
describe("what the streamer says of", () => {
  it.each(READS)(
    "%s: its answer's data, and nothing for any other answer",
    async (_w, read, url) => {
      answer = () => Response.json({ data: { a: 1 } });
      expect(await read()).toEqual({ a: 1 });
      expect(asked).toEqual([{ method: "GET", url }]);
      for (const other of [
        () => new Response("gone", { status: 404 }),
        () => Response.json({ data: { a: 1 } }, { status: 500 }),
        () => new Response("not json"),
        () => Response.json(null),
        () => Response.json({}),
      ]) {
        answer = other;
        expect(await read()).toBeNull();
      }
    },
  );

  it.each(READS.slice(0, 3))("%s: nothing when it can't be reached", async (_w, read) => {
    answer = () => {
      throw new TypeError("fetch failed");
    };
    expect(await read()).toBeNull();
  });
});
