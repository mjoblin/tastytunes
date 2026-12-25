/**
 * The file's OWN sample rate, read from its header — so the analysis decode
 * can run at native rate and never resample (decodeAudioData resamples to
 * its context's rate; at the device's 48k a 44.1k FLAC came back with a
 * +0.5 dB "peak" and a DR computed on interpolated samples, 2026-09-01).
 * Pure and dependency-free; validated against ffprobe in dev/validate-dr.mjs.
 * Returns null for anything it doesn't recognise (the caller then decodes at
 * a default rate and WITHHOLDS the DR — a citation is never approximated).
 *
 * A FILE THAT SAYS WHAT IT IS IS READ AS THAT ALONE (0.19.0): an MP3 is found by looking for its
 * frames, and looking through an AAC, an Ogg or an Opus file found bytes that passed for one, at a
 * rate that wasn't the file's.
 */
export function sniffSampleRate(u8: Uint8Array): number | null {
  const starts = (s: string, at = 0): boolean =>
    u8.length >= at + s.length && ascii(u8, at, s.length) === s;
  if (starts("fLaC")) return sniffFlac(u8);
  if (starts("RIFF")) return sniffWav(u8);
  if (starts("OggS")) return sniffOgg(u8);
  if (starts("ftyp", 4)) return sniffMp4(u8);
  if (isAdts(u8, 0)) return adtsRate(u8, 0);
  return sniffMp3(u8);
}

/** AAC at a low rate is nearly always the kind whose upper half is rebuilt at twice the rate its
 *  header gives (HE-AAC), so its rate can't be told from the header. */
const aacRate = (rate: number): number | null => (rate >= 32_000 ? rate : null);

/** Ogg: the first packet names the codec inside. Vorbis gives its rate, Opus is always decoded at
 *  48 kHz, and FLAC carries its own header. */
function sniffOgg(u8: Uint8Array): number | null {
  if (u8.length < 28) return null;
  const at = 27 + u8[26];
  if (u8.length >= at + 16 && ascii(u8, at, 7) === "\x01vorbis") {
    const rate = new DataView(u8.buffer, u8.byteOffset, u8.byteLength).getUint32(at + 12, true);
    return rate > 0 ? rate : null;
  }
  if (u8.length >= at + 8 && ascii(u8, at, 8) === "OpusHead") return 48_000;
  if (u8.length >= at + 13 && ascii(u8, at, 5) === "\x7fFLAC")
    return sniffFlac(u8.subarray(at + 9));
  return null;
}

/** The boxes on the way to an MP4's sound description. */
const MP4_WAY = new Set(["moov", "trak", "mdia", "minf", "stbl", "stsd"]);

/** MP4 (AAC, ALAC): the boxes walked to the first sound's description, which gives its rate. */
function sniffMp4(u8: Uint8Array): number | null {
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const walk = (from: number, to: number): number | null => {
    let at = from;
    while (at + 8 <= to) {
      const wide = view.getUint32(at) === 1 && at + 16 <= to;
      const size = wide ? Number(view.getBigUint64(at + 8)) : view.getUint32(at) || to - at;
      const kind = ascii(u8, at + 4, 4);
      const inside = at + (wide ? 16 : 8);
      const end = Math.min(at + size, to);
      if (size < 8) return null;
      if (kind === "mp4a" && inside + 28 <= to) return aacRate(view.getUint16(inside + 24));
      if (kind === "alac" && inside + 28 <= to) return view.getUint16(inside + 24) || null;
      if (MP4_WAY.has(kind)) {
        // the description list's own eight bytes come before the first description
        const found = walk(kind === "stsd" ? inside + 8 : inside, end);
        if (found != null) return found;
      }
      at = end;
    }
    return null;
  };
  return walk(0, u8.length);
}

const ADTS_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025];

/** A bare AAC stream's frame (ADTS): an MP3's sync with the layer bits empty. */
const isAdts = (u8: Uint8Array, at: number): boolean =>
  u8.length > at + 6 && u8[at] === 0xff && (u8[at + 1] & 0xf6) === 0xf0;
const adtsRate = (u8: Uint8Array, at: number): number | null =>
  aacRate(ADTS_RATES[(u8[at + 2] >> 2) & 0x0f] ?? 0);

const ascii = (u8: Uint8Array, at: number, n: number): string =>
  String.fromCharCode(...u8.subarray(at, at + n));

/** "fLaC" then the mandatory first STREAMINFO block: 20 bits of rate at
 *  byte 18 (after min/max block size and min/max frame size). */
function sniffFlac(u8: Uint8Array): number | null {
  if (u8.length < 22 || ascii(u8, 0, 4) !== "fLaC") return null;
  if ((u8[4] & 0x7f) !== 0) return null; // STREAMINFO is required first
  const rate = (u8[18] << 12) | (u8[19] << 4) | (u8[20] >> 4);
  return rate > 0 ? rate : null;
}

/** RIFF/WAVE: walk the chunks to "fmt " and read its little-endian rate. */
function sniffWav(u8: Uint8Array): number | null {
  if (u8.length < 28 || ascii(u8, 0, 4) !== "RIFF" || ascii(u8, 8, 4) !== "WAVE") return null;
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let at = 12;
  while (at + 8 <= u8.length) {
    const id = ascii(u8, at, 4);
    const size = view.getUint32(at + 4, true);
    if (id === "fmt " && at + 12 <= u8.length) {
      const rate = view.getUint32(at + 12, true);
      return rate > 0 ? rate : null;
    }
    at += 8 + size + (size & 1);
  }
  return null;
}

const MP3_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};

/** Skip an ID3v2 tag if present, then the first frame sync carries the
 *  MPEG version and a rate index. */
function sniffMp3(u8: Uint8Array): number | null {
  let at = 0;
  if (u8.length > 10 && ascii(u8, 0, 3) === "ID3") {
    const size =
      ((u8[6] & 0x7f) << 21) | ((u8[7] & 0x7f) << 14) | ((u8[8] & 0x7f) << 7) | (u8[9] & 0x7f);
    at = 10 + size;
    if (isAdts(u8, at)) return adtsRate(u8, at);
  }
  const limit = Math.min(u8.length - 4, at + 65536);
  for (let i = at; i < limit; i++) {
    if (u8[i] !== 0xff || (u8[i + 1] & 0xe0) !== 0xe0) continue;
    const version = (u8[i + 1] >> 3) & 0x03;
    const layer = (u8[i + 1] >> 1) & 0x03;
    const rateIndex = (u8[i + 2] >> 2) & 0x03;
    if (version === 1 || layer === 0 || rateIndex === 3) continue; // reserved values
    const rate = MP3_RATES[version]?.[rateIndex];
    if (rate) return rate;
  }
  return null;
}
