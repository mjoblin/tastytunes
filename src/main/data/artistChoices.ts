import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, extname, join } from "node:path";
import { app, dialog, nativeImage, type BrowserWindow, type NativeImage } from "electron";
import { PICKED_ART } from "@shared/artUrl";
import { isRecord, kindOf } from "@shared/guards";
import type { ArtistChoice, MediaIndexPools } from "@shared/model";
import { atomicWriteFileSync, jsonFileStore, type SavedPart } from "./jsonStore";
import { nameKey } from "@shared/keys";

// ARTISTS' CHOSEN PICTURES (0.13.0 round 7; shared/model ArtistChoice says what a choice is and
// why). One small JSON beside settings.json, an artist's name (lowercased) to their choice, and
// a folder of the picture files people chose, each copied in under a name made from its bytes, so
// moving or deleting the original loses nothing. A choice is never replaced but by another, or
// cleared. Every other picture yields to it: main's answer for the rows and cards
// (ipc/lookups artistPictures) and every window's map of them (artistChoices) both read resolveChoice.
//
// EVERY CHOSEN PICTURE KEPT (0.14.0): a picture
// chosen from Wikipedia, Commons, fanart.tv or an album's cover is copied into the same folder
// (lookups/choiceCopies), its file named on the choice as `copy`, and drawn from there, so a
// source that drops or renames it, or an album that leaves the library, changes nothing; it had
// kept only the address, and once the caches let the picture go the page fell back to another.

type Stored = ArtistChoice & {
  at: number;
  /** The copy kept in the app's data, once made: a picture's or a cover's. */
  copy?: string;
};
/** A choice as kept: when it was made, and its copy. */
export type StoredChoice = Stored;

/** The folder the chosen picture files are copied into. */
const pickedDir = (): string => join(app.getPath("userData"), "artist-pictures");

/** A copied file's name: its bytes' hash, and its kind (a WebP, GIF or SVG only as a chosen
 *  picture's copy kept as it came: keepAsItCame). */
const FILE_NAME = /^[0-9a-f]{24}\.(jpg|png|webp|gif|svg)$/;

/** The address a copied file is drawn from (app/artProtocol serves it). */
export const pickedUrl = (file: string): string => `${PICKED_ART}${file}`;

/** The copied file behind a picked name, or null for a name that is not one of ours. */
export function pickedPath(file: string): string | null {
  if (!FILE_NAME.test(file)) return null;
  const path = join(pickedDir(), file);
  return existsSync(path) ? path : null;
}

/** A picked file's media types, by its extension. */
const PICKED_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
};

/** A picked picture's bytes and type by its address (tt-art://picked/<file>), read only from the
 *  folder the app copied it into, by a name the app made; null for anything else. The window's
 *  scheme (app/artProtocol) and a second screen's pictures (app/display) both read it here. */
export async function readPicked(url: string): Promise<{ bytes: Buffer; type: string } | null> {
  if (!url.startsWith(PICKED_ART)) return null;
  const path = pickedPath(decodeURIComponent(url.slice(PICKED_ART.length)));
  if (!path) return null;
  try {
    return { bytes: await readFile(path), type: PICKED_TYPES[extname(path)] ?? "image/jpeg" };
  } catch {
    return null;
  }
}

/** Whether something sent from a window is a choice the app could have made. */
export function isArtistChoice(x: unknown): x is ArtistChoice {
  if (!isRecord(x)) return false;
  const web = (u: unknown): u is string => typeof u === "string" && /^https?:\/\//.test(u);
  if (x.kind === "image") return web(x.url);
  if (x.kind === "cover")
    return (
      web(x.url) &&
      typeof x.album === "string" &&
      x.album.length > 0 &&
      (x.serverUdn === null || typeof x.serverUdn === "string")
    );
  if (x.kind === "file") return typeof x.file === "string" && pickedPath(x.file) != null;
  return false;
}

/** A choice with only its own fields (what a window sent, or the file held, may carry more). */
function own(c: ArtistChoice): ArtistChoice {
  if (c.kind === "image") return { kind: c.kind, url: c.url };
  if (c.kind === "file") return { kind: c.kind, file: c.file };
  return { kind: c.kind, url: c.url, album: c.album, serverUdn: c.serverUdn };
}

// a later version's choices this one doesn't read (1.0 is the oldest reader such a file will
// meet), by key: kept out of the app and written back, and while there is one the sweep waits
let carried: Record<string, unknown> = {};
let carriedNotes: string[] = [];
// and a choice this version reads holding a field it doesn't (a later version's), kept with the
// choice and written back with it until the choice is replaced: the sweep waits for that too
let laterFields = false;

const store = jsonFileStore<Record<string, Stored>>({
  pathOf: () => join(app.getPath("userData"), "artist-choices.json"),
  scope: "artist-choices",
  said: "your artist picture choices",
  encode: (next) => {
    const back = Object.fromEntries(Object.entries(carried).filter(([k]) => !(k in next)));
    return { ...back, ...next };
  },
  kept: () => carriedNotes,
  load: (parsed, setAside) => {
    carried = {};
    carriedNotes = [];
    laterFields = false;
    const out: Record<string, Stored> = {};
    if (parsed === undefined) return out;
    if (!isRecord(parsed)) {
      setAside.push(`the file was ${kindOf(parsed)}, not a set of choices, so none were read`);
      return out;
    }
    for (const [k, v] of Object.entries(parsed)) {
      if (!isArtistChoice(v)) {
        if (isRecord(v)) {
          carried[nameKey(k)] = v;
          carriedNotes.push(`the choice for "${k}" isn't one this version reads, kept as it was`);
        } else setAside.push(`the choice for "${k}" isn't one this version reads, left out`);
        continue;
      }
      const { at, copy, ...rest } = v as Record<string, unknown>;
      const mine = own(v);
      const later = Object.fromEntries(Object.entries(rest).filter(([f]) => !(f in mine)));
      if (Object.keys(later).length > 0) {
        laterFields = true;
        carriedNotes.push(
          `the choice for "${k}" holds ${Object.keys(later).join(", ")}, which this version doesn't read, kept as it was`,
        );
      }
      const choice: Stored = {
        ...later,
        ...mine,
        at: typeof at === "number" ? at : 0,
        ...(v.kind !== "file" && typeof copy === "string" && FILE_NAME.test(copy) ? { copy } : {}),
      };
      // kept by its name's key (0.15.0: a key from before nameKey was trimmed and lowercased
      // only, so a name written with a combining accent re-keys to its precomposed twin's), the
      // newer of two that become one
      const key = nameKey(k);
      if (!out[key] || out[key].at < choice.at) out[key] = choice;
    }
    return out;
  },
});

/** The file, for a backup (data/backup). */
export const savedArtistChoices: SavedPart = store;

export function choiceOf(name: string): StoredChoice | null {
  return store.get()[nameKey(name)] ?? null;
}

/** Every artist with a choice, by name lowercased. */
export function choiceKeys(): string[] {
  return Object.keys(store.get());
}

/** Choose an artist's picture, or clear it (null); the files no choice names go, unless picked
 *  in the last hour (a chooser still open may be about to use one). */
export function setChoice(name: string, choice: ArtistChoice | null): void {
  const k = nameKey(name);
  if (!k) return;
  replaced.push({ key: k, was: store.get()[k] ?? null });
  replaced.splice(0, replaced.length - REPLACED_KEPT);
  keep(k, choice && { ...own(choice), at: Date.now() });
}

/** WHAT EACH CHOICE MADE THIS SESSION TOOK THE PLACE OF, the newest last, for its undo: the choice as
 *  it was kept, its copy and all, which no window could send back (a photo is chosen only while the
 *  chooser offers it). As many as the window's undo stack holds. */
const REPLACED_KEPT = 20;
const replaced: Array<{ key: string; was: Stored | null }> = [];

/** An artist's last choice taken back, for the one before it (or none); false with none to take. */
export function takeChoiceBack(name: string): boolean {
  const at = replaced.findLastIndex((r) => r.key === nameKey(name));
  if (at < 0) return false;
  const [{ key, was }] = replaced.splice(at, 1);
  keep(key, was);
  return true;
}

function keep(key: string, choice: Stored | null): void {
  const next = { ...store.get() };
  if (choice) next[key] = choice;
  else delete next[key];
  store.set(next);
  sweepPicked(next);
}

/** The copy kept for a choice, named on it when the choice is still the one made at `at` (a
 *  choice made again while its copy was fetched keeps waiting for its own); false when not. */
export function setCopy(name: string, at: number, file: string): boolean {
  const k = nameKey(name);
  const c = store.get()[k];
  if (!c || c.kind === "file" || c.at !== at || !pickedPath(file)) return false;
  const next = { ...store.get(), [k]: { ...c, copy: file } };
  store.set(next);
  sweepPicked(next);
  return true;
}

/** Whether a choice's copy is kept: a file's always is, a picture's or a cover's once made. */
export function copyKept(c: StoredChoice): boolean {
  return c.kind === "file" || (c.copy != null && pickedPath(c.copy) != null);
}

/** The picked files no choice names go, older than an hour: only once the choices file was read
 *  whole this session (jsonFileStore.readWhole). A choices file missing, moved aside, unreadable
 *  or with a choice left out names too few, and every other picture would go with the next
 *  choice, a picture picked from disk among them. */
function sweepPicked(choices: Record<string, Stored>): void {
  // a carried choice (a later version's) may name its files where this version doesn't look, and
  // so may a later version's field on a choice this version reads
  if (laterFields) return;
  if (!store.readWhole() || Object.keys(carried).length > 0) return;
  // a choice that may yet be taken back keeps its picture
  const named = [...Object.values(choices), ...replaced.flatMap((r) => r.was ?? [])];
  const used = new Set(
    named.flatMap((c) => (c.kind === "file" ? [c.file] : c.copy ? [c.copy] : [])),
  );
  let files: string[];
  try {
    files = readdirSync(pickedDir());
  } catch {
    return;
  }
  for (const f of files) {
    if (used.has(f) || !FILE_NAME.test(f)) continue;
    const path = join(pickedDir(), f);
    try {
      if (Date.now() - statSync(path).mtimeMs > 3_600_000) rmSync(path);
    } catch {
      // gone already
    }
  }
}

/**
 * An artist's chosen picture as an address to draw (`url`, its kept copy once there is one) and
 * the address the chooser offered it at (`offered`, which its tile is found by), or null. A
 * cover's offered address is its own while an album on its server still has it, else found
 * again by its server and album title, since a cover's address can move (the streamer's drive
 * re-mints its pictures' addresses with every standby); the address it was chosen at is the
 * fallback. A file is its copy, or nothing once the copy is gone.
 */
export function resolveChoice(
  name: string,
  pools: readonly MediaIndexPools[],
): { kind: ArtistChoice["kind"]; url: string; offered: string } | null {
  const c = choiceOf(name);
  if (!c) return null;
  if (c.kind === "file") {
    const url = pickedUrl(c.file);
    return pickedPath(c.file) ? { kind: c.kind, url, offered: url } : null;
  }
  const offered = c.kind === "image" ? c.url : coverNow(c, pools);
  const kept = c.copy && pickedPath(c.copy) ? pickedUrl(c.copy) : null;
  return { kind: c.kind, url: kept ?? offered, offered };
}

/** A chosen cover's address now: where it was chosen while an album there has it, else its
 *  album's found again on its server, else the address it was chosen at. */
function coverNow(
  c: Extract<ArtistChoice, { kind: "cover" }>,
  pools: readonly MediaIndexPools[],
): string {
  const albums = pools.flatMap((g) =>
    c.serverUdn == null || g.udn === c.serverUdn ? g.albums : [],
  );
  // still where it was chosen (two editions of one title keep the one chosen)
  if (albums.some((a) => a.artUrl === c.url)) return c.url;
  const title = nameKey(c.album);
  return albums.find((a) => nameKey(a.title) === title && a.artUrl)?.artUrl ?? c.url;
}

/** The longest side a chosen file keeps: the artist page's picture at its largest, on Retina. */
export const PICKED_MAX = 1200;

/** Where the open dialog starts: the folder the last picture came from, this session. Electron
 *  43's dialogs start in Downloads unless told (macOS used to remember the folder itself), so
 *  the first choice starts in Pictures. */
let pictureDir: string | null = null;

/**
 * A picture file to choose: the open dialog, then the file copied in, no larger than the page
 * draws it, as a JPEG (a PNG keeps its transparency). JPEG and PNG only, the two Electron's
 * nativeImage reads everywhere; "unreadable" when the file would not open as a picture, null when
 * cancelled.
 */
export async function pickPictureFile(
  parent: BrowserWindow | null,
): Promise<{ file: string; url: string } | "unreadable" | null> {
  const opts = {
    title: "Choose a picture",
    buttonLabel: "Choose",
    defaultPath: pictureDir ?? app.getPath("pictures"),
    properties: ["openFile" as const],
    filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png"] }],
  };
  const got = parent
    ? await dialog.showOpenDialog(parent, opts)
    : await dialog.showOpenDialog(opts);
  const path = got.canceled ? null : got.filePaths[0];
  if (!path) return null;
  pictureDir = dirname(path);
  const file = keepPicture(
    nativeImage.createFromPath(path),
    extname(path).toLowerCase() === ".png",
  );
  return file ? { file, url: pickedUrl(file) } : "unreadable";
}

/** The pictures the windows draw that nativeImage doesn't read, kept as they came: their
 *  files' kinds, by type. */
const AS_IT_CAME: Record<string, string> = {
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
};
/** The largest picture kept as it came (the thumbnail cache's passthrough bound). */
const AS_IT_CAME_MAX = 2 * 1024 * 1024;

/** A chosen picture's copy kept as it came, for a picture the windows draw but nativeImage
 *  can't read (a WebP or GIF cover, an SVG logo), within AS_IT_CAME_MAX: its file's name, or
 *  null for anything else. */
export function keepAsItCame(bytes: Buffer, type: string): string | null {
  const ext = AS_IT_CAME[type];
  if (!ext || bytes.length === 0 || bytes.length > AS_IT_CAME_MAX) return null;
  const file = `${createHash("sha256").update(bytes).digest("hex").slice(0, 24)}.${ext}`;
  mkdirSync(pickedDir(), { recursive: true });
  writeFileSync(join(pickedDir(), file), bytes);
  return file;
}

/** The kept pictures' files, by name, for a backup. */
export function pickedFiles(): Record<string, Buffer> {
  let names: string[] = [];
  try {
    names = readdirSync(pickedDir()).filter((f) => FILE_NAME.test(f));
  } catch {
    // no folder yet: no picture was ever kept
  }
  return Object.fromEntries(names.map((f) => [f, readFileSync(join(pickedDir(), f))]));
}

/** A backup's picture kept, unless it is here already; false for anything but a file this app
 *  names by its own bytes, so a backup can write nothing else. */
export function restorePicked(file: string, bytes: Buffer): boolean {
  if (!FILE_NAME.test(file)) return false;
  if (createHash("sha256").update(bytes).digest("hex").slice(0, 24) !== file.slice(0, 24))
    return false;
  if (!pickedPath(file)) atomicWriteFileSync(join(pickedDir(), file), bytes);
  return true;
}

/** A picture copied into the folder, no larger than the page draws it, as a JPEG (a PNG keeps
 *  its transparency): its file's name, or null when it isn't a picture. A chosen file's and a
 *  chosen picture's or cover's copy alike (lookups/choiceCopies). */
export function keepPicture(img: NativeImage, png: boolean): string | null {
  if (img.isEmpty()) return null;
  const { width, height } = img.getSize();
  const scaled =
    Math.max(width, height) > PICKED_MAX
      ? img.resize(
          width >= height
            ? { width: PICKED_MAX, quality: "best" }
            : { height: PICKED_MAX, quality: "best" },
        )
      : img;
  const bytes = png ? scaled.toPNG() : scaled.toJPEG(90);
  if (bytes.length === 0) return null;
  const file = `${createHash("sha256").update(bytes).digest("hex").slice(0, 24)}.${png ? "png" : "jpg"}`;
  mkdirSync(pickedDir(), { recursive: true });
  writeFileSync(join(pickedDir(), file), bytes);
  return file;
}
