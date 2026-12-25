import { describe, expect, it } from "vitest";
import { sniffSampleRate } from "./audioHeader";

// Each kind of file as its first bytes give it (checked against ffmpeg's own files of each).
const bytes = (...parts: Array<string | number[]>): Uint8Array =>
  Uint8Array.from(
    parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)),
  );
const le32 = (n: number): number[] => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
const be32 = (n: number): number[] => le32(n).reverse();
const zeros = (n: number): number[] => new Array<number>(n).fill(0);
/** An MP3 frame's first bytes: MPEG-1 layer III at 48 kHz. */
const MP3_48 = [0xff, 0xfb, 0x94, 0x00];
const ogg = (packet: number[]): Uint8Array =>
  bytes("OggS", [0, 2], zeros(20), [1, packet.length], packet, zeros(4), MP3_48, zeros(16));
const chars = (s: string): number[] => [...s].map((c) => c.charCodeAt(0));
const box = (kind: string, ...inside: number[][]): number[] => {
  const body = inside.flat();
  return [...be32(body.length + 8), ...chars(kind), ...body];
};
const mp4 = (rate: number): Uint8Array => {
  // a sound description: its reference, version, channels and bits, then the rate as 16.16
  const mp4a = box("mp4a", zeros(24), [rate >> 8, rate & 255, 0, 0], zeros(8));
  const stsd = box("stsd", zeros(4), be32(1), mp4a);
  const way = box(
    "moov",
    box("mvhd", zeros(100)),
    box("trak", box("mdia", box("minf", box("stbl", stsd)))),
  );
  // the samples hold bytes that pass for an MP3's frame
  return bytes(box("ftyp", chars("M4A "), zeros(4)), box("free", MP3_48, zeros(16)), way);
};

describe("a file's own sample rate", () => {
  it("reads an Ogg by what is inside it: Vorbis its rate, Opus always 48 kHz", () => {
    expect(sniffSampleRate(ogg([1, ...chars("vorbis"), ...zeros(4), 2, ...le32(44100)]))).toBe(
      44100,
    );
    expect(sniffSampleRate(ogg([...chars("OpusHead"), 1, 2, ...zeros(2), ...le32(44100)]))).toBe(
      48000,
    );
    expect(sniffSampleRate(ogg([...chars("Speex   "), ...zeros(12)]))).toBeNull();
  });

  it("reads an MP4's from its sound description, and a bare AAC stream's from its frame", () => {
    expect(sniffSampleRate(mp4(44100))).toBe(44100);
    expect(sniffSampleRate(bytes([0xff, 0xf1, 0x50, 0x40, 0, 0, 0, 0, 0], MP3_48, zeros(9)))).toBe(
      44100,
    );
  });

  it("gives none for an AAC whose header may name half its rate, never an MP3's found inside it", () => {
    expect(sniffSampleRate(mp4(22050))).toBeNull();
  });

  it("still finds an MP3's by its frames, past an ID3 tag", () => {
    expect(sniffSampleRate(bytes(MP3_48, zeros(60)))).toBe(48000);
    expect(
      sniffSampleRate(bytes("ID3", [4, 0, 0, 0, 0, 0, 20], zeros(20), MP3_48, zeros(60))),
    ).toBe(48000);
  });
});
