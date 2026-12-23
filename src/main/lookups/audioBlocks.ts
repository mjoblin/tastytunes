import { loggedFetch } from "../netlog";
import type { ServiceId } from "@shared/services";

/**
 * AN AUDIO FILE'S OWN BLOCKS (0.18.0, Liner Notes step 1): the one home for reading what a file
 * carries besides its sound, shared by the picture in its tags (lookups/embeddedArt) and its text
 * tags (lookups/fileTags). A file is read by ranged requests, a window from its start and then
 * exactly the bytes a block needs, never the whole file: FLAC's metadata blocks (a PICTURE, the
 * VORBIS_COMMENT) and an ID3v2 tag's frames (APIC, the text frames, TXXX, UFID). MP4 files and
 * ID3v2.2's three-letter frames are not read.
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
