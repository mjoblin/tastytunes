import { isArtTier, isKeptArt, SONG_COVERS_KEPT, type ArtTier } from "@shared/artUrl";
import { LINE_PICTURES_MAX } from "@shared/displayControl";
import { artIdOf } from "./displayFeed";

/**
 * THE PICTURES A SECOND SCREEN MAY ASK FOR (0.19.0, out of displayServer). A page never fetches an
 * address of its own choosing through the app: it asks by an id the app handed it, for one of three
 * kinds, each kept to a cap of its own so one never pushes out another: the control line's (the
 * playing cover, the queue's, the presets'), the covers past the streamer's (a radio song's own, the
 * log's copy), and those a read's answer named.
 */

export interface Picture {
  bytes: Buffer;
  type: string;
}

export interface PictureDeps {
  picture(url: string): Promise<Picture | null>;
  /** A picture's small copy at a tier of the window's thumbnail cache (lookups/artThumbs), for a
   *  list's row or card: made once and kept, a picture that can't be resized as it came. */
  thumb(url: string, tier: ArtTier): Promise<Picture | null>;
  /** Why a picture didn't come, for the log's line (lookups/artFetch whyMissing); null unknown. */
  pictureWhy?(url: string): string | null;
  log(text: string): void;
}

/** The picture ids kept: room for two whole control lines (a screen still fetching the pictures
 *  of the one before as the next arrives) and the playing cover, which its push names before the
 *  line does. Worked out from what a line can name, so the two can't drift apart. */
const MAX_ART_IDS = 2 * LINE_PICTURES_MAX + 1;
/** The covers past the streamer's picture kept addressable: as many as a page remembers songs'
 *  answers (shared/artUrl SONG_COVERS_KEPT), so no remembered address outlives its picture. */
const MAX_COVER_IDS = SONG_COVERS_KEPT;
/** A page's picture slower than this is noted in the log (said). */
const PICTURE_SLOW_MS = 5_000;

/** The log's line for a minute's pictures by what became of them (said), each picture once:
 *  "3 not there, 2 failed (1 refused, 1 out of time), 0 not handed out, 0 slower than 5 s". */
export function pictureLine(notes: ReadonlyMap<string, ReadonlySet<string>>): string {
  const n = (k: string): number => notes.get(k)?.size ?? 0;
  const apart = new Set(["not there", "not handed out", "slow"]);
  const failed = [...notes].filter(([k]) => !apart.has(k)).map(([k, ids]) => `${ids.size} ${k}`);
  const failedN = [...notes].filter(([k]) => !apart.has(k)).reduce((a, [, ids]) => a + ids.size, 0);
  return (
    `a page's pictures in the last minute: ${n("not there")} not there, ${failedN} failed` +
    (failed.length ? ` (${failed.join(", ")})` : "") +
    `, ${n("not handed out")} not handed out, ${n("slow")} slower than ${PICTURE_SLOW_MS / 1000} s`
  );
}

/** The addresses reads handed pages, kept to serve their pictures: a library's every cover (the
 *  index's pools) and then some. */
const MAX_READ_IDS = 50_000;

/** The pictures of an index's answer a page may ask for: every album's, then every artist's. */
function indexPictures(pools: unknown): string[] {
  if (!Array.isArray(pools)) return [];
  const art = (nodes: unknown): string[] =>
    Array.isArray(nodes)
      ? nodes.flatMap((n) => {
          const u = (n as { artUrl?: unknown } | null)?.artUrl;
          return typeof u === "string" ? [u] : [];
        })
      : [];
  const ps = pools as Array<{ albums?: unknown; artists?: unknown }>;
  return [...ps.flatMap((p) => art(p.albums)), ...ps.flatMap((p) => art(p.artists))];
}

/** A picture the app holds as a data URL (a radio song's cover, the log's copy): its bytes. */
function dataPicture(url: string): Picture | null {
  const m = /^data:(image\/[\w.+-]+);base64,(.+)$/s.exec(url);
  return m ? { bytes: Buffer.from(m[2], "base64"), type: m[1] } : null;
}
/** The last few pictures as they are (the cover, the scenes), kept so a page's reload or a second
 *  screen doesn't fetch them again; a list's small copies are the thumbnail cache's. */
const KEPT_PICTURES = 6;
const KEPT_PICTURE_BYTES = 24 * 1024 * 1024;

/** Text as an address in it is looked for: no spaces, no capitals. */
const plainly = (s: string): string => s.replace(/\s+/g, "").toLowerCase();

/** Every piece of text a read was asked with, however deep, one a line. */
function saidIn(v: unknown, depth = 0): string {
  if (typeof v === "string") return plainly(v);
  if (depth > 12 || typeof v !== "object" || v === null) return "";
  return Object.values(v)
    .map((x) => saidIn(x, depth + 1))
    .join("\n");
}

/** Kept under its id as the newest, the oldest let go past the cap. */
function note(ids: Map<string, string>, max: number, address: string): string {
  const id = artIdOf(address);
  ids.delete(id);
  ids.set(id, address);
  while (ids.size > max) ids.delete(ids.keys().next().value!);
  return id;
}

export class DisplayPictures {
  /** The control line's and the playing cover's, by id. */
  private readonly lineIds = new Map<string, string>();
  /** The covers past the streamer's picture a page was handed (a radio song's own, the log's copy),
   *  by id: apart from the line's pictures, so a long list never pushes the playing cover out. */
  private readonly coverIds = new Map<string, string>();
  /** THE ADDRESSES A READ HANDED A PAGE (0.18.0, step 6), by their id: the pictures a page may
   *  then ask for (/api/picture), and no other address; the oldest let go past the cap. */
  private readonly readIds = new Map<string, string>();
  private readonly kept = new Map<string, Picture>();
  private readonly fetching = new Map<string, Promise<Picture | null>>();

  constructor(private readonly deps: PictureDeps) {}

  /** The server stopped: the pictures held are let go (the ids stay, as a page may come back). */
  clear(): void {
    this.kept.clear();
  }

  /** A line's picture's page address: the id is noted so /art/<id> can serve it, the address never
   *  sent. */
  readonly line = (url: string): string => `/art/${note(this.lineIds, MAX_ART_IDS, url)}`;

  /** The address behind a line's picture, or null. */
  lineAddress(id: string): string | null {
    return this.lineIds.get(id) ?? null;
  }

  /** A cover's page address, as the line's pictures have theirs: a picture the browser fetches,
   *  caches and decodes as any other, never a data URL drawn afresh in each new element (Safari's
   *  took long enough that a crossfade ended before the cover showed, and it popped in). */
  cover(url: string | null): string | null {
    if (!url) return null;
    return `/art/${note(this.coverIds, MAX_COVER_IDS, url)}`;
  }

  /** The pictures of an index's answer, by its albums and artists (indexPictures). */
  noteIndex(pools: unknown): void {
    this.noteAddresses(indexPictures(pools));
  }

  /** The pictures of any other read's answer: never an address the page itself sent with it. */
  noteAnswer(got: unknown, args: readonly unknown[]): void {
    this.noteAddresses(got, saidIn(args));
  }

  /** Notes each web address an answer holds, walking it whole. */
  private noteAddresses(v: unknown, asked = "", depth = 0): void {
    if (depth > 12 || v == null) return;
    if (typeof v === "string") {
      // a web address, or a picture the app keeps (a chosen picture's copy, a logo's larger copy)
      if (!/^https?:\/\//i.test(v) && !isKeptArt(v)) return;
      if (asked.includes(plainly(v))) return;
      note(this.readIds, MAX_READ_IDS, v);
      return;
    }
    if (Array.isArray(v)) for (const x of v) this.noteAddresses(x, asked, depth + 1);
    else if (typeof v === "object")
      for (const x of Object.values(v as Record<string, unknown>))
        this.noteAddresses(x, asked, depth + 1);
  }

  /** A picture a read handed the page, by its address: its small copy at a list's tier, else as
   *  it is; null for one no read handed out. */
  async handed(address: string, size: string | null): Promise<Picture | null> {
    const id = artIdOf(address);
    if (this.readIds.get(id) === address) return this.byId(id, size);
    this.said("not handed out", id);
    return null;
  }

  /** A picture by the id handed out: its small copy when a list asks for one, else as it is (a
   *  picture the app keeps always as it is, isKeptArt: it has no web address to shrink from). */
  async byId(id: string, size: string | null): Promise<Picture | null> {
    const url = this.lineIds.get(id) ?? this.coverIds.get(id) ?? this.readIds.get(id);
    if (!url) return null;
    const asked = Date.now();
    const got =
      isArtTier(size) && !isKeptArt(url)
        ? await this.deps.thumb(url, size).catch(() => null)
        : await this.pictureOf(id, url);
    if (!got) this.said(this.deps.pictureWhy?.(url) ?? "failed", id);
    else if (Date.now() - asked > PICTURE_SLOW_MS) this.said("slow", id);
    return got;
  }

  /** WHAT BECAME OF A PAGE'S PICTURES, SAID IN THE LOG (0.18.0): in one line a minute at most, a
   *  minute's pictures the archive doesn't have ("not there") apart from those that failed, by the
   *  failure's kind (lookups/artFetch whyMissing: refused, out of time, unreachable, ...), those
   *  asked for that no read had handed out, and those slower than PICTURE_SLOW_MS; each picture
   *  counted once, however often the page asked it again. So a screen's empty covers say why. */
  private pictureNotes = new Map<string, Set<string>>();
  private pictureSay: ReturnType<typeof setTimeout> | null = null;
  private said(kind: string, id: string): void {
    const ids = this.pictureNotes.get(kind) ?? new Set<string>();
    ids.add(id);
    this.pictureNotes.set(kind, ids);
    if (this.pictureSay) return;
    this.pictureSay = setTimeout(() => {
      this.deps.log(pictureLine(this.pictureNotes));
      this.pictureNotes = new Map();
      this.pictureSay = null;
    }, 60_000);
    this.pictureSay.unref?.();
  }

  /** One fetch per picture however many screens ask at once, and the last few kept. A fetch
   *  that fails is a missing picture, never a hung request. */
  private pictureOf(id: string, url: string): Promise<Picture | null> {
    const have = this.kept.get(id);
    if (have) {
      this.kept.delete(id);
      this.kept.set(id, have);
      return Promise.resolve(have);
    }
    const asked = this.fetching.get(id);
    if (asked) return asked;
    // a cover the app already holds as data: served as it is
    const held = dataPicture(url);
    if (held) {
      this.keep(id, held);
      return Promise.resolve(held);
    }
    const next = this.deps
      .picture(url)
      .catch(() => null)
      .then((got) => {
        this.fetching.delete(id);
        if (got) this.keep(id, got);
        return got;
      });
    this.fetching.set(id, next);
    return next;
  }

  private keep(id: string, got: Picture): void {
    this.kept.set(id, got);
    let bytes = 0;
    for (const k of this.kept.values()) bytes += k.bytes.length;
    while (this.kept.size > KEPT_PICTURES || (bytes > KEPT_PICTURE_BYTES && this.kept.size > 1)) {
      const oldest = this.kept.keys().next().value!;
      bytes -= this.kept.get(oldest)!.bytes.length;
      this.kept.delete(oldest);
    }
  }
}
