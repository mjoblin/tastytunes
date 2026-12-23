import { describe, expect, it } from "vitest";
import { flacBlocks, id3Frames } from "./audioBlocks";
import { readFileTags, vorbisComments } from "./fileTags";

// Files made up byte by byte in the shapes the formats define: a FLAC stream's metadata blocks
// (big-endian 24-bit lengths, the comment block little-endian inside) and ID3v2.3/v2.4 tags
// (v2.4 frame sizes syncsafe, v2.3 plain), with the tag names MusicBrainz Picard writes.

const enc = new TextEncoder();
const cat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const le32 = (n: number): Uint8Array =>
  new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
const be32 = (n: number): Uint8Array =>
  new Uint8Array([(n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255]);
const syncsafe = (n: number): Uint8Array =>
  new Uint8Array([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);

function comments(list: string[]): Uint8Array {
  const vendor = enc.encode("reference libFLAC 1.4.3");
  return cat(
    le32(vendor.length),
    vendor,
    le32(list.length),
    ...list.flatMap((c) => {
      const b = enc.encode(c);
      return [le32(b.length), b];
    }),
  );
}
function flac(blocks: Array<{ type: number; body: Uint8Array }>): Uint8Array {
  return cat(
    enc.encode("fLaC"),
    ...blocks.flatMap((b, i) => {
      const len = b.body.length;
      const head = new Uint8Array([
        (i === blocks.length - 1 ? 0x80 : 0) | b.type,
        (len >> 16) & 255,
        (len >> 8) & 255,
        len & 255,
      ]);
      return [head, b.body];
    }),
  );
}
function id3(major: 3 | 4, frames: Array<[string, Uint8Array]>): Uint8Array {
  const body = cat(
    ...frames.flatMap(([id, b]) => [
      enc.encode(id),
      major === 4 ? syncsafe(b.length) : be32(b.length),
      new Uint8Array(2),
      b,
    ]),
  );
  return cat(enc.encode("ID3"), new Uint8Array([major, 0, 0]), syncsafe(body.length), body);
}
const utf8Frame = (...values: string[]): Uint8Array =>
  cat(new Uint8Array([3]), enc.encode(values.join("\u0000")));
const latin1Frame = (s: string): Uint8Array =>
  cat(new Uint8Array([0]), new Uint8Array([...s].map((c) => c.charCodeAt(0))));
function utf16Frame(s: string): Uint8Array {
  const b = new Uint8Array(2 + s.length * 2);
  b[0] = 0xff;
  b[1] = 0xfe;
  for (let i = 0; i < s.length; i++) {
    b[2 + i * 2] = s.charCodeAt(i) & 255;
    b[3 + i * 2] = s.charCodeAt(i) >> 8;
  }
  return cat(new Uint8Array([1]), b);
}
/** A ranged read of `file`, counting the reads. */
function reader(file: Uint8Array): {
  read: (start: number, end: number) => Promise<Uint8Array | null>;
  reads: () => number;
} {
  let n = 0;
  return {
    read: (start, end) => {
      n++;
      return Promise.resolve(file.slice(start, Math.min(end + 1, file.length)));
    },
    reads: () => n,
  };
}

const REC = "b39b7227-c271-4ab8-912b-cb1fe2fc0e5e";
const REL = "1b3a1a4e-0f0e-4a8b-9b8c-1e2d3c4b5a69";
const RG = "dfcd3696-5f2d-317f-aa61-baf5094ad6e4";
const PICARD = [
  `MUSICBRAINZ_TRACKID=${REC}`,
  "MUSICBRAINZ_RELEASETRACKID=0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  `MUSICBRAINZ_ALBUMID=${REL}`,
  `MUSICBRAINZ_RELEASEGROUPID=${RG}`,
  "ISRC=GBAYE1200348",
  "BARCODE=724352986828",
  "CATALOGNUMBER=7243 5 29871 2 2",
  "LABEL=Parlophone",
  "TITLE=Song 2",
  "ARTIST=Blur",
  "ALBUM=Blur: The Best Of",
  "ALBUMARTIST=Blur",
  "TRACKNUMBER=10",
  "DISCNUMBER=1",
  "DATE=2000-10-30",
];
const STREAMINFO = { type: 0, body: new Uint8Array(34) };

describe("a track's own tags", () => {
  it("reads a FLAC file's comments, as a tagger writes MusicBrainz's ids, the ISRC and the barcode", async () => {
    const file = flac([STREAMINFO, { type: 4, body: comments(PICARD) }]);
    expect(await readFileTags(reader(file).read)).toEqual({
      recordingId: REC,
      releaseTrackId: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
      releaseId: REL,
      releaseGroupId: RG,
      isrcs: ["GBAYE1200348"],
      barcode: "724352986828",
      catalogNumber: "7243 5 29871 2 2",
      label: "Parlophone",
      title: "Song 2",
      artist: "Blur",
      album: "Blur: The Best Of",
      albumArtist: "Blur",
      track: "10",
      disc: "1",
      date: "2000-10-30",
    });
  });

  it("finds the comment block past the window behind a large picture, reading only the bytes it needs", async () => {
    const picture = { type: 6, body: new Uint8Array(300 * 1024) };
    const file = flac([STREAMINFO, picture, { type: 4, body: comments(PICARD) }]);
    const r = reader(file);
    const tags = await readFileTags(r.read);
    expect(tags?.recordingId).toBe(REC);
    expect(tags?.isrcs).toEqual(["GBAYE1200348"]);
    // the window, the header past the picture, the comment block
    expect(r.reads()).toBe(3);
  });

  it("reads an ID3v2.4 tag's text, TXXX and UFID frames as the same names", async () => {
    const tag = id3(4, [
      ["TIT2", utf8Frame("Song 2")],
      ["TPE1", utf8Frame("Blur")],
      ["TALB", utf8Frame("Blur: The Best Of")],
      ["TSRC", utf8Frame("GBAYE1200348")],
      ["TPUB", utf8Frame("Parlophone")],
      ["TXXX", utf8Frame("MusicBrainz Album Id", REL)],
      ["TXXX", utf8Frame("MusicBrainz Release Group Id", RG)],
      ["TXXX", utf8Frame("BARCODE", "724352986828")],
      ["TXXX", utf8Frame("CATALOGNUMBER", "FOODCDS 33")],
      ["UFID", cat(enc.encode("http://musicbrainz.org\u0000"), enc.encode(REC))],
    ]);
    const tags = await readFileTags(reader(cat(tag, new Uint8Array(1024))).read);
    expect(tags).toMatchObject({
      recordingId: REC,
      releaseId: REL,
      releaseGroupId: RG,
      isrcs: ["GBAYE1200348"],
      barcode: "724352986828",
      catalogNumber: "FOODCDS 33",
      label: "Parlophone",
      title: "Song 2",
      artist: "Blur",
      album: "Blur: The Best Of",
    });
  });

  it("reads ID3v2.3's UTF-16 and Latin-1 text", async () => {
    const tag = id3(3, [
      ["TIT2", utf16Frame("Café del Mar")],
      ["TPE1", latin1Frame("Motörhead")],
    ]);
    const tags = await readFileTags(reader(tag).read);
    expect(tags).toMatchObject({ title: "Café del Mar", artist: "Motörhead" });
  });

  it("tidies what taggers write untidily, and drops what isn't one", async () => {
    const file = flac([
      STREAMINFO,
      {
        type: 4,
        body: comments([
          "isrc=gb-aye-12-00348",
          "ISRC=USRHD0708242",
          "ISRC=not an isrc",
          "MUSICBRAINZ_ALBUMID=not-an-id",
          "BARCODE=7 24352 98682 8",
          "UPC=12",
        ]),
      },
    ]);
    const tags = await readFileTags(reader(file).read);
    expect(tags?.isrcs).toEqual(["GBAYE1200348", "USRHD0708242"]);
    expect(tags?.releaseId).toBeNull();
    expect(tags?.barcode).toBe("724352986828");
  });

  it("says nothing for a format it doesn't read, and nothing found for a FLAC with no comments", async () => {
    const wav = cat(enc.encode("RIFF"), new Uint8Array(64));
    expect(await readFileTags(reader(wav).read)).toBeNull();
    const bare = await readFileTags(reader(flac([STREAMINFO])).read);
    expect(bare?.recordingId).toBeNull();
    expect(bare?.isrcs).toEqual([]);
  });
});

describe("an audio file's blocks", () => {
  it("lists FLAC's blocks, one running past the window still placed by its header", () => {
    const file = flac([
      STREAMINFO,
      { type: 6, body: new Uint8Array(500) },
      { type: 4, body: comments([]) },
    ]);
    const blocks = flacBlocks(file.subarray(0, 100));
    expect(blocks.map((b) => [b.type, b.body, b.length])).toEqual([
      [0, 8, 34],
      [6, 46, 500],
    ]);
    expect(vorbisComments(comments(["A=1", "a=2", "B=3"]))).toEqual(
      new Map([
        ["a", ["1", "2"]],
        ["b", ["3"]],
      ]),
    );
  });

  it("names the ID3 frame that runs past what is held", () => {
    const tag = id3(4, [
      ["TIT2", utf8Frame("Song 2")],
      ["APIC", new Uint8Array(400)],
    ]);
    const { frames, cut } = id3Frames(tag.subarray(0, 60));
    expect(frames.map((f) => f.id)).toEqual(["TIT2"]);
    expect(cut).toBe("APIC");
  });
});
