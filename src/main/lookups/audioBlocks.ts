import { loggedFetch } from "../netlog";
import type { ServiceId } from "@shared/services";

/**
 * AN AUDIO FILE'S OWN BLOCKS (0.18.0, Liner Notes step 1): the one home for reading what a file
 * carries besides its sound, shared by the picture in its tags (lookups/embeddedArt) and its text
 * tags (lookups/fileTags). A file is read by ranged requests, a window from its start and then
 * exactly the bytes a block needs, never the whole file: FLAC's metadata blocks (a PICTURE, the
 * VORBIS_COMMENT), an ID3v2 tag's frames (APIC, the text frames, TXXX, UFID), and an MP4 file's
 * cover (M4A: Apple Lossless and AAC). An MP4's text tags and ID3v2.2's three-letter frames are not
 * read.
 */

/** A ranged read that survives servers ignoring Range (a 200 with the whole file): the body is
 *  streamed and cancelled once `end` is reached. Null when the server didn't answer. */
export async function readRange(
  service: ServiceId,
  url: string,
  start: number,
  end: number,
): Promise<Uint8Array | null> {
  const res = await loggedFetch(service, url, {
    headers: { Range: `bytes=${start}-${end}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok || !res.body) return null;
  const want = end - start + 1;
  const reader = res.body.getReader() as ReadableStreamDefaultReader<Uint8Array>;
  const chunks: Uint8Array[] = [];
  let got = 0;
  // a 200 means the server sent the file from byte 0: skip `start` bytes
  let skip = res.status === 206 ? 0 : start;
  while (got < want) {
    const r = await reader.read();
    if (r.done || !r.value) break;
    let v: Uint8Array = r.value;
    if (skip > 0) {
      if (v.byteLength <= skip) {
        skip -= v.byteLength;
        continue;
      }
      v = v.subarray(skip);
      skip = 0;
    }
    chunks.push(v);
    got += v.byteLength;
  }
  await reader.cancel().catch(() => {});
  const out = new Uint8Array(Math.min(got, want));
  let at = 0;
  for (const c of chunks) {
    const take = Math.min(c.byteLength, out.byteLength - at);
    out.set(c.subarray(0, take), at);
    at += take;
    if (at >= out.byteLength) break;
  }
  return out;
}

export const ascii = (u8: Uint8Array, at: number, n: number): string =>
  String.fromCharCode(...u8.subarray(at, at + n));
export const be32 = (u8: Uint8Array, at: number): number =>
  ((u8[at] << 24) | (u8[at + 1] << 16) | (u8[at + 2] << 8) | u8[at + 3]) >>> 0;
export const le32 = (u8: Uint8Array, at: number): number =>
  (u8[at] | (u8[at + 1] << 8) | (u8[at + 2] << 16) | (u8[at + 3] << 24)) >>> 0;
const syncsafe = (u8: Uint8Array, at: number): number =>
  ((u8[at] & 0x7f) << 21) |
  ((u8[at + 1] & 0x7f) << 14) |
  ((u8[at + 2] & 0x7f) << 7) |
  (u8[at + 3] & 0x7f);

export const isFlac = (head: Uint8Array): boolean =>
  head.length >= 4 && ascii(head, 0, 4) === "fLaC";
export const isId3 = (head: Uint8Array): boolean =>
  head.length >= 10 && ascii(head, 0, 3) === "ID3";

/** A FLAC metadata block, by where its body sits in the file. */
export interface FlacBlock {
  /** 0 STREAMINFO, 4 VORBIS_COMMENT, 6 PICTURE, … */
  type: number;
  /** Absolute byte offset of the block's body, and its length. */
  body: number;
  length: number;
  last: boolean;
}

/** FLAC's metadata blocks whose headers lie in `head` (read from byte 0), in order. A block whose
 *  body runs past `head` is still listed: its header says where it is and how long. */
export function flacBlocks(head: Uint8Array): FlacBlock[] {
  if (!isFlac(head)) return [];
  const out: FlacBlock[] = [];
  let at = 4;
  for (let guard = 0; guard < 64 && at + 4 <= head.length; guard++) {
    const last = (head[at] & 0x80) !== 0;
    const type = head[at] & 0x7f;
    const length = (head[at + 1] << 16) | (head[at + 2] << 8) | head[at + 3];
    out.push({ type, body: at + 4, length, last });
    if (last) break;
    at = at + 4 + length;
  }
  return out;
}

/** An ID3v2 frame, by where its body sits in the tag. */
export interface Id3Frame {
  id: string;
  body: number;
  length: number;
}

/** ID3v2.3 and v2.4 frames in `tag` (read from the tag's first byte), in order, and the id of a
 *  frame that runs past what `tag` holds, if one does (the walk stops there). v2.2's three-letter
 *  frames are not read. */
export function id3Frames(tag: Uint8Array): { frames: Id3Frame[]; cut: string | null } {
  if (!isId3(tag)) return { frames: [], cut: null };
  const major = tag[3];
  if (major !== 3 && major !== 4) return { frames: [], cut: null };
  const flags = tag[5];
  const size = syncsafe(tag, 6);
  let at = 10;
  if (flags & 0x40) at += major === 4 ? syncsafe(tag, 10) : be32(tag, 10) + 4;
  const end = Math.min(tag.length, 10 + size);
  const frames: Id3Frame[] = [];
  while (at + 10 <= end) {
    const id = ascii(tag, at, 4);
    if (id === "\0\0\0\0") break;
    const length = major === 4 ? syncsafe(tag, at + 4) : be32(tag, at + 4);
    const body = at + 10;
    if (length <= 0 || body + length > end) return { frames, cut: id };
    frames.push({ id, body, length });
    at = body + length;
  }
  return { frames, cut: null };
}

/** The ID3 tag's total size from its header, so a tag larger than the window can be read whole. */
export function id3TagSize(head: Uint8Array): number | null {
  if (!isId3(head)) return null;
  return 10 + syncsafe(head, 6) + ((head[5] & 0x10) !== 0 ? 10 : 0);
}

export const isMp4 = (head: Uint8Array): boolean =>
  head.length >= 12 && ascii(head, 4, 4) === "ftyp";

/** An MP4 box's name, where its body begins and where it ends, from its header at `at`; an `end` of
 *  null runs to the file's end. Null for what is no box. */
function mp4Box(
  u8: Uint8Array,
  at: number,
): { type: string; body: number; end: number | null } | null {
  if (at < 0 || at + 8 > u8.length) return null;
  const type = ascii(u8, at + 4, 4);
  const size = be32(u8, at);
  if (size === 0) return { type, body: at + 8, end: null };
  if (size !== 1) return size < 8 ? null : { type, body: at + 8, end: at + size };
  // a size past 32 bits follows the name (a long file's sound)
  if (at + 16 > u8.length) return null;
  const long = be32(u8, at + 8) * 2 ** 32 + be32(u8, at + 12);
  return long < 16 ? null : { type, body: at + 16, end: at + long };
}

/** The body of the first `type` box between two places in `u8`. */
function mp4Child(
  u8: Uint8Array,
  type: string,
  from: number,
  to: number,
): { body: number; end: number } | null {
  let at = from;
  for (let guard = 0; guard < 512 && at + 8 <= to; guard++) {
    const box = mp4Box(u8, at);
    if (!box) return null;
    const end = Math.min(box.end ?? to, to);
    if (box.type === type) return { body: box.body, end };
    at = end;
  }
  return null;
}

/**
 * WHERE AN MP4 FILE'S INDEX IS (its `moov` box, which holds the tags): beside its head in one made for
 * streaming, after all of the sound in one that isn't, so the top boxes are walked by their headers,
 * sixteen bytes at a time, and the sound is never read. Null when there is none, or a read failed.
 */
export async function mp4Index(
  head: Uint8Array,
  read: (start: number, end: number) => Promise<Uint8Array | null>,
): Promise<{ start: number; end: number } | null> {
  let at = 0;
  for (let guard = 0; guard < 16; guard++) {
    const held = at + 16 <= head.length;
    const header = held ? head.subarray(at, at + 16) : await read(at, at + 15);
    const box = header && mp4Box(header, 0);
    if (!box || box.end == null) return null;
    if (box.type === "moov") return { start: at, end: at + box.end };
    at += box.end;
  }
  return null;
}

/** The first cover in an MP4's index (`moov` › `udta` › `meta` › `ilst` › `covr` › `data`), by its
 *  place in `index`. */
export function mp4Cover(index: Uint8Array): { start: number; length: number } | null {
  let at: { body: number; end: number } | null = { body: 0, end: index.length };
  for (const type of ["moov", "udta", "meta", "ilst", "covr", "data"]) {
    if (!at) return null;
    // `meta` holds a version before its boxes
    at = mp4Child(index, type, at.body, at.end);
    if (type === "meta" && at) at = { ...at, body: at.body + 4 };
  }
  // the kind of data and a locale come before the picture
  if (!at || at.end - at.body <= 8) return null;
  return { start: at.body + 8, length: at.end - at.body - 8 };
}
