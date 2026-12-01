import {
  flacBlocks,
  id3Frames,
  id3TagSize,
  isFlac,
  isId3,
  le32,
  readRange,
  ascii,
} from "./audioBlocks";
import { nameKey } from "@shared/keys";

/**
 * A TRACK'S OWN TAGS (0.18.0, Liner Notes step 1): what a file says about itself, the strongest
 * signals of which record it is. A tagger (MusicBrainz Picard, a ripper) writes MusicBrainz's own
 * ids and the recording's ISRC into the file; a shop's download often carries the ISRC, the
 * barcode and the catalog number. Read from FLAC's VORBIS_COMMENT block and an ID3v2 tag's text,
 * TXXX and UFID frames, through the one walker the picture reader shares (lookups/audioBlocks),
 * and normalized to one shape whatever the format's names for them. Nothing here asks anyone
 * outside the media server the file is on.
 */
export interface FileTags {
  /** MusicBrainz's ids: the recording, the release's track, the release, its group. */
  recordingId: string | null;
  releaseTrackId: string | null;
  releaseId: string | null;
  releaseGroupId: string | null;
  /** The recording's ISRCs (normally one). */
  isrcs: string[];
  barcode: string | null;
  catalogNumber: string | null;
  label: string | null;
  title: string | null;
  artist: string | null;
  album: string | null;
  albumArtist: string | null;
  /** "3" or "3/12" as written. */
  track: string | null;
  disc: string | null;
  date: string | null;
}

/** The bytes of a FLAC comment block or an ID3 tag read at most: a tag with an embedded picture
 *  ahead of its text can be large, and the text is what is wanted. */
const TAG_MAX = 1024 * 1024;
/** The window read from the file's start, as the picture reader reads. */
const WINDOW = 128 * 1024;

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISRC = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

const id = (v: string | undefined): string | null => {
  const s = nameKey(v);
  return MBID.test(s) ? s : null;
};
const isrc = (v: string): string | null => {
  const s = v.trim().toUpperCase().replace(/-/g, "");
  return ISRC.test(s) ? s : null;
};
const barcode = (v: string | undefined): string | null => {
  const s = v?.replace(/\s/g, "") ?? "";
  return /^\d{8,14}$/.test(s) ? s : null;
};
const text = (v: string | undefined): string | null => {
  const s = v?.trim() ?? "";
  return s ? s : null;
};

/** One shape from a format's names: each name's values, lowercased names (the Vorbis names, which
 *  the ID3 reader maps its frames onto). */
function normalized(values: Map<string, string[]>): FileTags {
  const one = (...names: string[]): string | undefined => {
    for (const n of names) {
      const v = values.get(n)?.find((x) => x.trim());
      if (v != null) return v;
    }
    return undefined;
  };
  const isrcs = [
    ...new Set(
      (values.get("isrc") ?? []).flatMap((v) => v.split(/[;,\s]+/)).flatMap((v) => isrc(v) ?? []),
    ),
  ];
  return {
    recordingId: id(one("musicbrainz_trackid")),
    releaseTrackId: id(one("musicbrainz_releasetrackid")),
    releaseId: id(one("musicbrainz_albumid")),
    releaseGroupId: id(one("musicbrainz_releasegroupid")),
    isrcs,
    barcode: barcode(one("barcode", "upc", "ean")),
    catalogNumber: text(one("catalognumber", "catalog #", "labelno")),
    label: text(one("label", "organization", "publisher")),
    title: text(one("title")),
    artist: text(one("artist")),
    album: text(one("album")),
    albumArtist: text(one("albumartist", "album artist")),
    track: text(one("tracknumber")),
    disc: text(one("discnumber")),
    date: text(one("date", "originaldate", "year")),
  };
}

const utf8 = new TextDecoder("utf-8");
/** A UTF-16 byte order mark a value can begin with. */
const BOM = String.fromCharCode(0xfeff);

/** A VORBIS_COMMENT block's body: a vendor string, then "NAME=value" comments, little-endian
 *  lengths, UTF-8. Names lowercased, each name's values in order. */
export function vorbisComments(body: Uint8Array): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (body.length < 8) return out;
  let at = 4 + le32(body, 0);
  if (at + 4 > body.length) return out;
  const count = le32(body, at);
  at += 4;
  for (let i = 0; i < count && at + 4 <= body.length; i++) {
    const len = le32(body, at);
    at += 4;
    if (at + len > body.length) break;
    const comment = utf8.decode(body.subarray(at, at + len));
    at += len;
    const eq = comment.indexOf("=");
    if (eq <= 0) continue;
    const name = comment.slice(0, eq).toLowerCase();
    out.set(name, [...(out.get(name) ?? []), comment.slice(eq + 1)]);
  }
  return out;
}

/** An ID3 text field by its encoding byte: 0 ISO-8859-1, 1 UTF-16 with a byte order mark,
 *  2 UTF-16BE, 3 UTF-8. A v2.4 field can hold several values, split at the terminators. */
function id3Text(enc: number, bytes: Uint8Array): string[] {
  let s: string;
  if (enc === 1 || enc === 2) {
    let b = bytes;
    let little = enc === 1;
    if (enc === 1 && b.length >= 2) {
      if (b[0] === 0xfe && b[1] === 0xff) little = false;
      if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) b = b.subarray(2);
    }
    const even = b.subarray(0, b.length - (b.length % 2));
    const le = little ? even : even.map((_, i) => even[i % 2 === 0 ? i + 1 : i - 1]);
    s = new TextDecoder("utf-16le").decode(le);
  } else if (enc === 3) s = utf8.decode(bytes);
  else s = String.fromCharCode(...bytes);
  return s
    .split("\u0000")
    .map((v) => (v.startsWith(BOM) ? v.slice(1) : v))
    .filter((v) => v.length > 0);
}

/** The text frames an ID3 tag's names map onto, as the Vorbis names. */
const ID3_TEXT: Record<string, string> = {
  TSRC: "isrc",
  TPUB: "label",
  TIT2: "title",
  TPE1: "artist",
  TALB: "album",
  TPE2: "albumartist",
  TRCK: "tracknumber",
  TPOS: "discnumber",
  TDRC: "date",
  TYER: "date",
  TDOR: "originaldate",
};
/** TXXX descriptions the taggers use, as the Vorbis names. */
const ID3_TXXX: Record<string, string> = {
  "musicbrainz album id": "musicbrainz_albumid",
  "musicbrainz release group id": "musicbrainz_releasegroupid",
  "musicbrainz release track id": "musicbrainz_releasetrackid",
  barcode: "barcode",
  upc: "upc",
  catalognumber: "catalognumber",
  isrc: "isrc",
};

/** An ID3v2.3 or v2.4 tag's text, TXXX and UFID frames, as the Vorbis names. */
export function id3Values(tag: Uint8Array): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const add = (name: string, vs: string[]): void => {
    if (vs.length) out.set(name, [...(out.get(name) ?? []), ...vs]);
  };
  for (const f of id3Frames(tag).frames) {
    const body = tag.subarray(f.body, f.body + f.length);
    if (f.id === "UFID") {
      // owner (Latin-1, terminated), then the identifier's bytes: MusicBrainz's is the recording
      const nul = body.indexOf(0);
      if (nul > 0 && ascii(body, 0, nul) === "http://musicbrainz.org")
        add("musicbrainz_trackid", [ascii(body, nul + 1, body.length - nul - 1)]);
    } else if (f.id === "TXXX") {
      const [description, ...value] = id3Text(body[0], body.subarray(1));
      const name = ID3_TXXX[nameKey(description)];
      if (name) add(name, value);
    } else if (ID3_TEXT[f.id]) add(ID3_TEXT[f.id], id3Text(body[0], body.subarray(1)));
  }
  return out;
}

/** What a file's tags say, read from its head (and, where a block lies past it, exactly that
 *  block): null for a format not read (MP4, WAV), the file read and no tags there to find;
 *  undefined when a read went unanswered (the server slow or gone), so the file was never read.
 *  `read` is the ranged read of the file (lookups/audioBlocks readRange, or a fake in a test). */
export async function readFileTags(
  read: (start: number, end: number) => Promise<Uint8Array | null>,
): Promise<FileTags | null | undefined> {
  const head = await read(0, WINDOW - 1);
  if (!head) return undefined;
  if (isFlac(head)) {
    // the comment block is usually second, but a large picture can come first: follow the headers
    let blocks = flacBlocks(head);
    let at = 4;
    for (let guard = 0; guard < 64; guard++) {
      const found = blocks.find((b) => b.type === 4);
      if (found) {
        if (found.length > TAG_MAX) return normalized(new Map());
        const body =
          found.body + found.length <= head.length
            ? head.subarray(found.body, found.body + found.length)
            : await read(found.body, found.body + found.length - 1);
        return body ? normalized(vorbisComments(body)) : undefined;
      }
      const last = blocks.at(-1);
      if (!last || last.last) return normalized(new Map());
      // the next header lies past what is held: read the four bytes there
      at = last.body + last.length;
      const header = await read(at, at + 3);
      if (!header || header.length < 4) return undefined;
      const length = (header[1] << 16) | (header[2] << 8) | header[3];
      blocks = [{ type: header[0] & 0x7f, body: at + 4, length, last: (header[0] & 0x80) !== 0 }];
    }
    return normalized(new Map());
  }
  if (isId3(head)) {
    const size = id3TagSize(head) ?? 0;
    const tag =
      size > head.length ? await read(0, Math.min(size, TAG_MAX) - 1) : head.subarray(0, size);
    return tag ? normalized(id3Values(tag)) : undefined;
  }
  return null;
}

/** A file's tags by its address on its media server, read as a track's file for its tags. */
export function fileTagsAt(url: string): Promise<FileTags | null | undefined> {
  return readFileTags((start, end) => readRange("media-tags", url, start, end));
}
