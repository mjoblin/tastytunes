import { describe, expect, it } from "vitest";
import { isMp4, mp4Cover, mp4Index } from "./audioBlocks";

const bytes = (...parts: Array<string | number[] | Uint8Array>): Uint8Array =>
  Uint8Array.from(
    parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : [...p])),
  );
const be = (n: number): number[] => [24, 16, 8, 0].map((s) => (n >>> s) & 0xff);
const box = (type: string, ...body: Array<Uint8Array | number[]>): Uint8Array => {
  const inside = bytes(...body);
  return bytes(be(inside.length + 8), type, inside);
};
const PICTURE = bytes([0xff, 0xd8, 0xff], "a cover");
const tags = (...items: Uint8Array[]): Uint8Array =>
  box(
    "moov",
    box("mvhd", be(0)),
    box("udta", box("meta", be(0), box("hdlr"), box("ilst", ...items))),
  );
const cover = box("covr", box("data", be(13), be(0), PICTURE));
const FTYP = box("ftyp", bytes("M4A "), be(0));
const SOUND = box("mdat", new Uint8Array(5000));

/** The picture a file holds, read as embeddedArt reads it from a head of `held` bytes. */
async function pictureIn(file: Uint8Array, held: number): Promise<[string | null, number]> {
  let read = 0;
  const at = await mp4Index(file.subarray(0, held), (start, end) => {
    read += end - start + 1;
    return Promise.resolve(file.subarray(start, end + 1));
  });
  if (!at) return [null, read];
  const index = file.subarray(at.start, at.end);
  const found = mp4Cover(index);
  const got = found && index.subarray(found.start, found.start + found.length);
  return [got && String.fromCharCode(...got), read];
}
const said = String.fromCharCode(...PICTURE);

describe("an MP4 file's cover", () => {
  it("is found with the index before the sound and after it, the sound never read", async () => {
    const before = bytes(FTYP, tags(cover), SOUND);
    const after = bytes(FTYP, SOUND, tags(box("\u00a9nam", box("data", be(1), be(0))), cover));
    expect(isMp4(before)).toBe(true);
    expect(await pictureIn(before, 1000)).toEqual([said, 0]);
    expect(await pictureIn(after, 100)).toEqual([said, 16]);
  });

  it("is found past sound whose size takes 64 bits", async () => {
    const long = bytes(be(1), "mdat", be(0), be(16 + 5000), new Uint8Array(5000));
    expect((await pictureIn(bytes(FTYP, long, tags(cover)), 100))[0]).toBe(said);
  });

  it("is none without one, without tags, or in a file cut short", async () => {
    expect((await pictureIn(bytes(FTYP, tags(), SOUND), 1000))[0]).toBeNull();
    expect((await pictureIn(bytes(FTYP, box("moov", box("mvhd", be(0)))), 1000))[0]).toBeNull();
    expect((await pictureIn(bytes(FTYP, SOUND), 1000))[0]).toBeNull();
    expect((await pictureIn(bytes(FTYP, be(0), "mdat", new Uint8Array(50)), 1000))[0]).toBeNull();
    expect((await pictureIn(bytes(FTYP, be(3), "free", new Uint8Array(50)), 1000))[0]).toBeNull();
    expect(mp4Cover(box("moov", box("udta", box("meta", be(0)))))).toBeNull();
    expect(isMp4(bytes("fLaC", new Uint8Array(20)))).toBe(false);
  });
});
