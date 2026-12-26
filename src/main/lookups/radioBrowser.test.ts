import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "@shared/model";

const settings = { ...DEFAULT_SETTINGS };
vi.mock("../data/persist", () => ({ getSettings: () => settings }));
const answer = vi.fn<(url: string) => Promise<Response>>();
const { radioByTags, radioFind, radioSearch, radioTop } = await import("./radioBrowser");

const station = (name: string, clickcount = 1): Record<string, unknown> => ({
  stationuuid: name,
  name,
  url_resolved: `http://stream.test/${name}`,
  clickcount,
});
const answers = (rows: unknown[], status = 200): Response =>
  new Response(JSON.stringify(rows), { status });
const find = (): ReturnType<typeof radioFind> =>
  radioFind({ name: "jazz", order: "clickcount", limit: 10, offset: 0 });

describe("the station directory", () => {
  beforeEach(() => {
    settings.radioDirectory = true;
    answer.mockReset();
    vi.stubGlobal("fetch", (url: string) => answer(String(url)));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("answers an empty list only when it has none", async () => {
    answer.mockImplementation(() => Promise.resolve(answers([])));
    expect(await radioSearch("jazz")).toEqual([]);
    expect(await radioTop()).toEqual([]);
    expect(await radioByTags(["jazz"])).toEqual([]);
    expect(await find()).toEqual([]);
  });

  it("rejects when it can't be reached or answers with an error, whatever was asked", async () => {
    for (const failing of [
      () => Promise.reject(new TypeError("fetch failed")),
      () => Promise.resolve(answers([], 503)),
    ]) {
      answer.mockImplementation(failing);
      await expect(radioSearch("jazz")).rejects.toThrow();
      await expect(radioTop()).rejects.toThrow();
      await expect(radioByTags(["jazz", "bebop"])).rejects.toThrow();
      await expect(find()).rejects.toThrow();
    }
  });

  it("keeps the stations of the tags that answered", async () => {
    answer.mockImplementation((url) =>
      Promise.resolve(
        url.includes("bebop")
          ? answers([], 503)
          : answers([station("Quiet", 1), station("Loud", 9)]),
      ),
    );
    expect((await radioByTags(["jazz", "bebop"])).map((s) => s.name)).toEqual(["Loud", "Quiet"]);
  });

  it("asks nothing with the setting off", async () => {
    settings.radioDirectory = false;
    expect(await radioSearch("jazz")).toEqual([]);
    expect(await radioByTags(["jazz"])).toEqual([]);
    expect(answer).not.toHaveBeenCalled();
  });
});
