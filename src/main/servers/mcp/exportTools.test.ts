import { describe, expect, it } from "vitest";
import { AUDIO_TYPE, lookup } from "./exportTools";

describe("what a copied track's answer may be", () => {
  it("is audio, or the plain bytes a server calls every file, never a page", () => {
    for (const t of [
      "audio/flac",
      "audio/x-flac",
      "audio/mpeg",
      "application/ogg",
      "application/x-flac",
      "application/octet-stream",
      "binary/octet-stream",
    ])
      expect(AUDIO_TYPE.test(t)).toBe(true);
    for (const t of ["text/html", "application/json", "image/jpeg", "", "application/zip"])
      expect(AUDIO_TYPE.test(t)).toBe(false);
  });
});

describe("an export's lookup counts only a settled answer", () => {
  it("reads a partial answer (a detail call failed, nothing kept) as didn't answer, then whole once kept", async () => {
    // the album's notes: the detail call failed, so the lookup handed back a partial and kept nothing
    let kept: { title: string; summary: string | null } | null | undefined = undefined;
    const partial = { title: "Blur: The Best Of", summary: null };
    const first = await lookup(
      true,
      true,
      () => kept,
      () => Promise.resolve(partial),
    );
    expect(first).toEqual({ kind: "unreachable" });
    // asked again, the whole answer is kept and read back
    const whole = { title: "Blur: The Best Of", summary: "A greatest hits album by Blur." };
    const second = await lookup(
      true,
      true,
      () => kept,
      () => {
        kept = whole;
        return Promise.resolve(whole);
      },
    );
    expect(second).toEqual({ kind: "found", value: whole });
  });

  it("says a settled none, and an answer already held, as before", async () => {
    let kept: string | null | undefined = undefined;
    expect(
      await lookup(
        true,
        true,
        () => kept,
        () => ((kept = null), Promise.resolve(null)),
      ),
    ).toEqual({
      kind: "none",
    });
    expect(
      await lookup(
        true,
        false,
        () => "held",
        () => Promise.resolve("asked"),
      ),
    ).toEqual({
      kind: "found",
      value: "held",
    });
    expect(
      await lookup(
        true,
        true,
        () => undefined,
        () => Promise.resolve("unreachable" as const),
      ),
    ).toEqual({
      kind: "unreachable",
    });
  });
});

describe("an export's lookup over a held answer that needs a look", () => {
  // an answer saved before its newer facts were read: "behind" until a look fills it
  type Held = { summary: string; behind: boolean };
  const needs = (h: Held): boolean => h.behind;

  it("without fill, writes it as it is and says its newer facts weren't looked up", async () => {
    const got = await lookup<Held>(
      true,
      false,
      () => ({ summary: "held", behind: true }),
      () => Promise.reject(new Error("never asked without fill")),
      needs,
    );
    expect(got).toEqual({
      kind: "found",
      value: { summary: "held", behind: true },
      behind: "not_asked",
    });
  });

  it("with fill, asks again (the path a look takes) and records the whole answer", async () => {
    let kept: Held = { summary: "held", behind: true };
    let asked = 0;
    const got = await lookup<Held>(
      true,
      true,
      () => kept,
      () => {
        asked += 1;
        kept = { summary: "held", behind: false };
        return Promise.resolve(kept);
      },
      needs,
    );
    expect(asked).toBe(1);
    expect(got).toEqual({ kind: "found", value: { summary: "held", behind: false } });
  });

  it("with fill, says the gap when the ask fails or couldn't finish the top-up", async () => {
    const held: Held = { summary: "held", behind: true };
    expect(
      await lookup<Held>(
        true,
        true,
        () => held,
        () => Promise.resolve("unreachable" as const),
        needs,
      ),
    ).toEqual({ kind: "found", value: held, behind: "unreachable" });
    // the top-up's own request failed: the lookup handed the held answer back, unchanged
    expect(
      await lookup<Held>(
        true,
        true,
        () => held,
        () => Promise.resolve(held),
        needs,
      ),
    ).toEqual({
      kind: "found",
      value: held,
      behind: "unreachable",
    });
  });

  it("takes a whole held answer as it is, asking nothing", async () => {
    const got = await lookup<Held>(
      true,
      true,
      () => ({ summary: "whole", behind: false }),
      () => Promise.reject(new Error("never asked")),
      needs,
    );
    expect(got).toEqual({ kind: "found", value: { summary: "whole", behind: false } });
  });
});
