import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NOTES_UNANSWERED } from "@shared/model";
import { askOnce, askWhileShown, wentUnanswered, type Asked } from "./askAgain";
import { SCOUT_MS } from "./backAgain";
import { NOTES_RETRY_MS } from "./notesRetry";
import { recall } from "./rememberedAnswers";

type Album = { title: string; incomplete?: boolean };
const none = null;

/** Asks with the answers given in turn (the last repeating), and what the view was shown. */
function asking(
  key: string,
  answers: ReadonlyArray<Album | null | typeof NOTES_UNANSWERED | Error>,
): { asked: () => number; shown: Array<Asked<Album>>; stop: () => void } {
  let asked = 0;
  const shown: Array<Asked<Album>> = [];
  const stop = askWhileShown<Album>(
    "t-again",
    key,
    () => {
      const a = answers[Math.min(asked++, answers.length - 1)];
      return a instanceof Error ? Promise.reject(a) : Promise.resolve(a);
    },
    (got) => shown.push(got),
  );
  return { asked: () => asked, shown, stop };
}
const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);
const [first, second] = NOTES_RETRY_MS;

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("a lookup asked again while it is shown", () => {
  it("shows an answer, or none on record, and asks no more", async () => {
    const one = asking("answered", [{ title: "Parklife" }]);
    const nothing = asking("none", [none]);
    await settle();
    await vi.advanceTimersByTimeAsync(first + second);
    expect(one.shown).toEqual([
      { key: "answered", value: { title: "Parklife" }, unanswered: null, partial: null },
    ]);
    expect(nothing.shown).toEqual([{ key: "none", value: null, unanswered: null, partial: null }]);
    expect([one.asked(), nothing.asked()]).toEqual([1, 1]);
  });

  it("says MusicBrainz didn't answer, never none, and shows the answer once it comes", async () => {
    const a = asking("busy", [NOTES_UNANSWERED, { title: "Parklife" }]);
    await settle();
    expect(a.shown).toEqual([{ key: "busy", value: null, unanswered: "again", partial: null }]);
    expect(wentUnanswered("t-again", "busy")).toBe(true);
    await vi.advanceTimersByTimeAsync(first);
    expect(a.shown.at(-1)).toEqual({
      key: "busy",
      value: { title: "Parklife" },
      unanswered: null,
      partial: null,
    });
    expect(wentUnanswered("t-again", "busy")).toBe(false);
    expect(recall("t-again", "busy")).toEqual({ title: "Parklife" });
  });

  it("says so when its waits are spent, and is asked once more every so often, still saying it", async () => {
    const a = asking("away", [NOTES_UNANSWERED]);
    await settle();
    await vi.advanceTimersByTimeAsync(first + second);
    expect(a.shown.map((s) => s.unanswered)).toEqual(["again", "again", "spent"]);
    await vi.advanceTimersByTimeAsync(2 * SCOUT_MS);
    expect(a.asked()).toBe(5);
    expect(a.shown.at(-1)?.unanswered).toBe("spent");
    a.stop();
    await vi.advanceTimersByTimeAsync(2 * SCOUT_MS);
    expect(a.asked()).toBe(5);
  });

  it("is asked as soon as MusicBrainz answers anything, once its waits are spent", async () => {
    const a = asking("back", [
      NOTES_UNANSWERED,
      NOTES_UNANSWERED,
      NOTES_UNANSWERED,
      { title: "Blur" },
    ]);
    await settle();
    await vi.advanceTimersByTimeAsync(first + second);
    expect(a.shown.at(-1)?.unanswered).toBe("spent");
    await askOnce("t-again", "another", () => Promise.resolve({ title: "Leisure" }));
    await settle();
    expect(a.shown.at(-1)).toEqual({
      key: "back",
      value: { title: "Blur" },
      unanswered: null,
      partial: null,
    });
  });

  it("asks no more once the view has gone, an answer still on its way kept for the next visit", async () => {
    const left = asking("left", [NOTES_UNANSWERED, { title: "Parklife" }]);
    await settle();
    left.stop();
    await vi.advanceTimersByTimeAsync(first + second);
    expect(left.asked()).toBe(1);
    const back = asking("left", [{ title: "Parklife" }]);
    back.stop();
    await settle();
    expect(back.shown).toEqual([]);
    expect(recall("t-again", "left")).toEqual({ title: "Parklife" });
    expect(wentUnanswered("t-again", "left")).toBe(false);
  });

  it("leaves what was had standing over an ask that went unanswered, and says nothing", async () => {
    asking("had", [{ title: "Parklife" }]).stop();
    await settle();
    const a = asking("had", [NOTES_UNANSWERED]);
    await settle();
    expect(a.shown).toEqual([
      { key: "had", value: { title: "Parklife" }, unanswered: null, partial: null },
    ]);
    a.stop();
  });

  it("shows an answer that came in part and asks again until it is whole, or its waits are spent", async () => {
    const part = { title: "Parklife", incomplete: true };
    const a = asking("part", [part, NOTES_UNANSWERED, { title: "Parklife" }]);
    await settle();
    expect(a.shown).toEqual([{ key: "part", value: part, unanswered: null, partial: "again" }]);
    // the next ask went unanswered: the part stands, and another is coming
    await vi.advanceTimersByTimeAsync(first);
    expect(a.shown.at(-1)).toEqual({
      key: "part",
      value: part,
      unanswered: null,
      partial: "again",
    });
    await vi.advanceTimersByTimeAsync(second);
    expect(a.shown.at(-1)?.value).toEqual({ title: "Parklife" });
    expect(a.shown.at(-1)?.partial).toBeNull();
    const b = asking("parts", [part]);
    await settle();
    await vi.advanceTimersByTimeAsync(first + second);
    expect(b.shown.map((s) => s.partial)).toEqual(["again", "again", "spent"]);
    // and once more every so often, still in part
    await vi.advanceTimersByTimeAsync(SCOUT_MS);
    expect(b.asked()).toBe(4);
    expect(b.shown.at(-1)?.partial).toBe("spent");
    b.stop();
  });

  it("reads one ask apart: answered, MusicBrainz's silence, and an ask that failed on its way", async () => {
    const read = async (ask: () => Promise<string | null | typeof NOTES_UNANSWERED>) =>
      askOnce("once", "k", ask);
    expect(await read(() => Promise.resolve(NOTES_UNANSWERED))).toEqual({
      value: null,
      answered: false,
      unanswered: true,
    });
    expect(wentUnanswered("once", "k")).toBe(true);
    // a failure on its way leaves what MusicBrainz last did as it was
    expect(await read(() => Promise.reject(new Error("busy")))).toEqual({
      value: null,
      answered: false,
      unanswered: false,
    });
    expect(wentUnanswered("once", "k")).toBe(true);
    expect(await read(() => Promise.resolve("told"))).toEqual({
      value: "told",
      answered: true,
      unanswered: false,
    });
    expect(wentUnanswered("once", "k")).toBe(false);
    // the silence after an answer keeps what was had
    expect((await read(() => Promise.resolve(NOTES_UNANSWERED))).value).toBe("told");
  });

  it("asks again after a failure on its way, saying nothing of MusicBrainz", async () => {
    const a = asking("failed", [new Error("429"), { title: "Parklife" }]);
    await settle();
    expect(a.shown).toEqual([{ key: "failed", value: null, unanswered: null, partial: null }]);
    expect(wentUnanswered("t-again", "failed")).toBe(false);
    await vi.advanceTimersByTimeAsync(first);
    expect(a.shown.at(-1)?.value).toEqual({ title: "Parklife" });
  });
});
