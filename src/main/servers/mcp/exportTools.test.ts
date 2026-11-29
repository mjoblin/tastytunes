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
