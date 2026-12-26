import { join } from "node:path";
import { app, nativeImage, type NativeImage } from "electron";
import type { EmbeddedArt, EmbeddedArtQuery } from "@shared/model";
import { registerCache } from "./diskCache";
import { EntryStore } from "./entryStore";
import {
  be32,
  flacBlocks,
  id3Frames,
  id3TagSize,
  isFlac,
  isId3,
  isMp4,
  mp4Cover,
  mp4Index,
  readRange as readBlocks,
} from "./audioBlocks";
import { audioResUrl } from "../media/upnpBrowser";
import { resolveContent } from "../media/resolveContent";
import { getSettings } from "../data/persist";
import { pools as indexPools } from "../media/mediaIndex";
import { albumTracksOf, type MediaNode } from "@shared/model";
import { nameKey } from "@shared/keys";
import { pictureType } from "@shared/pictureType";

/**
 * Album art from the audio file itself (0.8.0). Some media servers shrink
 * covers (minidlna caps at 160×160); the file usually carries the full
 * picture in its tags. Read a small ranged window of the file, find the
 * picture block (FLAC METADATA_BLOCK_PICTURE, ID3v2 APIC, an MP4's `covr`), fetch exactly the
 * picture's bytes, and hand back a display-sized JPEG plus the ORIGINAL
 * dimensions so a surface can judge it against the server's art. A cover is
 * an ALBUM's: when the track's own file carries none (a WAV in a FLAC album,
 * one untagged rip), the album's other tracks are tried in running order.
 * Cached per album on disk, negatives included: an untagged album is asked
 * once. Only files that were read say there is no picture: a media server that
 * was asleep, or answered with a failure, is asked again the next time.
 */
/** Albums kept, A FILE EACH (lookups/entryStore, 0.18.0-rc.4): 80 in one file of 13 MB, rewritten
 *  whole on every album, about 250 KB a picture, each read again from the server (the streamer's
 *  own USB server serves a picture whole, about a second) once let go. No size setting: Settings'
 *  cache row counts it and clears it. The old file's pictures and nones move over on the first
 *  read. */
export const EMBEDDED_ART_MAX = 300;
/** A picture, or a settled none (the album's files carry none), dated; `read` once every file asked
 *  was read, MP4 files too (0.20.0). A none without it may be a media server's silence, or an M4A
 *  album's from before those were read, so it is asked again, once, when its album is shown. */
type Kept = EmbeddedArt | { none: number; read?: true };
const cache = new EntryStore<Kept, null>({
  dir: () => join(app.getPath("userData"), "cache"),
  name: "embeddedart",
  cap: EMBEDDED_ART_MAX,
  summarize: () => null,
  legacyFile: "embeddedart.json",
  fromLegacy: (v) => (v === null ? { none: 0 } : v),
  isValue: (v): v is Kept =>
    typeof (v as { dataUrl?: unknown } | null)?.dataUrl === "string" ||
    typeof (v as { none?: unknown } | null)?.none === "number",
});
registerCache(cache);
const WINDOW = 128 * 1024;
const PICTURE_MAX = 16 * 1024 * 1024;
const DISPLAY_MAX_WIDTH = 1200;

/** A ranged read of a track's file, for the art inside it (lookups/audioBlocks); null when the
 *  server didn't give it. */
type Read = (start: number, end: number) => Promise<Uint8Array | null>;

interface PictureAt {
  /** Absolute byte range of the picture DATA in the file. */
  start: number;
  length: number;
  /** 3 = front cover; used to prefer it over other pictures. */
  kind: number;
}

/** FLAC: the PICTURE blocks (type 6) among the metadata blocks in `head` (read from byte 0); one
 *  whose picture runs beyond the window is located from its header alone. */
function flacPicture(head: Uint8Array): PictureAt | null {
  let best: PictureAt | null = null;
  for (const block of flacBlocks(head)) {
    if (block.type !== 6) continue;
    const body = block.body;
    if (body + 32 > head.length) break;
    // picture type, mime, description, w, h, depth, colors, data length
    const kind = be32(head, body);
    const mimeLen = be32(head, body + 4);
    let p = body + 8 + mimeLen;
    if (p + 4 > head.length) break;
    const descLen = be32(head, p);
    p += 4 + descLen;
    if (p + 20 > head.length) break;
    const dataLen = be32(head, p + 16);
    const pic = { start: p + 20, length: dataLen, kind };
    if (kind === 3) return pic;
    best ??= pic;
  }
  return best;
}

/** ID3v2 (MP3, and some FLAC/AIFF files carry one too): the APIC frame. A picture frame that runs
 *  past what is held gives none, so the tag is read whole and asked again. */
function id3Picture(tag: Uint8Array): PictureAt | null {
  const { frames, cut } = id3Frames(tag);
  let best: PictureAt | null = null;
  for (const f of frames) {
    if (f.id !== "APIC") continue;
    const body = f.body;
    const enc = tag[body];
    let p = body + 1;
    while (p < body + f.length && tag[p] !== 0) p++; // mime
    p++;
    const kind = tag[p];
    p++;
    if (enc === 1 || enc === 2) {
      while (p + 1 < body + f.length && !(tag[p] === 0 && tag[p + 1] === 0)) p += 2;
      p += 2;
    } else {
      while (p < body + f.length && tag[p] !== 0) p++;
      p++;
    }
    const pic = { start: p, length: body + f.length - p, kind };
    if (kind === 3) return pic;
    best ??= pic;
  }
  return cut === "APIC" ? null : best;
}

/** The picture decoded, when it is one worth showing (an icon-sized one is not). */
function decoded(data: Uint8Array): NativeImage | null {
  const img = nativeImage.createFromBuffer(Buffer.from(data));
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  return width < 64 || height < 64 ? null : img;
}

function toDisplay(data: Uint8Array): EmbeddedArt | null {
  const img = decoded(data);
  if (!img) return null;
  const { width, height } = img.getSize();
  const shown = width > DISPLAY_MAX_WIDTH ? img.resize({ width: DISPLAY_MAX_WIDTH }) : img;
  return {
    dataUrl: `data:image/jpeg;base64,${shown.toJPEG(88).toString("base64")}`,
    width,
    height,
  };
}

/** The picture's own bytes, as the file's tags hold them: nothing decoded or re-encoded. Null when
 *  the file carries none, undefined when part of it couldn't be read. */
async function pictureBytesAt(url: string): Promise<Uint8Array | null | undefined> {
  let unread = false;
  const picture = await pictureIn(async (start, end) => {
    const got = await readBlocks("media-art", url, start, end);
    if (!got) unread = true;
    return got;
  });
  return picture ?? (unread ? undefined : null);
}

async function pictureIn(read: Read): Promise<Uint8Array | null> {
  const head = await read(0, WINDOW - 1);
  if (!head) return null;
  let pic: PictureAt | null = null;
  if (isFlac(head)) pic = flacPicture(head);
  else if (isId3(head)) {
    const tagSize = id3TagSize(head);
    if (tagSize != null && tagSize > head.length && tagSize <= PICTURE_MAX) {
      const tag = await read(0, tagSize - 1);
      pic = tag ? id3Picture(tag) : null;
      if (pic && tag) return tag.subarray(pic.start, pic.start + pic.length);
    } else pic = id3Picture(head);
  } else if (isMp4(head)) {
    const at = await mp4Index(head, read);
    if (!at || at.end - at.start > PICTURE_MAX) return null;
    const index =
      at.end <= head.length ? head.subarray(at.start, at.end) : await read(at.start, at.end - 1);
    const cover = index && mp4Cover(index);
    return cover ? index.subarray(cover.start, cover.start + cover.length) : null;
  }
  if (!pic || pic.length <= 0 || pic.length > PICTURE_MAX) return null;
  return pic.start + pic.length <= head.length
    ? head.subarray(pic.start, pic.start + pic.length)
    : await read(pic.start, pic.start + pic.length - 1);
}

async function readEmbedded(url: string): Promise<EmbeddedArt | null | undefined> {
  const data = await pictureBytesAt(url);
  return data ? toDisplay(data) : data;
}

/** The track itself first, then its album's other tracks in running order (a few at most). */
function candidatesFor(objectId: string, siblings: readonly MediaNode[]): string[] {
  return [objectId, ...siblings.map((t) => t.id).filter((id) => id !== objectId)].slice(0, 4);
}

/** The album's tracks in running order, from the index, for a track we know
 *  by server + id — the siblings whose files may carry the cover. */
function albumSiblings(serverUdn: string, objectId: string): MediaNode[] {
  const pool = indexPools().find((p) => p.udn === serverUdn);
  if (!pool) return [];
  const track = pool.tracks.find((t) => t.id === objectId);
  if (!track?.album) return [];
  const album =
    pool.albums.find(
      (a) =>
        nameKey(a.title) === nameKey(track.album) &&
        (!track.albumArtist ||
          nameKey(a.artist) === nameKey(track.albumArtist) ||
          nameKey(a.artist) === nameKey(track.artist)),
    ) ?? pool.albums.find((a) => nameKey(a.title) === nameKey(track.album));
  return album ? albumTracksOf(album, pool) : [track];
}

export async function embeddedArtFor(
  host: string | null,
  query: EmbeddedArtQuery,
): Promise<EmbeddedArt | null> {
  if (!getSettings().artFromFiles || !host) return null;
  let target: { serverUdn: string; objectId: string } | null = null;
  if ("objectId" in query) target = query;
  else {
    const found = await resolveContent(host, query).catch(() => null);
    target = found ? { serverUdn: found.serverUdn, objectId: found.objectId } : null;
  }
  if (!target) return null; // unresolved is not a verdict about the file
  // the cover is the album's: cache by album when the index knows it
  const siblings = albumSiblings(target.serverUdn, target.objectId);
  const first = siblings[0];
  const key = first?.album
    ? `alb|${target.serverUdn}|${nameKey(first.albumArtist ?? first.artist)}|${nameKey(first.album)}`
    : `obj|${target.serverUdn}|${target.objectId}`;
  const kept = cache.get(key);
  if (kept && !("none" in kept)) return kept;
  if (kept?.read) return null;
  let unread = false;
  try {
    for (const objectId of candidatesFor(target.objectId, siblings)) {
      const url = await audioResUrl(host, target.serverUdn, objectId);
      if (url === undefined) unread = true;
      if (!url) continue;
      const art = await readEmbedded(url);
      if (art) {
        cache.set(key, art);
        return art;
      }
      if (art === undefined) unread = true;
    }
    if (!unread) cache.set(key, { none: Date.now(), read: true });
    return null;
  } catch {
    return null;
  }
}

/**
 * THE PICTURE ITSELF, for an export (0.17.0): the bytes the file's tags hold, at their own size
 * and in their own format, never the display copy above; the same switch, and the same tracks
 * tried in the same order. Not cached: an export is rare and the bytes can be large. "off" while
 * Settings › Appearance › Album art from audio files is off, so the export can name the remedy.
 */
export async function embeddedPictureFor(
  host: string | null,
  target: { serverUdn: string; objectId: string },
): Promise<{ bytes: Uint8Array; type: string } | "off" | null> {
  if (!getSettings().artFromFiles) return "off";
  if (!host) return null;
  const siblings = albumSiblings(target.serverUdn, target.objectId);
  try {
    for (const objectId of candidatesFor(target.objectId, siblings)) {
      const url = await audioResUrl(host, target.serverUdn, objectId);
      if (!url) continue;
      const bytes = await pictureBytesAt(url);
      const type = bytes ? pictureType(bytes) : null;
      if (bytes && type && decoded(bytes)) return { bytes, type };
    }
    return null;
  } catch {
    return null;
  }
}
